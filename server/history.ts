import { angleDiff, type Vec3 } from '../shared/math';

/**
 * Lag compensation (Valve's "Source Multiplayer Networking"). Clients draw other soldiers about
 * 100 ms in the past (src/game/interp.ts), and their shots reach the server later still. So the
 * server keeps where everyone was over the last second, and checks a player's shot against where
 * the targets were at the moment that player saw (the `view` time sent with the shot).
 */

/** How far back a shot may be checked (s): the 100 ms drawing delay plus up to 400 ms round trip */
export const MAX_UNLAG = 0.5;
/** How much history each player keeps (s) */
const KEEP = 1;

export interface PastPose {
  t: number;
  pos: Vec3;
  yaw: number;
  lean: number;
  pitch: number;
  crouching: boolean;
  alive: boolean;
}

export class PoseHistory {
  private buf: PastPose[] = [];

  record(p: PastPose) {
    const last = this.buf[this.buf.length - 1];
    if (last && p.t === last.t) this.buf.pop(); // recorded twice in a tick (a respawn): keep the later
    else if (last && p.t < last.t) this.buf.length = 0; // the clock went back: start again
    this.buf.push({ ...p, pos: [...p.pos] as Vec3 });
    while (this.buf.length > 2 && this.buf[1].t < p.t - KEEP) this.buf.shift();
  }

  clear() {
    this.buf.length = 0;
  }

  /**
   * Where the player was at time `t`, between the two records either side of it. Null when they
   * were dead then (or only just respawned), or there is no record.
   */
  at(t: number): PastPose | null {
    const b = this.buf;
    if (!b.length) return null;
    let i = b.length - 1;
    while (i > 0 && b[i].t > t) i--;
    const a = b[i], n = b[i + 1];
    if (!n || t <= a.t) return a.alive ? a : null;
    if (!a.alive || !n.alive) return null;
    const u = (t - a.t) / (n.t - a.t);
    return {
      t,
      pos: [a.pos[0] + (n.pos[0] - a.pos[0]) * u, a.pos[1] + (n.pos[1] - a.pos[1]) * u, a.pos[2] + (n.pos[2] - a.pos[2]) * u],
      yaw: a.yaw + angleDiff(a.yaw, n.yaw) * u,
      lean: a.lean + (n.lean - a.lean) * u,
      pitch: a.pitch + (n.pitch - a.pitch) * u,
      crouching: u < 0.5 ? a.crouching : n.crouching,
      alive: true,
    };
  }
}
