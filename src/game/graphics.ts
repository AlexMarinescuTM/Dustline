/** Graphics options (Options → Graphics), saved with the other settings. */
export interface GraphicsSettings {
  /** On: one frame per screen refresh. Off: frames as fast as the computer can draw them. */
  vsync: boolean;
  /** Frames per second, in the top-left corner during a match. */
  showFps: boolean;
  /** Average and slowest frame time in milliseconds, in the top-left corner during a match. */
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
  /** The slowest frame in the same window: a spike here is a stutter. */
  maxMs: number;
}

/** Frame rate and frame times over half-second windows. */
export class FrameStats {
  /** The last finished window, or null until the first one finishes. */
  report: FrameReport | null = null;
  private start = -1;
  private last = -1;
  private count = 0;
  private worst = 0;

  /** Call once per frame with the current time in seconds. */
  frame(now: number) {
    const gap = now - this.last;
    this.last = now;
    // The first frame, or the first after a pause (a hidden tab): start a new window
    if (this.start < 0 || gap > 0.5) {
      this.start = now;
      this.count = 0;
      this.worst = 0;
      return;
    }
    this.count++;
    this.worst = Math.max(this.worst, gap);
    const span = now - this.start;
    if (span < 0.5) return;
    this.report = { fps: this.count / span, frameMs: (span * 1000) / this.count, maxMs: this.worst * 1000 };
    this.start = now;
    this.count = 0;
    this.worst = 0;
  }
}
