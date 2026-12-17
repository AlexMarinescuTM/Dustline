import type { Box } from './map';
import type { Vec3 } from './math';
import {
  BODY_HALF_WIDTH,
  BODY_HEIGHT,
  CROUCH_BODY_HEIGHT,
  CROUCH_HEAD_CENTER_Y,
  GRAVITY,
  HEAD_CENTER_Y,
  HEAD_RADIUS,
  LEAN_WALL_GAP,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  STEP_HEIGHT,
  eyeHeight,
  hingeShift,
  leanDrop,
  leanPivot,
  leanShift,
  rightOf,
} from './constants';

export interface Body {
  pos: Vec3; // feet position
  vel: Vec3;
  onGround: boolean;
}

const EPS = 1e-4;

function overlaps(p: Vec3, b: Box, r: number, h: number): boolean {
  return (
    p[0] - r < b.max[0] &&
    p[0] + r > b.min[0] &&
    p[1] < b.max[1] - EPS &&
    p[1] + h > b.min[1] &&
    p[2] - r < b.max[2] &&
    p[2] + r > b.min[2]
  );
}

function freeAt(p: Vec3, boxes: Box[], r: number, h: number): boolean {
  for (const b of boxes) if (overlaps(p, b, r, h)) return false;
  return true;
}

function resolveHorizontal(body: Body, axis: 0 | 2, boxes: Box[], r: number, h: number, canStep: boolean) {
  const p = body.pos;
  for (const b of boxes) {
    if (!overlaps(p, b, r, h)) continue;
    // Small ledges (stairs, a crate on top of another) are stepped onto automatically
    const rise = b.max[1] - p[1];
    if (canStep && rise > 0 && rise <= STEP_HEIGHT) {
      const lifted: Vec3 = [p[0], b.max[1], p[2]];
      if (freeAt(lifted, boxes, r, h)) {
        p[1] = b.max[1];
        continue;
      }
    }
    const v = body.vel[axis];
    if (v > 0) p[axis] = b.min[axis] - r - EPS;
    else if (v < 0) p[axis] = b.max[axis] + r + EPS;
    else {
      // Not moving on this axis but overlapping: push out the shortest way
      const pushNeg = p[axis] + r - b.min[axis];
      const pushPos = b.max[axis] - (p[axis] - r);
      p[axis] = pushNeg < pushPos ? b.min[axis] - r - EPS : b.max[axis] + r + EPS;
    }
  }
}

/**
 * Moves a player-sized body through the world with gravity, sliding along walls,
 * stepping up small ledges and landing on top of boxes.
 */
export function stepBody(body: Body, dt: number, boxes: Box[], r = PLAYER_RADIUS, h = PLAYER_HEIGHT) {
  // Sub-step to avoid tunnelling through thin walls on slow frames
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
  const sdt = dt / steps;
  for (let i = 0; i < steps; i++) {
    const canStep = body.onGround;
    body.vel[1] -= GRAVITY * sdt;

    body.pos[0] += body.vel[0] * sdt;
    resolveHorizontal(body, 0, boxes, r, h, canStep);
    body.pos[2] += body.vel[2] * sdt;
    resolveHorizontal(body, 2, boxes, r, h, canStep);

    body.pos[1] += body.vel[1] * sdt;
    body.onGround = false;
    for (const b of boxes) {
      if (!overlaps(body.pos, b, r, h)) continue;
      if (body.vel[1] <= 0) {
        body.pos[1] = b.max[1];
        body.onGround = true;
      } else {
        body.pos[1] = b.min[1] - h - EPS;
      }
      body.vel[1] = 0;
    }
    if (body.pos[1] <= 0) {
      body.pos[1] = 0;
      if (body.vel[1] < 0) body.vel[1] = 0;
      body.onGround = true;
    }
  }
}

export interface RayHit {
  t: number;
  normal: Vec3;
}

/** Ray vs axis-aligned box (slab method). `dir` must be normalized. */
export function rayBox(o: Vec3, d: Vec3, min: Vec3, max: Vec3, maxT: number): RayHit | null {
  let tmin = 0;
  let tmax = maxT;
  let axis = -1;
  let sign = 0;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < min[a] || o[a] > max[a]) return null;
      continue;
    }
    const inv = 1 / d[a];
    let t1 = (min[a] - o[a]) * inv;
    let t2 = (max[a] - o[a]) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1; t1 = t2; t2 = tmp;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = a;
      sign = s;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  const normal: Vec3 = [0, 0, 0];
  if (axis >= 0) normal[axis] = sign;
  return { t: tmin, normal };
}

/** Whether the ray hits the box within `maxT` (as rayBox, without working out where: nothing allocated). */
export function rayHitsBox(o: Vec3, d: Vec3, min: Vec3, max: Vec3, maxT: number): boolean {
  let tmin = 0;
  let tmax = maxT;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < min[a] || o[a] > max[a]) return false;
      continue;
    }
    const inv = 1 / d[a];
    let t1 = (min[a] - o[a]) * inv;
    let t2 = (max[a] - o[a]) * inv;
    if (t1 > t2) {
      const tmp = t1; t1 = t2; t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  return true;
}

/**
 * Whether anything (a box or the ground) is within `maxT` along the ray: raycastWorld's answer to
 * "is it blocked?", stopping at the first hit instead of looking for the nearest.
 */
export function rayBlocked(o: Vec3, d: Vec3, maxT: number, boxes: Box[]): boolean {
  if (d[1] < -1e-6) {
    const t = -o[1] / d[1];
    if (t >= 0 && t < maxT) return true;
  }
  for (const b of boxes) if (rayHitsBox(o, d, b.min, b.max, maxT)) return true;
  return false;
}

