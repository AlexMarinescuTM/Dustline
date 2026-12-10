import { angleDiff, type Vec3 } from '../../shared/math';

/**
 * Snapshot interpolation (see Valve's "Source Multiplayer Networking" and Gaffer on Games'
 * "Snapshot Interpolation"). The server stamps every state message with its own time. Other
 * soldiers are drawn a little in the past, at `ServerClock.renderTime`, between the two snapshots
 * either side of it, so they move at an even speed however unevenly the packets arrive.
 *
 * The delay is 100 ms, three snapshots at 30 Hz: in simulation 50 and 67 ms ran dry on late
 * packets (the soldier stopped, then jumped). The server makes up for it when it checks your shots
 * (lag compensation in server/game.ts), so you hit what you see.
 */
export const INTERP_DELAY = 0.1;
/** When the buffer runs dry, a soldier keeps going the way it was for at most this long, then waits. */
export const MAX_EXTRAPOLATE = 0.1;
/** How much history a track keeps (s) */
const KEEP = 1;

/**
 * The difference between the server's clock and ours, averaged over the packets' travel times.
 * The time it gives eases towards that average, so a packet that came early or late never makes
 * the soldiers speed up or slow down with a jerk.
 */
export class ServerClock {
  private offset: number | null = null; // the average
  private shown: number | null = null; // what renderTime uses, easing towards the average
  private lastNow = 0;

  /** A state message stamped `serverTime` arrived at local time `now` (both in seconds). */
  sample(serverTime: number, now: number) {
    const o = serverTime - now;
    // The first one, or a jump (a new server, the tab was asleep, or packets that queued up while
    // the page loaded): take it as it is. Ordinary jitter is well under this.
    if (this.offset === null || Math.abs(o - this.offset) > 0.25) this.offset = this.shown = o;
    else this.offset += (o - this.offset) * 0.05;
  }

  get ready() {
    return this.offset !== null;
  }

  /** The server time to draw other soldiers at, at local time `now` (called once a frame). */
  renderTime(now: number) {
    if (this.offset === null) return now - INTERP_DELAY;
    const dt = Math.min(0.1, Math.max(0, now - this.lastNow));
    this.lastNow = now;
    if (this.shown === null) this.shown = this.offset;
    // Closes the gap over about a second: 5 ms off means drawing 0.5% faster or slower for a while
    this.shown += (this.offset - this.shown) * (1 - Math.exp(-dt));
    return now + this.shown - INTERP_DELAY;
  }
}

export interface Pose {
  /** server time */
  t: number;
  pos: Vec3;
  yaw: number;
  pitch: number;
  lean: number;
  crouching: boolean;
}

/** One soldier's recent snapshots, to be sampled at any time in between. */
export class PoseTrack {
  private buf: Pose[] = [];

  get size() {
    return this.buf.length;
  }

  get newest(): Pose | undefined {
    return this.buf[this.buf.length - 1];
  }

  clear() {
    this.buf.length = 0;
  }

  push(p: Pose) {
    const last = this.newest;
    if (last && p.t <= last.t) {
      if (p.t < last.t - 1) this.buf.length = 0; // the server's clock started again
      else return; // a duplicate or out of order
    }
    this.buf.push(p);
    while (this.buf.length > 2 && this.buf[1].t < p.t - KEEP) this.buf.shift();
  }

  /** The pose at server time `t` into `out`; false while the track is empty. */
  sample(t: number, out: Pose): boolean {
    const b = this.buf;
    if (!b.length) return false;
    let i = b.length - 1;
    while (i > 0 && b[i].t > t) i--;
    const a = b[i];
    const next = b[i + 1];
    if (next) {
      const u = t <= a.t ? 0 : (t - a.t) / (next.t - a.t);
      blend(a, next, u, out);
    } else if (i > 0 && t > a.t) {
      // Ran dry: keep going the way it was moving, for a moment
      const prev = b[i - 1];
      const ahead = Math.min(t - a.t, MAX_EXTRAPOLATE);
      const u = 1 + ahead / (a.t - prev.t);
      blend(prev, a, u, out);
      out.yaw = a.yaw;
      out.pitch = a.pitch;
      out.lean = a.lean;
    } else copyPose(a, out);
    out.t = t;
    return true;
  }
}

function blend(a: Pose, b: Pose, u: number, out: Pose) {
  for (let k = 0; k < 3; k++) out.pos[k] = a.pos[k] + (b.pos[k] - a.pos[k]) * u;
  out.yaw = a.yaw + angleDiff(a.yaw, b.yaw) * u;
  out.pitch = a.pitch + (b.pitch - a.pitch) * u;
  out.lean = a.lean + (b.lean - a.lean) * u;
  out.crouching = u < 0.5 ? a.crouching : b.crouching;
}

function copyPose(a: Pose, out: Pose) {
  out.pos[0] = a.pos[0]; out.pos[1] = a.pos[1]; out.pos[2] = a.pos[2];
  out.yaw = a.yaw;
  out.pitch = a.pitch;
  out.lean = a.lean;
  out.crouching = a.crouching;
}

export const emptyPose = (): Pose => ({ t: 0, pos: [0, 0, 0], yaw: 0, pitch: 0, lean: 0, crouching: false });
