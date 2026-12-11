/**
 * How the first-person gun moves with you: the bob of your steps, the sway behind the mouse, the
 * dip when you land and the sprint carry. Springs throughout (see Daniel Holden's "Spring-It-On"),
 * so each movement eases in and out and settles the same at any frame rate.
 */

export interface MotionInput {
  /** Your speed over the ground (m/s) */
  speed: number;
  onGround: boolean;
  /** 0 hip .. 1 aiming down the sights */
  ads: number;
  sprinting: boolean;
  /** Mouse movement this frame */
  lookDX: number;
  lookDY: number;
}

/** A critically damped spring: no overshoot, eases in and out. `halflife` (s) sets its speed. */
function damp(s: { x: number; v: number }, target: number, halflife: number, dt: number) {
  const y = (2 * Math.LN2) / Math.max(halflife, 1e-5);
  const j0 = s.x - target;
  const j1 = s.v + j0 * y;
  const e = Math.exp(-y * dt);
  s.x = e * (j0 + j1 * dt) + target;
  s.v = e * (s.v - j1 * y * dt);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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
  private wasGround = true;

  step(dt: number, f: MotionInput) {
    damp(this.sprintS, f.sprinting ? 1 : 0, f.sprinting ? SPRINT_IN : SPRINT_OUT, dt);
    this.sprint = clamp(this.sprintS.x, 0, 1);

    if (f.onGround && !this.wasGround) this.dipV += LAND_KICK;
    this.wasGround = f.onGround;

    // Bob: up and down twice a step and across once, smooth at the top and bottom (a cos², where
    // a |cos| had a sharp corner at every footfall). Its size eases in and out with your speed,
    // and with leaving and landing on the ground.
    damp(this.bobAmt, f.onGround ? Math.min(1, f.speed / 5.5) : 0, 0.06, dt);
    const moving = Math.max(0, this.bobAmt.x);
    if (moving > 0.01) this.bob += dt * (6 + f.speed * 1.2);
    const amt = moving * (1 - f.ads * 0.85) * (1 + this.sprint * 0.8);
    const c = Math.cos(this.bob);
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
    this.roll = this.swayX * SWAY_ROLL;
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