export function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number, maxT: number): number | null {
  const ox = o[0] - c[0], oy = o[1] - c[1], oz = o[2] - c[2];
  const b = ox * d[0] + oy * d[1] + oz * d[2];
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t < 0) t = -b + sq;
  if (t < 0 || t > maxT) return null;
  return t;
}

/** Nearest hit of a ray against the level geometry (and the ground plane). */
export function raycastWorld(o: Vec3, d: Vec3, maxT: number, boxes: Box[]): RayHit | null {
  let best: RayHit | null = null;
  let bestT = maxT;
  for (const b of boxes) {
    const hit = rayBox(o, d, b.min, b.max, bestT);
    if (hit && hit.t < bestT) {
      bestT = hit.t;
      best = hit;
    }
  }
  // Ground plane y = 0
  if (d[1] < -1e-6) {
    const t = -o[1] / d[1];
    if (t >= 0 && t < bestT) best = { t, normal: [0, 1, 0] };
  }
  return best;
}

/**
 * Ray vs a soldier's hitboxes (lower when crouching). Returns the distance and whether it was a
 * headshot. A leaning soldier (`lean`, with the view `yaw` that says which way is right) has the
 * head and the upper body moved sideways by leanShift (the head dipping by leanDrop); the legs
 * stay where they are. Looking up or down (`pitch`), the head moves with the hinge at the hips
 * (hingeShift): forward and down looking down, back looking up.
 */
export function rayPlayer(
  o: Vec3,
  d: Vec3,
  feet: Vec3,
  maxT: number,
  crouching = false,
  yaw = 0,
  lean = 0,
  pitch = 0,
): { t: number; head: boolean } | null {
  const headY = crouching ? CROUCH_HEAD_CENTER_Y : HEAD_CENTER_Y;
  const bodyH = crouching ? CROUCH_BODY_HEIGHT : BODY_HEIGHT;
  const [rx, rz] = rightOf(yaw);
  const hs = leanShift(lean, headY, crouching);
  const [hf, hd] = hingeShift(pitch, headY, crouching);
  const hy = headY - leanDrop(lean, headY, crouching) - hd;
  const fx = -Math.sin(yaw) * hf, fz = -Math.cos(yaw) * hf; // forward along the view
  const headT = raySphere(o, d, [feet[0] + rx * hs + fx, feet[1] + hy, feet[2] + rz * hs + fz], HEAD_RADIUS, maxT);
  const box = (y0: number, y1: number, s: number) =>
    rayBox(
      o,
      d,
      [feet[0] + rx * s - BODY_HALF_WIDTH, feet[1] + y0, feet[2] + rz * s - BODY_HALF_WIDTH],
      [feet[0] + rx * s + BODY_HALF_WIDTH, feet[1] + y1, feet[2] + rz * s + BODY_HALF_WIDTH],
      maxT,
    );
  let body: RayHit | null;
  if (Math.abs(lean) < 0.05) body = box(0, bodyH, 0);
  else {
    // Leaning: the legs up to the hips stay put, the torso above them moves out with the lean
    const pivot = leanPivot(crouching);
    const legs = box(0, pivot, 0);
    const torso = box(pivot, bodyH, leanShift(lean, (pivot + bodyH) / 2, crouching));
    body = legs && (!torso || legs.t <= torso.t) ? legs : torso;
  }
  if (headT !== null && (!body || headT <= body.t)) return { t: headT, head: true };
  if (body) return { t: body.t, head: false };
  return null;
}

/**
 * How far (0..1) a soldier standing at `feet` can lean to `side` (-1 left, 1 right) with the view
 * `yaw` before the head comes within LEAN_WALL_GAP of the level: 1 in the open, less beside a
 * wall, 0 pressed against one. Rays go sideways from the unleaned eyes and from lower on the
 * upper body, so a lean can't look or poke through a wall.
 */
export function leanLimit(feet: Vec3, crouching: boolean, yaw: number, side: number, boxes: Box[]): number {
  const [rx, rz] = rightOf(yaw);
  const d: Vec3 = [rx * Math.sign(side), 0, rz * Math.sign(side)];
  let limit = 1;
  for (const drop of [0, 0.3]) {
    const h = eyeHeight(crouching) - drop;
    const reach = leanShift(1, h, crouching);
    const hit = raycastWorld([feet[0], feet[1] + h, feet[2]], d, reach + LEAN_WALL_GAP, boxes);
    if (hit) limit = Math.min(limit, Math.max(0, (hit.t - LEAN_WALL_GAP) / reach));
  }
  return limit;
}

/**
 * The point `height` above a soldier's feet, moved (sideways, and down a little) by their lean: their eyes at
 * eyeHeight, their chest at chestHeight, and so on.
 */
export function bodyPoint(feet: Vec3, height: number, crouching: boolean, yaw: number, lean: number): Vec3 {
  const [rx, rz] = rightOf(yaw);
  const s = leanShift(lean, height, crouching);
  return [feet[0] + rx * s, feet[1] + height - leanDrop(lean, height, crouching), feet[2] + rz * s];
}

/** True if nothing in the level blocks the straight line from a to b. */
export function lineOfSight(a: Vec3, b: Vec3, boxes: Box[]): boolean {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  const d: Vec3 = [dx / len, dy / len, dz / len];
  for (const box of boxes) if (rayBox(a, d, box.min, box.max, len)) return false;
  return true;
}
