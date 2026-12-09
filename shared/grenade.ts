// Grenade flight and blast, shared by the server and the clients.
//
// The server and every client run the same fixed steps from the same start (the server's
// 'grenade' message), so they agree on where a grenade bounces and stops without sending positions.
// The step uses only +, −, ×, ÷ and comparisons, which give the same result in every JavaScript
// engine (Math.sin, Math.exp and the like may not).
import { GRENADE, JUMP_SPEED, SPRINT_SPEED, chestHeight, HEAD_CENTER_Y, CROUCH_HEAD_CENTER_Y, type ThrowStyle } from './constants';
import type { Box, BoxKind } from './map';
import { lineOfSight, raycastWorld } from './physics';
import { dist3, type Vec3 } from './math';

/** Seconds per step. */
export const GRENADE_STEP = 1 / 120;
/** Real gravity: a thrown grenade flies a real arc (players fall with a snappier one). */
export const GRENADE_GRAVITY = 9.81;
const DRAG = 0.15; // share of the speed lost to the air per second (a little)

/** How a grenade bounces off what it hits: speed kept into and along the surface, and rolling friction (m/s²). */
interface SurfaceFeel {
  bounce: number;
  slide: number;
  roll: number;
}
const FEEL: Record<BoxKind | 'ground', SurfaceFeel> = {
  ground: { bounce: 0.22, slide: 0.55, roll: 6 }, // sand: a dull thud, and it stops quickly
  sandbag: { bounce: 0.12, slide: 0.4, roll: 7 },
  crate: { bounce: 0.3, slide: 0.72, roll: 2.5 },
  container: { bounce: 0.42, slide: 0.78, roll: 1.6 }, // steel: bounces and rolls
  concrete: { bounce: 0.36, slide: 0.75, roll: 2 },
  barrier: { bounce: 0.36, slide: 0.75, roll: 2 },
  wall: { bounce: 0.34, slide: 0.75, roll: 2 },
};

export interface GrenadeState {
  pos: Vec3; // centre
  vel: Vec3;
  resting: boolean;
}

/** A bounce worth hearing: where, how fast it hit the surface (m/s), and what it hit. */
export interface Bounce {
  pos: Vec3;
  speed: number;
  kind: BoxKind | 'ground';
}

const EPS = 1e-4;

/** What sweep() found. One object, reused: it is read straight after each call. */
interface Hit {
  t: number;
  axis: number;
  sign: number;
  kind: BoxKind | 'ground';
}
const HIT: Hit = { t: 0, axis: 0, sign: 0, kind: 'ground' };
const MOVE: Vec3 = [0, 0, 0]; // stepGrenade's move for the rest of the step, reused

/**
 * The first thing the moving centre hits from `p` over `d` (boxes grown by the radius, and the
 * ground), or null. The result is overwritten by the next call.
 */
function sweep(p: Vec3, d: Vec3, boxes: Box[], r: number): Hit | null {
  let best = 1;
  let axis = -1;
  let sign = 0;
  let kind: BoxKind | 'ground' = 'ground';
  for (const b of boxes) {
    const x0 = b.min[0] - r, y0 = b.min[1] - r, z0 = b.min[2] - r;
    const x1 = b.max[0] + r, y1 = b.max[1] + r, z1 = b.max[2] + r;
    // Already inside (it can't be thrown into a box, but a corner can graze one): ignore that box
    if (p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1 && p[2] > z0 && p[2] < z1) continue;
    let tmin = 0;
    let tmax = best;
    let a = -1;
    let s = 0;
    let miss = false;
    for (let k = 0; k < 3; k++) {
      const lo = k === 0 ? x0 : k === 1 ? y0 : z0;
      const hi = k === 0 ? x1 : k === 1 ? y1 : z1;
      if (d[k] > -1e-12 && d[k] < 1e-12) {
        if (p[k] < lo || p[k] > hi) {
          miss = true;
          break;
        }
        continue;
      }
      let t1 = (lo - p[k]) / d[k];
      let t2 = (hi - p[k]) / d[k];
      let sk = -1;
      if (t1 > t2) {
        const tmp = t1; t1 = t2; t2 = tmp;
        sk = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        a = k;
        s = sk;
      }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) {
        miss = true;
        break;
      }
    }
    if (miss || a < 0 || tmin >= best) continue;
    best = tmin;
    axis = a;
    sign = s;
    kind = b.kind;
  }
  // The ground (y = 0): the centre stays a radius above it
  if (d[1] < 0 && p[1] + d[1] < r) {
    const t = p[1] > r ? (r - p[1]) / d[1] : 0; // already at (or a hair below) the ground: now
    if (t < best) {
      best = t;
      axis = 1;
      sign = 1;
      kind = 'ground';
    }
  }
  if (axis < 0) return null;
  HIT.t = best;
  HIT.axis = axis;
  HIT.sign = sign;
  HIT.kind = kind;
  return HIT;
}

/** What the grenade is lying on (a floor right under it), or null in the air. */
function support(p: Vec3, boxes: Box[], r: number): BoxKind | 'ground' | null {
  if (p[1] <= r + 1e-3) return 'ground';
  for (const b of boxes) {
    if (p[0] < b.min[0] || p[0] > b.max[0] || p[2] < b.min[2] || p[2] > b.max[2]) continue;
    const gap = p[1] - r - b.max[1];
    if (gap > -1e-3 && gap < 1e-3) return b.kind;
  }
  return null;
}

