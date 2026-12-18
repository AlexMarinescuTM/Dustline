import { angleDiff } from '../../shared/math';

/**
 * A critically damped spring (Daniel Holden, "Spring-It-On"): `s.x` moves to `target` and settles
 * without overshooting, starting and stopping gently, at any frame rate. `halflife`: the time (s)
 * to close half the gap. Unlike a plain exponential chase, it doesn't jump to full speed the frame
 * the target changes, so a crouch, a start or a stop eases in as well as out.
 */
export function spring(s: { x: number; v: number }, target: number, halflife: number, dt: number) {
  const y = (2 * Math.LN2) / Math.max(halflife, 1e-5);
  const j0 = s.x - target;
  const j1 = s.v + j0 * y;
  const e = Math.exp(-y * dt);
  s.x = e * (j0 + j1 * dt) + target;
  s.v = e * (s.v - j1 * y * dt);
}

/** A foot in body space (x right, z back, metres) */
export interface FootXZ {
  x: number;
  z: number;
}

/** Where a planted foot is drawn this frame, in body space: `lift` (m) and `twist` (rad, the leg turned about the vertical) */
export interface FootOut extends FootXZ {
  lift: number;
  twist: number;
}

interface Planted {
  /** World x, z and facing */
  wx: number;
  wz: number;
  yaw: number;
  /** -1 planted; 0 .. 1 through a step */
  t: number;
  dur: number;
  from: { wx: number; wz: number; yaw: number };
}

/** A foot steps once it is this far from where it would stand (m) */
export const STEP_DIST = 0.12;
/** ...or the body has turned this far away from it (rad) */
export const STEP_TWIST = 0.5;
/** A step's length in time (s), quicker when the foot is far behind */
export const STEP_TIME = 0.24;
const STEP_LIFT = 0.07;
/** A leg never turns further than this; beyond it the foot turns with the body */
export const MAX_TWIST = 1.0;
/** A foot never trails further than this; beyond it the foot slides along */
const MAX_TRAIL = 0.3;

/**
 * Feet that stay put while a soldier stands: the body turns and shifts above them, and when it
 * gets too far round (or away) a foot takes a quick step to catch up, then the other follows if it
 * needs to. Without this the feet turned with the body on the spot, as if on a turntable.
 */
export class Footwork {
  private feet: Planted[] = [0, 1].map(() => ({ wx: 0, wz: 0, yaw: 0, t: -1, dur: STEP_TIME, from: { wx: 0, wz: 0, yaw: 0 } }));
  private anchored = false;
  /** 0 .. 1: how much the planted feet are used, not the gait's */
  weight = 0;
  /** The foot that should catch up after the other one's step (-1: none) */
  private follow = -1;

  get stepping() {
    return this.feet.some((f) => f.t >= 0);
  }

  /**
   * `still`: standing (no gait, on the ground, alive). `x`, `z`, `yaw`: the body in the world.
   * `gait`: each foot where the gait puts it this frame; `rest`: where each stands when still
   * (body space). Writes each planted foot, in body space, to `out`.
   */
  update(dt: number, still: boolean, x: number, z: number, yaw: number, gait: FootXZ[], rest: FootXZ[], out: FootOut[]) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const toWorld = (p: FootXZ) => ({ wx: x + p.x * c + p.z * s, wz: z - p.x * s + p.z * c });

    if (still && !this.anchored) {
      // Put the feet down where the gait left them
      this.anchored = true;
      this.follow = -1;
      this.feet.forEach((f, i) => {
        Object.assign(f, toWorld(gait[i]));
        f.yaw = yaw;
        f.t = -1;
      });
    } else if (!still) this.anchored = false;
    this.weight = this.anchored ? 1 : this.weight * Math.exp(-dt * 14);
    if (this.weight < 1e-3) this.weight = 0;

    const restW = rest.map(toWorld);
    const err = this.feet.map((f, i) => Math.hypot(f.wx - restW[i].wx, f.wz - restW[i].wz));
    if (err.some((e) => e > 1.5)) {
      // Moved too far at once (a respawn): stand there
      this.feet.forEach((f, i) => {
        Object.assign(f, restW[i]);
        f.yaw = yaw;
        f.t = -1;
      });
      err.fill(0);
    }

    if (this.anchored) {
      if (!this.stepping) {
        // The foot that most needs to move takes a step
        let best = -1, need = 1;
        this.feet.forEach((f, i) => {
          const tw = Math.abs(angleDiff(yaw, f.yaw));
          let n = Math.max(err[i] / STEP_DIST, tw / STEP_TWIST);
          if (i === this.follow) n = Math.max(n, err[i] / 0.04, tw / 0.15); // the other foot comes along
          if (n >= need) [best, need] = [i, n];
        });
        this.follow = -1;
        if (best >= 0) {
          const f = this.feet[best];
          f.from = { wx: f.wx, wz: f.wz, yaw: f.yaw };
          f.t = 0;
          f.dur = STEP_TIME / Math.min(2, Math.max(1, need / 1.5));
        }
      }
      this.feet.forEach((f, i) => {
        if (f.t < 0) {
          // A foot that trails too far slides along (a very quick turn or shove)
          if (err[i] > MAX_TRAIL) {
            const k = 1 - MAX_TRAIL / err[i];
            f.wx += (restW[i].wx - f.wx) * k;
            f.wz += (restW[i].wz - f.wz) * k;
          }
          return;
        }
        f.t = Math.min(1, f.t + dt / f.dur);
        const e = f.t * f.t * (3 - 2 * f.t);
        f.wx = f.from.wx + (restW[i].wx - f.from.wx) * e; // to where it would stand now
        f.wz = f.from.wz + (restW[i].wz - f.from.wz) * e;
        f.yaw = f.from.yaw + angleDiff(f.from.yaw, yaw) * e;
        if (f.t >= 1) {
          f.t = -1;
          this.follow = 1 - i;
        }
      });
    }

    this.feet.forEach((f, i) => {
      let tw = angleDiff(yaw, f.yaw);
      if (Math.abs(tw) > MAX_TWIST) {
        tw = Math.sign(tw) * MAX_TWIST;
        f.yaw = yaw + tw;
      }
      const dx = f.wx - x, dz = f.wz - z;
      const o = out[i];
      o.x = dx * c - dz * s;
      o.z = dx * s + dz * c;
      o.lift = f.t >= 0 ? STEP_LIFT * Math.sin(Math.PI * f.t) ** 2 : 0;
      o.twist = tw;
    });
  }
}
