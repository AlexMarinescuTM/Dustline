// Gloved hands, shaped like real ones.
//
// A hand is a skeleton (the wrist, the palm's bones, three bones per finger, the thumb) posed
// joint by joint, wrapped in one smooth surface (sdfMesh.ts): fingers that taper and are a little
// oval, with knuckles at the joints, soft pads and creases on the palm side, webbing where they
// join the palm, the palm's padded mounds and the wrist. Over it go the parts of a tactical glove:
// a moulded knuckle guard and pads over the middle knuckles (rubber), a palm patch and fingertip
// reinforcements (synthetic suede), all as raised layers that follow the hand's surface.
//
// A pose places the wrist and says which way the hand points and the back of the hand faces;
// curlFinger and curlThumb then bend each finger round whatever it holds (a grip, a handguard, a
// grenade, the other hand), given as a distance function, until it rests on it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Ellipsoid, RoundBox, RoundCone, SdfScene, meshSdf, smax, type Sdf, type Shape, type V3 } from './sdfMesh';

/** One finger's bend (radians): at the knuckle (MCP), the middle joint (PIP) and the end joint (DIP); and its spread towards the thumb. */
export interface FingerBend {
  mcp: number;
  pip: number;
  dip: number;
  spread?: number;
}

/**
 * The thumb: `abduct` lifts it away from the palm (towards the palm side), `flex` swings it across
 * the palm towards the little finger, `roll` turns it about its own length; then its two joints bend.
 */
export interface ThumbBend {
  abduct: number;
  flex: number;
  roll?: number;
  mcp: number;
  ip: number;
}

export interface HandPose {
  /** 1: a right hand, -1: a left hand. */
  side: 1 | -1;
  /** The wrist joint. */
  wrist: V3;
  /** From the wrist towards the middle finger's knuckle. */
  forward: V3;
  /** Which way the back of the hand faces (made square to `forward`). */
  back: V3;
  /** Index, middle, ring and little finger. */
  fingers: [FingerBend, FingerBend, FingerBend, FingerBend];
  thumb: ThumbBend;
  /** 0..1: how much the palm cups (the ring and little fingers' knuckles drop towards the palm, as in a firm grip). */
  cup?: number;
}

/** A pose with the fingers straight and the thumb at rest. */
export function handPose(side: 1 | -1, wrist: V3, forward: V3, back: V3): HandPose {
  const straight = (): FingerBend => ({ mcp: 0.1, pip: 0.15, dip: 0.1 });
  return { side, wrist, forward, back, fingers: [straight(), straight(), straight(), straight()], thumb: { abduct: 0.3, flex: 0, mcp: 0.1, ip: 0.1 } };
}

