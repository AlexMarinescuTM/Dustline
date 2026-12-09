// A desert combat boot, built once from distance fields (sdfMesh.ts) and shared by every soldier:
// a suede upper with a moulded toe cap and heel counter, a padded collar and a tongue, laces
// crossing the instep through eyelets, and a rubber sole with a raised heel and a lugged tread.
// Space: the ankle joint at the origin, the toe towards -z, the sole's tread at y = -ANKLE.
import * as THREE from 'three';
import { Ellipsoid, RoundBox, RoundCone, meshSdf, smax, smin, type Sdf, type V3 } from './sdfMesh';

const ANKLE = 0.08; // the ankle joint above the ground
const CELL = 0.0095; // mesh detail: seen from a few metres, or looking down at your own feet

export interface BootGeometry {
  upper: THREE.BufferGeometry; // suede
  sole: THREE.BufferGeometry; // rubber
  laces: THREE.BufferGeometry; // laces and eyelets
}

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
const AXES: [V3, V3, V3] = [X, Y, Z];

/** The foot's outline from above: a heel and a wider forefoot, joined (a 2D tapered capsule). */
function footprint(x: number, z: number, grow: number): number {
  // Heel centre (z = 0.025, r 0.043) to the ball of the foot (z = -0.135, r 0.052), then the toe
  const ax = 0, az = 0.025, ra = 0.043 + grow;
  const bx = -0.004, bz = -0.135, rb = 0.052 + grow;
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  const ux = dx / len, uz = dz / len;
  const px = x - ax, pz = z - az;
  const t = px * ux + pz * uz;
  const q = Math.abs(px * uz - pz * ux);
  const b = (ra - rb) / len, a = Math.sqrt(1 - b * b);
  const k = t * a - q * b;
  let d: number;
  if (k < 0) d = Math.hypot(q, t) - ra;
  else if (k > a * len) d = Math.hypot(q, t - len) - rb;
  else d = q * a + t * b - ra;
  // The toe: rounder and a little narrower than the ball of the foot
  const toe = Math.hypot((x + 0.004) / 0.9, z + 0.175) - 0.046 - grow;
  return smin(d, toe, 0.03);
}

/** A slab of the footprint between heights y0 and y1 (rounded edges, radius r). */
function slab(grow: number, y0: number, y1: number, r: number): Sdf {
  const mid = (y0 + y1) / 2, half = (y1 - y0) / 2;
  return (x, y, z) => {
    const across = footprint(x, z, grow - r);
    const up = Math.abs(y - mid) - half + r;
    return Math.min(Math.max(across, up), 0) + Math.hypot(Math.max(across, 0), Math.max(up, 0)) - r;
  };
}

function upperSdf(): Sdf {
  const g = -ANKLE;
  // The foot inside: from the heel up the shaft, over the instep, down to the toe
  const shaft = new RoundCone([0, -0.02, 0.008], [0, 0.085, 0.004], 0.053, 0.051, 0.88, X);
  const heel = new Ellipsoid([0, g + 0.048, 0.022], AXES, [0.043, 0.04, 0.042]);
  const instep = new RoundCone([0, -0.012, -0.02], [0, g + 0.045, -0.13], 0.052, 0.046, 0.78, Y);
  const ball = new Ellipsoid([-0.004, g + 0.04, -0.13], AXES, [0.054, 0.034, 0.06]);
  const toe = new Ellipsoid([-0.004, g + 0.038, -0.175], AXES, [0.046, 0.03, 0.045]);
  const collar = new RoundCone([0, 0.074, 0.01], [0, 0.088, 0.006], 0.058, 0.056, 0.88, X); // padded collar
  const tongue = new RoundBox([0, 0.055, -0.045], [X, [0, 0.9, -0.44], [0, 0.44, 0.9]], [0.026, 0.05, 0.012], 0.01);
  const shapes = [shaft, heel, instep, ball, toe, collar];
  return (x, y, z) => {
    let d = Infinity;
    for (const s of shapes) d = smin(d, s.d(x, y, z), 0.02);
    d = smin(d, tongue.d(x, y, z), 0.008);
    // Toe cap and heel counter: a seam where the extra leather is stitched on
    const cap = Math.hypot((x + 0.004) / 1.15, (y - g - 0.02) / 0.9, z + 0.17) - 0.062;
    const groove = Math.max(Math.abs(cap) - 0.0012, -(d + 0.0015)); // a shallow groove along it
    d = smax(d, -groove, 0.0008);
    // Open at the top (the trouser leg covers it), cut flat at the sole
    d = smax(d, y - 0.095, 0.004);
    return smax(d, g + 0.022 - y, 0.003);
  };
}

