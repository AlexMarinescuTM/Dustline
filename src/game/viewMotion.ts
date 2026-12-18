/**
 * How the first-person gun moves with you: the bob of your steps, the sway behind the mouse, the
 * dip when you land and the sprint carry. Springs throughout (see Daniel Holden's "Spring-It-On"),
 * so each movement eases in and out and settles the same at any frame rate.
 */

import { spring } from './footwork';

export interface MotionInput {
  /** Your speed over the ground (m/s) */
  speed: number;
  onGround: boolean;
  /** Phase of the legs, one cycle per pair of steps. */
  stridePhase?: number;
  /** 0 hip .. 1 aiming down the sights */
  ads: number;
  sprinting: boolean;
  /** Mouse movement this frame */
  lookDX: number;
  lookDY: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// Recoil is a velocity impulse. A critically damped return peaks after 24 ms,
// so even a short burst carries the previous shot's motion into the next.
export class Recoil {
  private rise = { x: 0, v: 0 };
  private side = { x: 0, v: 0 };

  get kick() { return this.rise.x; }
  get yaw() { return this.side.x; }

  fire(strength = 1) {
    const impulse = 90 * strength;
    this.rise.v += impulse;
    this.side.v += impulse * (Math.random() * 2 - 1);
  }

  update(dt: number) {
    spring(this.rise, 0, 0.033, dt);
    spring(this.side, 0, 0.033, dt);
  }

  reset() {
    this.rise.x = this.rise.v = this.side.x = this.side.v = 0;
  }
}

/** The sprint carry's springs (half-lives, s): the gun comes up out of it quicker than it goes down */
const SPRINT_IN = 0.07;
const SPRINT_OUT = 0.045;
/**
 * The gun fires only once the sprint carry is below this, so a shot never leaves a gun still
 * turned for running. Out of a full sprint that is about 0.11 s after the sprint ends: the
 * sprint-to-fire time.
 */
export const SPRINT_FIRE_READY = 0.15;

/** The sway's spring: a little under-damped, so the gun swings back past centre once, like a weight */
const SWAY_FREQ = 11; // rad/s
const SWAY_DAMPING = 0.72;
/** The dip on landing: a kick to a spring that springs back with a small rebound */
const DIP_FREQ = 16;
const DIP_DAMPING = 0.55;
export const LAND_KICK = 30.6; // gives a dip of about 1 (3 cm in Weapon) after 0.07 s
/** How far the gun rolls (rad) per metre of sideways sway: it tilts into the turn */
const SWAY_ROLL = 0.8;

export class ViewMotion {
  /** The step bob (m), across and up */
  bx = 0;
  by = 0;
  /** The sway behind the mouse (m; Weapon turns it into a yaw too) and the roll it gives (rad) */
  swayX = 0;
  swayY = 0;
  roll = 0;
  /** The landing dip: 0 .. about 1 (and a little below 0 as it rebounds) */
  dip = 0;
  /** 0 .. 1: the sprint carry */
  sprint = 0;

  private bob = 0;
  private bobAmt = { x: 0, v: 0 };
  private sprintS = { x: 0, v: 0 };
  private swayV = [0, 0];
  private dipV = 0;
  private airborne = 0;
  private breathPhase = 0;
  breath = 0;
  cameraY = 0;

  step(dt: number, f: MotionInput) {
    spring(this.sprintS, f.sprinting ? 1 : 0, f.sprinting ? SPRINT_IN : SPRINT_OUT, dt);
    this.sprint = clamp(this.sprintS.x, 0, 1);

    // Small steps down barely disturb the hands. A jump or a long drop loads the arms fully.
    if (!f.onGround) this.airborne += dt;
    else if (this.airborne > 0) {
      this.dipV += LAND_KICK * clamp((this.airborne - 0.04) / 0.26, 0, 1);
      this.airborne = 0;
    }

    spring(this.bobAmt, f.onGround ? Math.min(1, f.speed / 5.5) : 0, 0.06, dt);
    const moving = clamp(this.bobAmt.x, 0, 1);
    // Follow the feet through changes of speed. The hands lag slightly behind the head.
    if (f.stridePhase !== undefined) this.bob = f.stridePhase * 2 * Math.PI;
    else if (moving > 0.01) this.bob += dt * (6 + f.speed * 1.2);
    this.breathPhase += dt * (1.8 + moving * 0.6);
    this.breath = Math.sin(this.breathPhase) * (1 - moving) * (1 - f.ads);
    const amt = moving * (1 - f.ads * 0.85) * (1 + this.sprint * 0.8);
    const c = Math.cos(this.bob - 0.35);
    this.bx = Math.sin(this.bob) * 0.012 * amt;
    this.by = -c * c * 0.012 * amt;

    // Sway follows how fast the mouse moves, so it is the same at any frame rate (the movement per
    // frame shrinks as the frame rate rises); scaled so 60 FPS is as it was
    const scale = (1 - f.ads * 0.8) * (dt > 0 ? 1 / (60 * dt) : 0);
    const tx = clamp(-f.lookDX * 0.0004 * scale, -0.04, 0.04);
    const ty = clamp(f.lookDY * 0.0004 * scale, -0.04, 0.04);
    const n = Math.min(32, Math.max(1, Math.ceil(dt * 240)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.swayV[0] += (SWAY_FREQ * SWAY_FREQ * (tx - this.swayX) - 2 * SWAY_DAMPING * SWAY_FREQ * this.swayV[0]) * h;
      this.swayV[1] += (SWAY_FREQ * SWAY_FREQ * (ty - this.swayY) - 2 * SWAY_DAMPING * SWAY_FREQ * this.swayV[1]) * h;
      this.swayX += this.swayV[0] * h;
      this.swayY += this.swayV[1] * h;
      this.dipV += (-DIP_FREQ * DIP_FREQ * this.dip - 2 * DIP_DAMPING * DIP_FREQ * this.dipV) * h;
      this.dip += this.dipV * h;
    }
    this.swayX = clamp(this.swayX, -0.05, 0.05);
    this.swayY = clamp(this.swayY, -0.05, 0.05);
    this.roll = this.swayX * SWAY_ROLL + 0.009 * amt * Math.sin(this.bob - 0.4);
    this.cameraY = (-0.018 * moving * Math.cos(2 * this.bob - 0.45) - 0.022 * this.dip) * (1 - 0.8 * f.ads);
  }
}

/**
 * Which hand shape to show at reload progress `r` (see ReloadPlan.shapes: spans of [from, to,
 * shape], shape 0 outside them), and the one it just took over from, fading out over `fade` (in
 * the same units as r) so one shape dissolves into the next instead of popping. The new shape is
 * drawn whole from the start, so the hand never looks see-through.
 */
export function handShapeAt(spans: [number, number, number][], r: number | null, fade: number) {
  const at = (x: number) => {
    let k = 0;
    for (const [a, b, s] of spans) if (x >= a && x < b) k = s;
    return k;
  };
  if (r === null) return { shape: 0, from: -1, w: 0 };
  const shape = at(r);
  let last = -Infinity; // the latest span edge at or before r
  for (const [a, b] of spans) for (const x of [a, b]) if (x <= r && x > last) last = x;
  if (r - last < fade) {
    const from = at(last - 1e-9);
    if (from !== shape) return { shape, from, w: 1 - (r - last) / fade };
  }
  return { shape, from: -1, w: 0 };
}
