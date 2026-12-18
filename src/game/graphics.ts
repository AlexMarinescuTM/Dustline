/** Graphics options (Options → Graphics), saved with the other settings. */
export interface GraphicsSettings {
  /** On: one frame per screen refresh. Off: frames as fast as the computer can draw them. */
  vsync: boolean;
  /** Frames per second, in the top-left corner during a match. */
  showFps: boolean;
  /** Average, P99 and maximum frame time, plus counts of slow frames. */
  showFrameTime: boolean;
  /** Ambient occlusion: creases, corners and the foot of walls darken (postFx.ts). */
  ambientOcclusion: boolean;
  /** Bloom: a soft glow round muzzle flashes, blasts and the sun (postFx.ts). */
  bloom: boolean;
  /** Motion blur: the world smears as you turn and move, as in a camera's exposure (postFx.ts). Off by default: it costs clarity in a fast turn. */
  motionBlur: boolean;
}

export const DEFAULT_GRAPHICS: GraphicsSettings = { vsync: true, showFps: false, showFrameTime: false, ambientOcclusion: true, bloom: true, motionBlur: false };

/** Saved graphics settings, with anything missing or not a true/false value set to its default. */
export function parseGraphics(saved: unknown): GraphicsSettings {
  const s = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {};
  const flag = (k: keyof GraphicsSettings) => (typeof s[k] === 'boolean' ? (s[k] as boolean) : DEFAULT_GRAPHICS[k]);
  return {
    vsync: flag('vsync'),
    showFps: flag('showFps'),
    showFrameTime: flag('showFrameTime'),
    ambientOcclusion: flag('ambientOcclusion'),
    bloom: flag('bloom'),
    motionBlur: flag('motionBlur'),
  };
}

const IN_FLIGHT = 4; // uncapped: frames that may wait for the graphics card at once

/**
 * Runs `frame` once per screen refresh (vsync on), or again as soon as the browser is free
 * (vsync off). A browser always shows whole frames, so off can't tear the picture: the game draws
 * more frames than the screen shows, and each refresh shows the newest one. A hidden tab always
 * waits for a refresh, which the browser pauses there, so an uncapped game doesn't run in the
 * background. The next frame is booked before this one runs, so an error in one frame doesn't stop
 * the game.
 *
 * Uncapped, at most a few frames may be waiting for the graphics card (`gl`, a fence after each
 * frame). Without a limit, frames the card hadn't drawn yet piled up until the browser stopped the
 * page for a whole refresh to catch up, about 40 times a second. While that many wait, the loop
 * checks again after a short timer instead of at once, so it doesn't spin a CPU core polling the
 * card: the frames still queued keep the card busy meanwhile.
 */
export class FrameLoop {
  private raf = 0;
  private channel: MessageChannel | null = null;
  private stopped = false;
  private fences: WebGLSync[] = [];
  private timer = 0;

  constructor(
    private frame: () => void,
    vsync: boolean,
    private gl: WebGL2RenderingContext | null = null,
  ) {
    if (!vsync) {
      // A message to itself: unlike setTimeout(0), it isn't held back to 4 ms
      this.channel = new MessageChannel();
      this.channel.port1.onmessage = this.tick;
    }
    this.schedule();
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.channel?.port1.close();
    for (const f of this.fences) this.gl?.deleteSync(f);
    this.fences = [];
  }

  private tick = () => {
    if (this.stopped) return;
    const gl = this.gl;
    if (this.channel && gl && !document.hidden) {
      // Let go of the frames the card has drawn (in order), then wait a little if too many are
      // still waiting. A fence's state only changes between tasks, so this can't spin within one.
      while (this.fences.length && gl.clientWaitSync(this.fences[0], 0, 0) !== gl.TIMEOUT_EXPIRED) gl.deleteSync(this.fences.shift()!);
      if (this.fences.length >= IN_FLIGHT) {
        this.timer = window.setTimeout(this.tick, 1);
        return;
      }
    }
    this.schedule();
    this.frame();
    if (this.channel && gl && !document.hidden) {
      const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (f) this.fences.push(f);
      gl.flush(); // send it now, so it can signal
    }
  };

  private schedule() {
    if (this.channel && !document.hidden) this.channel.port2.postMessage(null);
    else this.raf = requestAnimationFrame(this.tick);
  }
}

export interface FrameReport {
  fps: number;
  /** Average time between frames, in milliseconds. */
  frameMs: number;
  /** Tail metrics cover the last 600 visible frames, up to the most recent report. */
  maxMs: number;
  p99Ms: number;
  lowFps: number;
  over33: number;
  over50: number;
}

const HISTORY = 600;

/** Refresh twice a second. Keep spikes across reporting boundaries and skip hidden time explicitly. */
export class FrameStats {
  report: FrameReport | null = null;
  private start = -1;
  private last = -1;
  private count = 0;
  private history = new Float64Array(HISTORY);
  private sorted = new Float64Array(HISTORY);
  private cursor = 0;
  private size = 0;

  reset() {
    this.start = this.last = -1;
    this.count = this.size = this.cursor = 0;
    this.report = null;
  }

  frame(now: number) {
    if (this.last < 0) {
      this.start = this.last = now;
      return;
    }
    const gap = (now - this.last) * 1000;
    this.last = now;
    this.history[this.cursor] = gap;
    this.cursor = (this.cursor + 1) % HISTORY;
    this.size = Math.min(HISTORY, this.size + 1);
    this.count++;
    const span = now - this.start;
    if (span < 0.5) return;

    const gaps = this.sorted.subarray(0, this.size);
    gaps.set(this.history.subarray(0, this.size));
    gaps.sort();
    const tail = Math.ceil(this.size / 100);
    let slow = 0, over33 = 0, over50 = 0;
    for (let i = this.size - 1; i >= 0; i--) {
      if (i >= this.size - tail) slow += gaps[i];
      if (gaps[i] > 33) over33++;
      if (gaps[i] > 50) over50++;
    }
    this.report = {
      fps: this.count / span, frameMs: span * 1000 / this.count,
      maxMs: gaps[this.size - 1], p99Ms: gaps[Math.ceil(this.size * 0.99) - 1],
      lowFps: 1000 * tail / slow, over33, over50,
    };
    this.start = now;
    this.count = 0;
  }
}
