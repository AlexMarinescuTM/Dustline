/** Graphics options (Options → Graphics), saved with the other settings. */
export interface GraphicsSettings {
  /** On: one frame per screen refresh. Off: frames as fast as the computer can draw them. */
  vsync: boolean;
  /** Frames per second, in the top-left corner during a match. */
  showFps: boolean;
  /** Average and slowest frame time in milliseconds, in the top-left corner during a match. */
  showFrameTime: boolean;
}

export const DEFAULT_GRAPHICS: GraphicsSettings = { vsync: true, showFps: false, showFrameTime: false };

/** Saved graphics settings, with anything missing or not a true/false value set to its default. */
export function parseGraphics(saved: unknown): GraphicsSettings {
  const s = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {};
  const flag = (k: keyof GraphicsSettings) => (typeof s[k] === 'boolean' ? (s[k] as boolean) : DEFAULT_GRAPHICS[k]);
  return { vsync: flag('vsync'), showFps: flag('showFps'), showFrameTime: flag('showFrameTime') };
}

/**
 * Runs `frame` once per screen refresh (vsync on), or again as soon as the browser is free
 * (vsync off). A browser always shows whole frames, so off can't tear the picture: the game draws
 * more frames than the screen shows, and each refresh shows the newest one. A hidden tab always
 * waits for a refresh, which the browser pauses there, so an uncapped game doesn't run in the
 * background. The next frame is booked before this one runs, so an error in one frame doesn't stop
 * the game.
 */
export class FrameLoop {
  private raf = 0;
  private channel: MessageChannel | null = null;
  private stopped = false;

  constructor(
    private frame: () => void,
    vsync: boolean,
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
    this.channel?.port1.close();
  }

  private tick = () => {
    if (this.stopped) return;
    this.schedule();
    this.frame();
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
