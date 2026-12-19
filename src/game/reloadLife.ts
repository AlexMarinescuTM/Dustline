// Life in a reload: what keeps a reload's keys from looking stiff (feat/weighty-reloads).
//
// - The head follows the work (ReloadLook): the view turns a little towards the left hand as it
//   goes down to the vest, brings the magazine up and reaches for the charging handle, rolls a
//   little with the gun's cant and is jolted by the gun's hits. A slow spring carries it, so it
//   trails the hand and settles; it is a few degrees at most, and it is only the view: shots
//   still go where you aim (Engine aims from its yaw and pitch, not from the camera).
// - The gun is never dead still (reloadDrift): breath and a hand's tremor sway it a little all
//   through the reload, fading in and out with it.
// - Its long holds become arcs (settleInHolds): held up a while, a gun sinks under its weight and
//   comes back up for the next move, so each move flows into the next instead of stopping dead.
import * as THREE from 'three';

type V3 = [number, number, number];

/** A gun key: position and turn (Euler XYZ) at reload progress `t` (0..1). */
export interface GunKey {
  t: number;
  p: V3;
  r: V3;
}

export const SETTLE_MIN = 0.12; // a span of the reload this long (or less) gets no settle
export const SETTLE_FULL = 0.32; // ...and from this long, the full one
export const SETTLE_SINK: GunKey = { t: 0, p: [0, -0.007, 0.003], r: [-0.032, 0, -0.012] }; // the full settle: down, back, the muzzle dipping and rolling a little

/**
 * Gun keys with a key added in the middle of every long span between two keys, sunk by
 * SETTLE_SINK (scaled by the span's length): the gun sags as it is held up and lifts again for
 * the next move, so a hold isn't a freeze and a long move is an arc. The keys given are kept.
 */
export function settleInHolds(keys: readonly GunKey[]): GunKey[] {
  const out: GunKey[] = [];
  for (let i = 0; i < keys.length; i++) {
    const a = keys[i];
    out.push(a);
    const b = keys[i + 1];
    if (!b) break;
    const span = b.t - a.t;
    if (span <= SETTLE_MIN) continue;
    const k = Math.min(1, (span - SETTLE_MIN) / (SETTLE_FULL - SETTLE_MIN));
    const mid = (j: number, x: V3, y: V3, sink: V3) => (x[j] + y[j]) / 2 + sink[j] * k;
    out.push({
      t: (a.t + b.t) / 2,
      p: [mid(0, a.p, b.p, SETTLE_SINK.p), mid(1, a.p, b.p, SETTLE_SINK.p), mid(2, a.p, b.p, SETTLE_SINK.p)],
      r: [mid(0, a.r, b.r, SETTLE_SINK.r), mid(1, a.r, b.r, SETTLE_SINK.r), mid(2, a.r, b.r, SETTLE_SINK.r)],
    });
  }
  return out;
}

const TAU = 2 * Math.PI;
export const DRIFT_FADE = 0.25; // the sway fades in over the reload's first quarter second, and out over its last

/**
 * Breath and a hand's tremor through a reload, `t` seconds into one `time` seconds long: added to
 * the gun's offset (m) and turn (rad). Sums of slow sines whose periods never line up, so it
 * never visibly repeats; it fades in and out with the reload, so it starts and ends at rest.
 */
export function reloadDrift(t: number, time: number, pos: THREE.Vector3, rot: THREE.Vector3) {
  const fade = Math.min(1, Math.max(0, t / DRIFT_FADE), Math.max(0, (time - t) / DRIFT_FADE));
  const e = fade * fade * (3 - 2 * fade);
  if (e <= 0) return;
  const s = (f: number, ph: number) => Math.sin(TAU * f * t + ph);
  pos.x += e * (0.0016 * s(0.71, 0.3) + 0.0005 * s(2.3, 1.1));
  pos.y += e * (0.0021 * s(0.43, 0) + 0.0006 * s(1.9, 2.0)); // the breath: the slow rise and fall
  pos.z += e * 0.0011 * s(0.61, 2.2);
  rot.x += e * (0.009 * s(0.43, 0.6) + 0.0025 * s(2.1, 0.2));
  rot.y += e * 0.006 * s(0.83, 1.4);
  rot.z += e * (0.011 * s(0.67, 2.6) + 0.003 * s(1.7, 0.9));
}

export const LOOK_GAIN = { yaw: 0.11, pitch: 0.13, roll: 0.07 }; // how much of the hand's turn from where it rests, and of the gun's roll, the head follows
export const LOOK_MAX = { yaw: 0.055, pitch: 0.065, roll: 0.05 }; // rad: about 3°, 3.7° and 2.9°, approached softly and never reached
export const LOOK_HIT = 0.22; // a share of a gun's hit (its turn rate) given to the head
const LOOK_FREQ = 1.7; // Hz: the head is slower than the gun
const LOOK_DAMPING = 0.78;

/**
 * The head during a reload: pitch (x), yaw (y) and roll (z) to add to the view, in rad. Each step
 * is given where the left hand is in view space (null when there is no reload), how far the gun is
 * rolled and any hits to the gun; the head is carried towards that on a spring.
 */
export class ReloadLook {
  readonly rot = new THREE.Vector3();
  private v = new THREE.Vector3();
  private to = new THREE.Vector3();
  private rest: { yaw: number; pitch: number; roll: number } | null = null;

  reset() {
    this.rot.set(0, 0, 0);
    this.v.set(0, 0, 0);
    this.rest = null;
  }

  /** `hand`: the left hand in view space (x right, y up, looking down -z), or null: no reload. */
  step(dt: number, hand: THREE.Vector3 | null, gunRoll: number, hits: readonly { r: V3 }[] = []) {
    if (hand) {
      const yaw = Math.atan2(-hand.x, -hand.z); // to the left: turning left (+)
      const pitch = Math.atan2(hand.y, Math.hypot(hand.x, hand.z)); // below: looking down (-)
      // where the hand is as the reload starts is where the head looks at rest
      this.rest ??= { yaw, pitch, roll: gunRoll };
      // eased towards its limit rather than stopped at it, so it never sits flat against it
      const clamp = (x: number, m: number) => m * Math.tanh(x / m);
      this.to.set(
        clamp(LOOK_GAIN.pitch * (pitch - this.rest.pitch), LOOK_MAX.pitch),
        clamp(LOOK_GAIN.yaw * (yaw - this.rest.yaw), LOOK_MAX.yaw),
        clamp(LOOK_GAIN.roll * (gunRoll - this.rest.roll), LOOK_MAX.roll),
      );
      for (const h of hits) this.v.add(new THREE.Vector3(h.r[0], h.r[1], h.r[2]).multiplyScalar(LOOK_HIT));
    } else {
      this.rest = null;
      this.to.set(0, 0, 0);
      if (this.rot.lengthSq() < 1e-12 && this.v.lengthSq() < 1e-12) {
        this.rot.set(0, 0, 0);
        this.v.set(0, 0, 0);
        return;
      }
    }
    const w = TAU * LOOK_FREQ;
    const n = Math.min(64, Math.max(1, Math.ceil(dt * 480)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v.x += (w * w * (this.to.x - this.rot.x) - 2 * LOOK_DAMPING * w * this.v.x) * h;
      this.v.y += (w * w * (this.to.y - this.rot.y) - 2 * LOOK_DAMPING * w * this.v.y) * h;
      this.v.z += (w * w * (this.to.z - this.rot.z) - 2 * LOOK_DAMPING * w * this.v.z) * h;
      this.rot.addScaledVector(this.v, h);
    }
  }
}