// ---- Vectors ---------------------------------------------------------------------------

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const mad = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const lerp = (a: V3, b: V3, t: number): V3 => mad(a, sub(b, a), t);
const dist2 = (a: V3, b: V3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
/** `v` with its part along `n` (unit) taken out, made unit. */
const square = (v: V3, n: V3): V3 => norm(mad(v, n, -dot(v, n)));
/** Turns unit vector `a` towards `towards` (made square to it) by `angle`. */
const swing = (a: V3, towards: V3, angle: number): V3 => {
  const t = square(towards, a);
  return norm(add(mul(a, Math.cos(angle)), mul(t, Math.sin(angle))));
};

// ---- Anatomy (a man's hand in a glove, metres) ----------------------------------------
//
// Hand space: r towards the thumb, y from the wrist towards the fingers, z out of the back of the
// hand. The wrist joint is at the origin.

interface FingerShape {
  mcp: V3; // the knuckle joint (r, y, z)
  carpal: V3; // where its palm bone starts
  splay: number; // its spread at rest (towards the thumb)
  len: [number, number, number]; // knuckle → middle joint → end joint → the centre of the tip
  rad: [number, number, number, number]; // the half-width at each of those four points
}
/**
 * The fingers' bones are 10% shorter than first built (the thumb's 5%), and the palm is unchanged:
 * the fingers looked too long for the palm. The wrist joint to the middle fingertip is now about
 * 18.7 cm (was 19.7), an average man's hand in a thin glove.
 */
const FINGER_LENGTH = 0.9, THUMB_LENGTH = 0.95;
const fingerBones = (a: number, b: number, c: number): [number, number, number] => [a * FINGER_LENGTH, b * FINGER_LENGTH, c * FINGER_LENGTH];
const FINGERS: FingerShape[] = [
  { mcp: [0.027, 0.091, 0.0], carpal: [0.013, 0.024, -0.001], splay: 0.07, len: fingerBones(0.042, 0.025, 0.018), rad: [0.0102, 0.0092, 0.0083, 0.0075] },
  { mcp: [0.0075, 0.095, 0.001], carpal: [0.004, 0.024, 0.0], splay: 0.0, len: fingerBones(0.046, 0.029, 0.019), rad: [0.0105, 0.0095, 0.0085, 0.0077] },
  { mcp: [-0.0115, 0.091, 0.0], carpal: [-0.006, 0.024, -0.001], splay: -0.06, len: fingerBones(0.043, 0.028, 0.019), rad: [0.01, 0.009, 0.0081, 0.0073] },
  { mcp: [-0.0295, 0.082, -0.002], carpal: [-0.016, 0.026, -0.002], splay: -0.14, len: fingerBones(0.034, 0.02, 0.016), rad: [0.0089, 0.008, 0.0072, 0.0066] },
];
const THUMB = {
  cmc: [0.021, 0.018, -0.011] as V3, // the joint at the base of the palm
  rest: [0.62, 0.74, -0.26] as V3, // the way its palm bone points at rest
  len: [0.044, 0.031, 0.021].map((l) => l * THUMB_LENGTH),
  rad: [0.0136, 0.0118, 0.0105, 0.0091],
};
const FLAT = 0.86; // a finger's thickness across, front to back, as a share of its width

/** A posed skeleton in the pose's space: joint positions, and each bone's "back" direction. */
interface Chain {
  joints: V3[]; // 4: base, two joints, the centre of the tip
  backs: V3[]; // 3: which way each bone's back faces
  rad: number[]; // 4
}
export interface Skeleton {
  pose: HandPose;
  /** Hand space to the pose's space. */
  at: (r: number, y: number, z: number) => V3;
  dir: (r: number, y: number, z: number) => V3;
  R: V3;
  Y: V3;
  Z: V3;
  fingers: Chain[];
  thumb: Chain;
  carpals: V3[];
}

function fingerChain(sk: Omit<Skeleton, 'fingers' | 'thumb' | 'carpals'>, i: number, bend: FingerBend, cup: number): Chain {
  const F = FINGERS[i];
  const drop = [0, 0, 0.004, 0.008][i] * cup; // the palm's arch: the outer knuckles drop towards the palm
  const base = sk.at(F.mcp[0], F.mcp[1] - drop * 0.3, F.mcp[2] - drop);
  // Fingers fan out when straight and draw together as they close (as round a grip)
  const a = F.splay * (1 - 0.7 * Math.min(1, Math.max(0, (bend.mcp + bend.pip) / 1.6))) + (bend.spread ?? 0);
  const d0 = sk.dir(Math.sin(a), Math.cos(a), 0);
  const Z = sk.Z;
  const joints: V3[] = [base];
  const backs: V3[] = [];
  let th = 0;
  const angles = [bend.mcp, bend.pip, bend.dip];
  for (let k = 0; k < 3; k++) {
    th += angles[k];
    const seg = add(mul(d0, Math.cos(th)), mul(Z, -Math.sin(th))); // bending towards the palm
    backs.push(add(mul(d0, Math.sin(th)), mul(Z, Math.cos(th))));
    joints.push(mad(joints[k], seg, F.len[k]));
  }
  return { joints, backs, rad: [...F.rad] };
}

function thumbChain(sk: Omit<Skeleton, 'fingers' | 'thumb' | 'carpals'>, t: ThumbBend): Chain {
  const base = sk.at(...THUMB.cmc);
  let d = norm(sk.dir(...THUMB.rest));
  d = swing(d, mul(sk.Z, -1), t.abduct); // away from the palm
  d = swing(d, mul(sk.R, -1), t.flex); // across the palm
  // Its nail faces out and back at rest; the joints bend it the other way, towards the fingers
  let n = square(add(mul(sk.R, 0.5), mul(sk.Z, 0.85)), d);
  const roll = t.roll ?? 0;
  n = norm(add(mul(n, Math.cos(roll)), mul(cross(d, n), Math.sin(roll) * -sk.pose.side)));
  const joints: V3[] = [base, mad(base, d, THUMB.len[0])];
  const backs: V3[] = [n];
  let seg = d, back = n;
  for (const [k, ang] of [[1, t.mcp], [2, t.ip]] as const) {
    const s2 = add(mul(seg, Math.cos(ang)), mul(back, -Math.sin(ang)));
    back = add(mul(seg, Math.sin(ang)), mul(back, Math.cos(ang)));
    seg = s2;
    backs.push(back);
    joints.push(mad(joints[k], seg, THUMB.len[k]));
  }
  return { joints, backs, rad: [...THUMB.rad] };
}

export function skeleton(pose: HandPose): Skeleton {
  const Y = norm(pose.forward);
  const Z = square(pose.back, Y);
  const R = mul(cross(Y, Z), -pose.side); // towards the thumb
  const O = pose.wrist;
  const at = (r: number, y: number, z: number): V3 => [
    O[0] + R[0] * r + Y[0] * y + Z[0] * z,
    O[1] + R[1] * r + Y[1] * y + Z[1] * z,
    O[2] + R[2] * r + Y[2] * y + Z[2] * z,
  ];
  const dir = (r: number, y: number, z: number): V3 => norm([R[0] * r + Y[0] * y + Z[0] * z, R[1] * r + Y[1] * y + Z[1] * z, R[2] * r + Y[2] * y + Z[2] * z]);
  const base = { pose, at, dir, R, Y, Z };
  const cup = pose.cup ?? 0;
  return {
    ...base,
    fingers: pose.fingers.map((b, i) => fingerChain(base, i, b, cup)),
    thumb: thumbChain(base, pose.thumb),
    carpals: FINGERS.map((F) => at(...F.carpal)),
  };
}

// ---- The hand's surface ----------------------------------------------------------------

/** A digit's shapes: tapering, slightly oval bones, knuckles at the joints and pads underneath. */
function digitShapes(c: Chain, flat: number, knuckle: [number, number]): Shape[] {
  const shapes: Shape[] = [];
  const { joints: j, backs: bk, rad } = c;
  for (let k = 0; k < 3; k++) shapes.push(new RoundCone(j[k], j[k + 1], rad[k], rad[k + 1], flat, bk[k]));
  for (let k = 1; k <= 2; k++) {
    // The joint: a little wider than the bones either side, most of all across the back
    const seg = norm(sub(j[k + 1], j[k - 1]));
    const back = square(add(bk[k - 1], bk[k]), seg);
    const side = cross(seg, back);
    const r = rad[k];
    shapes.push(new Ellipsoid(mad(j[k], back, r * 0.05), [side, seg, back], [r * knuckle[k - 1], r * 0.9, r * 0.86]));
  }
  for (let k = 0; k < 3; k++) {
    // The soft pad under each bone (the creases at the joints fall between them)
    const seg = sub(j[k + 1], j[k]);
    const len = Math.hypot(seg[0], seg[1], seg[2]);
    const s = mul(seg, 1 / len);
    const back = bk[k];
    const r = (rad[k] + rad[k + 1]) / 2;
    const mid = lerp(j[k], j[k + 1], k === 2 ? 0.45 : 0.5);
    shapes.push(new Ellipsoid(mad(mid, back, -r * 0.3), [cross(s, back), s, back], [r * 0.84, len * (k === 2 ? 0.55 : 0.42), r * 0.62]));
  }
  return shapes;
}

/** The palm: its bones, the padded body, the mounds at its heel and below the fingers, and the wrist. */
function palmShapes(sk: Skeleton): Shape[] {
  const { at, R, Y, Z } = sk;
  const shapes: Shape[] = [];
  const axes: [V3, V3, V3] = [R, Y, Z];
  sk.fingers.forEach((f, i) => {
    const r0 = FINGERS[i].rad[0];
    shapes.push(new RoundCone(sk.carpals[i], f.joints[0], r0 * 0.95, r0 * 1.08, 0.8, Z));
  });
  shapes.push(new RoundBox(at(-0.002, 0.052, -0.002), axes, [0.034, 0.033, 0.0125], 0.0095)); // the body
  shapes.push(new Ellipsoid(at(-0.026, 0.038, -0.009), axes, [0.0125, 0.03, 0.012])); // the mound at the heel, below the little finger
  shapes.push(new Ellipsoid(at(-0.001, 0.082, -0.0085), axes, [0.036, 0.0115, 0.0088])); // the pad below the fingers
  shapes.push(new RoundCone(at(0, -0.045, -0.001), at(0, 0.014, -0.002), 0.0262, 0.0285, 0.72, Z)); // the wrist
  return shapes;
}

/** The thumb's mound (thenar) at the base of the palm, which moves with the thumb. */
function thenar(sk: Skeleton): Shape {
  const c = sk.thumb;
  const d = norm(sub(c.joints[1], c.joints[0]));
  const n = c.backs[0];
  const centre = mad(mad(mad(c.joints[0], d, 0.016), n, -0.0055), sk.R, -0.006);
  return new Ellipsoid(centre, [norm(cross(d, n)), d, n], [0.0155, 0.026, 0.0125]);
}

/** The whole hand as one blended surface: the palm, and each finger and the thumb blended into it. */
export function handScene(sk: Skeleton): SdfScene {
  return new SdfScene(
    { shapes: palmShapes(sk), blend: 0.011 },
    [
      ...sk.fingers.map((f) => ({ shapes: digitShapes(f, FLAT, [1.04, 1.03]), blend: 0.0042, join: 0.0075 })),
      { shapes: [...digitShapes(sk.thumb, 0.88, [1.06, 1.04]), thenar(sk)], blend: 0.004, join: 0.011 },
    ],
  );
}

// ---- Bending fingers round what they hold ------------------------------------------------

/**
 * How badly a bent finger sits on `target`: pushed into it costs a lot, short of it a little (the
 * tip most), and pushed into the palm (`palm`) costs too.
 */
function fit(c: Chain, target: Sdf, palm: Sdf | null, tipWeight: number, palmFrom = 0) {
  let cost = 0;
  const w = [0.25, 0.5, 1.0];
  for (let k = 0; k < 3; k++) {
    for (const t of k === 2 ? [0.35, 0.75, 1] : [0.3, 0.7, 1]) {
      const p = lerp(c.joints[k], c.joints[k + 1], t);
      const r = c.rad[k] + (c.rad[k + 1] - c.rad[k]) * t;
      const gap = target(p[0], p[1], p[2]) - r * 0.92;
      if (gap < 0) cost += 3000 * gap * gap;
      else cost += w[k] * (k === 2 && t === 1 ? tipWeight : 1) * (gap < 0.04 ? gap * gap : 0.0016 + 0.08 * (gap - 0.04)); // still pulled in from far
      if (palm && k >= palmFrom) {
        const inPalm = palm(p[0], p[1], p[2]) - r * 0.6;
        if (inPalm < 0) cost += 800 * inPalm * inPalm;
      }
    }
  }
  return cost;
}

/** The palm's surface alone (for keeping fingers out of it). */
function palmSdf(sk: Skeleton): Sdf {
  const s = new SdfScene({ shapes: palmShapes(sk), blend: 0.011 }, []);
  return (x, y, z) => s.d(x, y, z);
}

export interface CurlLimits {
  mcp?: [number, number];
  pip?: [number, number];
  dip?: [number, number];
  spread?: number;
  /** How much a gap at the fingertip counts against one along the finger (default 3). */
  tip?: number;
  /** Where the fingertip's centre should go, if somewhere (a trigger finger): pulled there as well. */
  aim?: V3;
  /** How hard the fingertip is pulled to `aim`, against resting along the target (default 0.4). */
  aimWeight?: number;
}

/**
 * Bends finger `i` (0 index … 3 little) so it wraps round `target` and rests on it, with the
 * rest of the pose as it is. Returns the bend (and sets it in the pose).
 */
export function curlFinger(pose: HandPose, i: number, target: Sdf, lim: CurlLimits = {}): FingerBend {
  const sk = skeleton(pose);
  const palm = palmSdf(sk);
  const base = { pose, at: sk.at, dir: sk.dir, R: sk.R, Y: sk.Y, Z: sk.Z };
  const [m0, m1] = lim.mcp ?? [-0.2, 1.65];
  const [p0, p1] = lim.pip ?? [0, 1.85];
  const [d0, d1] = lim.dip ?? [0, 1.25];
  const spread = lim.spread ?? pose.fingers[i].spread ?? 0;
  const tip = lim.tip ?? 3;
  const aimWeight = lim.aimWeight ?? 0.4;
  let best: FingerBend = { mcp: m0, pip: p0, dip: d0, spread };
  let bestCost = Infinity;
  const tryBend = (b: FingerBend) => {
    // A real finger's joints move together: the last joint follows the middle one, and the
    // middle one doesn't fold far past the knuckle. Lean towards that, a little.
    const coupled = (b.dip - 0.68 * b.pip) ** 2 + Math.max(0, b.pip - b.mcp - 1.1) ** 2 + Math.max(0, -b.mcp) ** 2;
    const chain = fingerChain(base, i, b, pose.cup ?? 0);
    let c = fit(chain, target, palm, tip, 1) + 1e-5 * coupled; // (its first bone starts inside the palm's pad)
    if (lim.aim) c += aimWeight * dist2(chain.joints[3], lim.aim);
    if (c < bestCost) {
      bestCost = c;
      best = b;
    }
  };
  // Coarse, then finer round the best
  for (let m = m0; m <= m1 + 1e-9; m += 0.075)
    for (let p = p0; p <= p1 + 1e-9; p += 0.075)
      for (let d = d0; d <= d1 + 1e-9; d += 0.1) tryBend({ mcp: m, pip: p, dip: d, spread });
  for (const step of [0.025, 0.008]) {
    const c = best;
    for (let a = -3; a <= 3; a++)
      for (let b = -3; b <= 3; b++)
        for (let e = -3; e <= 3; e++) {
          const m = c.mcp + a * step, p = c.pip + b * step, d = c.dip + e * step;
          if (m < m0 || m > m1 || p < p0 || p > p1 || d < d0 || d > d1) continue;
          tryBend({ mcp: m, pip: p, dip: d, spread });
        }
  }
  pose.fingers[i] = best;
  return best;
}

export interface ThumbLimits {
  abduct?: [number, number];
  flex?: [number, number];
  roll?: number;
  mcp?: [number, number];
  ip?: [number, number];
  tip?: number;
  /** Where the thumb's tip should go, if somewhere (it is pulled there as well as onto the target). */
  aim?: V3;
  /** How hard the tip is pulled to `aim`, against resting on the target (default 0.4). */
  aimWeight?: number;
}

/** Bends the thumb so it wraps round `target` and rests on it. Returns the bend (and sets it in the pose). */
export function curlThumb(pose: HandPose, target: Sdf, lim: ThumbLimits = {}): ThumbBend {
  const sk = skeleton(pose);
  const palm = palmSdf(sk);
  const base = { pose, at: sk.at, dir: sk.dir, R: sk.R, Y: sk.Y, Z: sk.Z };
  const [a0, a1] = lim.abduct ?? [0, 1.2];
  const [f0, f1] = lim.flex ?? [-0.3, 1.1];
  const [m0, m1] = lim.mcp ?? [0, 1.0];
  const [i0, i1] = lim.ip ?? [0, 1.2];
  const roll = lim.roll ?? pose.thumb.roll ?? 0;
  const tip = lim.tip ?? 3;
  let best: ThumbBend = { abduct: a0, flex: f0, roll, mcp: m0, ip: i0 };
  let bestCost = Infinity;
  const tryBend = (b: ThumbBend) => {
    const chain = thumbChain(base, b);
    let cost = fit(chain, target, palm, tip, 1); // its first bone lies in the ball of the thumb, inside the palm
    if (lim.aim) {
      const t = chain.joints[3];
      cost += (lim.aimWeight ?? 0.4) * dist2(t, lim.aim);
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = b;
    }
  };
  const steps = (lo: number, hi: number, n: number) => Array.from({ length: n }, (_, k) => lo + ((hi - lo) * k) / (n - 1));
  for (const a of steps(a0, a1, 9))
    for (const f of steps(f0, f1, 9))
      for (const m of steps(m0, m1, 6))
        for (const ip of steps(i0, i1, 7)) tryBend({ abduct: a, flex: f, roll, mcp: m, ip });
  for (const step of [0.05, 0.015]) {
    const c = best;
    for (let a = -2; a <= 2; a++)
      for (let f = -2; f <= 2; f++)
        for (let m = -2; m <= 2; m++)
          for (let p = -2; p <= 2; p++) {
            const b = { abduct: c.abduct + a * step, flex: c.flex + f * step, roll, mcp: c.mcp + m * step, ip: c.ip + p * step };
            if (b.abduct < a0 || b.abduct > a1 || b.flex < f0 || b.flex > f1 || b.mcp < m0 || b.mcp > m1 || b.ip < i0 || b.ip > i1) continue;
            tryBend(b);
          }
  }
  pose.thumb = best;
  return best;
}

/**
 * Slides the hand along the way its back faces until its palm rests on `target` (the gap between
 * them `gap`), so a pose only needs to be roughly in place.
 */
export function seat(pose: HandPose, target: Sdf, gap = 0): boolean {
  const sk = skeleton(pose);
  // Points on the palm's surface, palm side
  const pts: V3[] = [];
  for (const r of [-0.025, -0.008, 0.01, 0.024])
    for (const y of [0.02, 0.04, 0.06, 0.08]) pts.push(sk.at(r, y, -0.014));
  const minGap = (s: number) => {
    let m = Infinity;
    for (const p of pts) m = Math.min(m, target(p[0] - sk.Z[0] * s, p[1] - sk.Z[1] * s, p[2] - sk.Z[2] * s));
    return m;
  };
  // s: how far to move towards the palm side. Step from well back until the palm first touches,
  // in steps small enough not to pass through a thin target; nothing in front of the palm: stay put.
  const STEP = 0.001;
  let lo = -0.04;
  if (minGap(lo) <= gap) return false;
  while (lo < 0.06 && minGap(lo + STEP) > gap) lo += STEP;
  if (lo >= 0.06) return false;
  let hi = lo + STEP;
  for (let it = 0; it < 20; it++) {
    const mid = (lo + hi) / 2;
    if (minGap(mid) > gap) lo = mid;
    else hi = mid;
  }
  const s = (lo + hi) / 2;
  pose.wrist = mad(pose.wrist, sk.Z, -s);
  return true;
}

// ---- The glove's details ---------------------------------------------------------------

/** A layer `out` thick over the surface `inner`, where `region` is negative, with rounded edges. */
function layer(inner: Sdf, out: number, depth: number, region: Sdf, edge: number): Sdf {
  return (x, y, z) => {
    const r = region(x, y, z);
    if (r > 0.006) return r; // far outside the region: it's no nearer than this
    const h = inner(x, y, z);
    return smax(smax(h - out, -(h + depth), 0.0006), r, edge);
  };
}

/**
 * Drops the triangles of a layer that lie inside the surface `inner` (the layer's underside,
 * hidden in the hand), and the vertices only they used.
 */
function dropHidden(geo: THREE.BufferGeometry, inner: Sdf, depth: number): THREE.BufferGeometry | null {
  const pos = geo.attributes.position.array as Float32Array;
  const nor = geo.attributes.normal.array as Float32Array;
  const idx = geo.index!.array;
  const keepTri: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const x = (pos[a] + pos[b] + pos[c]) / 3, y = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, z = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    if (inner(x, y, z) > -depth) keepTri.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  if (!keepTri.length) return null;
  const remap = new Int32Array(pos.length / 3).fill(-1);
  const p: number[] = [], n: number[] = [], index: number[] = [];
  for (const v of keepTri) {
    if (remap[v] < 0) {
      remap[v] = p.length / 3;
      p.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      n.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
    }
    index.push(remap[v]);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  out.setIndex(index);
  geo.dispose();
  return out;
}

function regionBounds(shapes: Shape[], pad: number): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const s of shapes)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], s.centre[k] - s.reach - pad);
      max[k] = Math.max(max[k], s.centre[k] + s.reach + pad);
    }
  return { min, max };
}