function soleSdf(): Sdf {
  const g = -ANKLE;
  const midsole = slab(0.006, g + 0.008, g + 0.028, 0.006);
  const heelBlock = new RoundBox([0, g + 0.012, 0.024], AXES, [0.046, 0.012, 0.044], 0.008);
  return (x, y, z) => {
    let d = smin(midsole(x, y, z), heelBlock.d(x, y, z), 0.006);
    // Lugs: grooves across the tread (and the instep's gap between heel and forefoot)
    if (y < g + 0.012) {
      const pitch = 0.02;
      const u = z - Math.floor(z / pitch + 0.5) * pitch;
      const groove = Math.max(Math.abs(u) - 0.0035, y - (g + 0.006));
      d = smax(d, -groove, 0.0015);
    }
    const arch = new Ellipsoid([0.0, g, -0.035], AXES, [0.06, 0.009, 0.03]);
    d = smax(d, -arch.d(x, y, z), 0.004);
    return d;
  };
}

function lacesSdf(upper: Sdf): Sdf {
  // Laces crossing the instep and up the front of the shaft, with an eyelet at each end. Each row
  // sits on the upper's surface: found by stepping out from inside the foot, square to the slope.
  const parts: { d: (x: number, y: number, z: number) => number }[] = [];
  const surface = (from: V3, dir: V3): V3 => {
    const p: V3 = [...from];
    for (let i = 0; i < 400 && upper(p[0], p[1], p[2]) < 0; i++) for (let k = 0; k < 3; k++) p[k] += dir[k] * 0.0005;
    return p;
  };
  const rows = 6;
  const w = 0.02;
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1); // 0: the top of the shaft, 1: low on the instep
    const inside: V3 = [0, 0.066 - 0.088 * t, 0.002 - 0.072 * t];
    const a = t * 0.8; // the slope turns from upright (the shaft) towards the instep
    const out: V3 = [0, Math.sin(a), -Math.cos(a)];
    const l = surface([-w, inside[1] - 0.004, inside[2]], out);
    const r = surface([w, inside[1] + 0.005, inside[2]], out);
    const lift = (p: V3, k: number): V3 => [p[0], p[1] + out[1] * k, p[2] + out[2] * k];
    parts.push(new RoundCone(lift(l, 0.0012), lift(r, 0.0012), 0.0032, 0.0032));
    parts.push(new Ellipsoid(lift([l[0] - 0.002, l[1], l[2]], 0.0002), AXES, [0.0042, 0.0042, 0.0028]));
    parts.push(new Ellipsoid(lift([r[0] + 0.002, r[1], r[2]], 0.0002), AXES, [0.0042, 0.0042, 0.0028]));
  }
  return (x, y, z) => {
    let d = Infinity;
    for (const p of parts) d = Math.min(d, p.d(x, y, z));
    return d;
  };
}

let cached: BootGeometry | null = null;

/** Keeps a boot built elsewhere (the hand worker, handPoses.ts), unless one is already built. */
export function primeBootGeometry(b: BootGeometry) {
  cached ??= b;
}

/** The boot's geometry (built on first use, then shared: clone it to merge it into a mesh). */
export function bootGeometry(): BootGeometry {
  if (cached) return cached;
  const box = (min: V3, max: V3) => ({ min, max });
  const upperShape = upperSdf();
  const upper = meshSdf(upperShape, { cell: CELL, ...box([-0.075, -ANKLE + 0.01, -0.235], [0.075, 0.11, 0.1]) });
  const sole = meshSdf(soleSdf(), { cell: 0.0085, ...box([-0.075, -ANKLE - 0.01, -0.24], [0.075, -ANKLE + 0.04, 0.1]) });
  const laces = meshSdf(lacesSdf(upperShape), { cell: 0.004, ...box([-0.04, -0.05, -0.2], [0.04, 0.09, -0.02]) });
  if (!upper || !sole || !laces) throw new Error('bootGeometry: empty part');
  cached = { upper, sole, laces };
  return cached;
}