/** One step of GRENADE_STEP seconds. Returns the hardest bounce in it, if any. */
export function stepGrenade(g: GrenadeState, boxes: Box[]): Bounce | null {
  if (g.resting) return null;
  const r = GRENADE.radius;
  const dt = GRENADE_STEP;
  const v = g.vel;
  const p = g.pos;
  v[1] -= GRENADE_GRAVITY * dt;
  const keep = 1 - DRAG * dt;
  v[0] *= keep; v[1] *= keep; v[2] *= keep;
  let bounce: Bounce | null = null;
  let left = dt;
  for (let i = 0; i < 4 && left > 0; i++) {
    const d = MOVE;
    d[0] = v[0] * left; d[1] = v[1] * left; d[2] = v[2] * left;
    const hit = sweep(p, d, boxes, r);
    if (!hit) {
      p[0] += d[0]; p[1] += d[1]; p[2] += d[2];
      break;
    }
    // Up to the surface (a hair short), then off it: most of the speed into it is lost, some along it
    const t = hit.t > EPS ? hit.t - EPS : 0;
    p[0] += d[0] * t; p[1] += d[1] * t; p[2] += d[2] * t;
    const feel = FEEL[hit.kind];
    const into = -v[hit.axis] * hit.sign; // speed towards the surface
    if (into > 0) {
      for (let k = 0; k < 3; k++) if (k !== hit.axis) v[k] *= feel.slide;
      v[hit.axis] = into * feel.bounce * hit.sign;
      if (into > 0.6 && (!bounce || into > bounce.speed)) bounce = { pos: [p[0], p[1], p[2]], speed: into, kind: hit.kind };
    }
    left *= 1 - t;
  }
  // On a floor: no hopping in place, and it rolls to a stop (quickly on sand)
  const floor = support(p, boxes, r);
  if (floor && v[1] < 0.5 && v[1] > -0.5) {
    v[1] = 0;
    const speed = Math.sqrt(v[0] * v[0] + v[2] * v[2]);
    const slow = FEEL[floor].roll * dt;
    if (speed <= slow + 0.02) {
      v[0] = v[2] = 0;
      g.resting = true;
    } else {
      const k = (speed - slow) / speed;
      v[0] *= k;
      v[2] *= k;
    }
  }
  return bounce;
}

/**
 * The velocity of a grenade thrown along `dir` (unit, where the thrower looks) in `style`: a little
 * above the aim (more for the lob), plus `carry`, the thrower's own velocity. (Server only: it uses
 * trigonometry, so the clients get the result in the 'grenade' message instead.)
 */
export function throwVelocity(style: ThrowStyle, dir: Vec3, carry: Vec3): Vec3 {
  const { speed, lift } = GRENADE.throws[style];
  const pitch = Math.min(1.35, Math.asin(Math.max(-1, Math.min(1, dir[1]))) + lift);
  const flat = Math.hypot(dir[0], dir[2]) || 1;
  const fx = dir[0] / flat, fz = dir[2] / flat;
  const c = Math.cos(pitch);
  return [fx * c * speed + carry[0], Math.sin(pitch) * speed + carry[1], fz * c * speed + carry[2]];
}

/** The share of the thrower's own velocity a throw carries: no more than running and jumping speeds. */
export function keepCarry(carry: Vec3): Vec3 {
  const flat = Math.hypot(carry[0], carry[2]);
  const k = flat > SPRINT_SPEED ? SPRINT_SPEED / flat : 1;
  return [carry[0] * k, Math.min(JUMP_SPEED, Math.max(-15, carry[1])), carry[2] * k];
}

/**
 * Where a grenade thrown from the hand at `origin` starts: there, unless a wall is between the eyes
 * and the hand (throwing with your face to a wall), then just in front of the wall.
 */
export function throwOrigin(eye: Vec3, origin: Vec3, boxes: Box[]): Vec3 {
  const dx = origin[0] - eye[0], dy = origin[1] - eye[1], dz = origin[2] - eye[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return [eye[0], eye[1], eye[2]];
  const d: Vec3 = [dx / len, dy / len, dz / len];
  const hit = raycastWorld(eye, d, len + GRENADE.radius, boxes);
  const t = hit ? Math.max(0, hit.t - GRENADE.radius - 0.03) : len;
  return [eye[0] + d[0] * t, Math.max(GRENADE.radius + 0.01, eye[1] + d[1] * t), eye[2] + d[2] * t];
}

/**
 * How much of a soldier the blast at `center` reaches: their legs, chest and head, each in the open
 * from it or behind cover. Returns the share in the open (0-1) and the distance to the nearest part
 * in the open (m).
 */
export function blastReach(center: Vec3, feet: Vec3, crouching: boolean, boxes: Box[]) {
  // Just above where it lies, so a grenade on a crate top isn't hidden by the crate
  const c: Vec3 = [center[0], center[1] + 0.08, center[2]];
  const parts: Vec3[] = [
    [feet[0], feet[1] + 0.3, feet[2]],
    [feet[0], feet[1] + chestHeight(crouching), feet[2]],
    [feet[0], feet[1] + (crouching ? CROUCH_HEAD_CENTER_Y : HEAD_CENTER_Y), feet[2]],
  ];
  let open = 0;
  let nearest = Infinity;
  for (const pt of parts) {
    if (!lineOfSight(c, pt, boxes)) continue;
    open++;
    nearest = Math.min(nearest, dist3(c, pt));
  }
  return { exposure: open / parts.length, distance: nearest };
}