const sdfOf = (shapes: Shape[], k: number): Sdf => {
  const s = new SdfScene({ shapes, blend: k }, []);
  return (x, y, z) => s.d(x, y, z);
};

export interface HandGeometry {
  glove: THREE.BufferGeometry;
  /** The knuckle guard and finger pads (rubber). */
  guard: THREE.BufferGeometry | null;
  /** The palm patch and fingertips (synthetic suede). */
  trim: THREE.BufferGeometry | null;
  skeleton: Skeleton;
}

export interface HandDetail {
  /** Grid spacing for the hand (m). */
  cell: number;
  /** Grid spacing for the glove's details, or null to leave them out. */
  detail: number | null;
}
/** First-person hands, seen up close. */
export const VIEW_DETAIL: HandDetail = { cell: 0.0024, detail: 0.0016 };
/** Other soldiers' hands, seen from metres away. */
export const BODY_DETAIL: HandDetail = { cell: 0.0055, detail: null };

/** Meshes a posed hand: the glove, and its rubber and suede parts. */
export function buildHand(pose: HandPose, q: HandDetail = VIEW_DETAIL): HandGeometry {
  const sk = skeleton(pose);
  const scene = handScene(sk);
  const glove = meshSdf(scene, { cell: q.cell });
  if (!glove) throw new Error('buildHand: empty hand');
  if (q.detail === null) return { glove, guard: null, trim: null, skeleton: sk };

  const h = q.detail;
  const { at, R, Y, Z } = sk;
  const axes: [V3, V3, V3] = [R, Y, Z];
  const guards: THREE.BufferGeometry[] = [];
  const trims: THREE.BufferGeometry[] = [];
  /** The hand's surface near a region: only the shapes that can reach it (much quicker to ask). */
  const all = scene.shapes();
  const reach = scene.maxBlend() + 0.008;
  const near = (region: Shape[]): Sdf => {
    const { min, max } = regionBounds(region, reach);
    const keep = new Uint8Array(all.length);
    all.forEach((s, i) => {
      let gap = 0;
      for (let k = 0; k < 3; k++) gap += Math.max(0, min[k] - s.centre[k], s.centre[k] - max[k]) ** 2;
      keep[i] = Math.sqrt(gap) < s.reach ? 1 : 0;
    });
    return (x, y, z) => scene.d(x, y, z, keep);
  };
  /** Meshes a layer over the hand where `region` is, keeping only its top. */
  const piece = (list: THREE.BufferGeometry[], out: number, depth: number, region: Shape[], edge: number, cell: number) => {
    const reg = sdfOf(region, 0.004);
    const under = near(region);
    const g = meshSdf(layer(under, out, depth, reg, edge), { cell, ...regionBounds(region, 0.004) });
    const top = g && dropHidden(g, under, out * 0.35);
    if (top) list.push(top);
  };

  // Knuckle guard: a moulded pad over each knuckle, joined into one piece across the back of the hand
  const pads: Shape[] = sk.fingers.map((f, i) => new Ellipsoid(mad(f.joints[0], Z, 0.012), axes, [FINGERS[i].rad[0] * 1.15, 0.0125, 0.016]));
  const bridge = new RoundBox(at(-0.002, 0.084, 0.016), axes, [0.034, 0.008, 0.012], 0.006);
  piece(guards, 0.0024, 0.0016, [...pads, bridge], 0.0018, h * 1.2);
  // Pads over the middle knuckles, on the back of each finger's first bone
  for (const f of sk.fingers) {
    const back = f.backs[0];
    const s = norm(sub(f.joints[1], f.joints[0]));
    const pad = new Ellipsoid(mad(lerp(f.joints[0], f.joints[1], 0.72), back, 0.009), [cross(s, back), s, back], [0.0085, 0.011, 0.01]);
    piece(guards, 0.0016, 0.0016, [pad], 0.0014, h);
  }

  // Palm patch: the palm side of the palm, up to the pad below the fingers
  const palmPatch = new RoundBox(at(0.0, 0.05, -0.024), axes, [0.039, 0.043, 0.016], 0.012);
  piece(trims, 0.0009, 0.0022, [palmPatch], 0.002, h * 1.2);
  // Fingertips of the thumb, index and middle finger: the palm side and round the tip
  for (const c of [sk.thumb, sk.fingers[0], sk.fingers[1]]) {
    const [a, b] = [c.joints[2], c.joints[3]];
    const back = c.backs[2];
    const s = norm(sub(b, a));
    const centre = mad(lerp(a, b, 0.75), back, -c.rad[3] * 0.45);
    const reg = new Ellipsoid(centre, [cross(s, back), s, back], [c.rad[3] * 1.5, 0.017, c.rad[3] * 1.05]);
    piece(trims, 0.0008, 0.0022, [reg], 0.0016, h);
  }

  const merged = (list: THREE.BufferGeometry[]) => (list.length ? mergeGeometries(list) : null);
  return { glove, guard: merged(guards), trim: merged(trims), skeleton: sk };
}

/**
 * The inside of a finger's hook: the point the curled index finger of `pose` closes round (on the
 * palm side of its middle bone). Used to hang the grenade's pull ring on it.
 */
export function hookPoint(pose: HandPose, finger = 0): V3 {
  const c = skeleton(pose).fingers[finger];
  const mid = lerp(c.joints[1], c.joints[2], 0.5);
  return mad(mid, c.backs[1], -c.rad[2] * 1.15);
}
