export type Vec3 = [number, number, number];

/** True for exactly three finite numbers. Use it on anything that arrives over the network. */
export function isVec3(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smallest signed difference between two angles (radians), in [-PI, PI]. */
export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Direction for a yaw/pitch pair. Same convention as a Three.js camera with
 * rotation order 'YXZ': yaw 0 looks down -Z, positive pitch looks up.
 */
export function dirFromYawPitch(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

/** Yaw that faces along (dx, dz). */
export function yawTowards(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

export function dist2D(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[2] - b[2]);
}

export function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Rotates a direction randomly inside a cone of the given half-angle (radians). */
export function applySpread(dir: Vec3, spread: number, rnd: () => number = Math.random): Vec3 {
  if (spread <= 0) return dir;
  // Build an orthonormal basis around dir
  const [dx, dy, dz] = dir;
  const up: Vec3 = Math.abs(dy) < 0.99 ? [0, 1, 0] : [1, 0, 0];
  // right = dir x up
  let rx = dy * up[2] - dz * up[1];
  let ry = dz * up[0] - dx * up[2];
  let rz = dx * up[1] - dy * up[0];
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl; ry /= rl; rz /= rl;
  // u = right x dir
  const ux = ry * dz - rz * dy;
  const uy = rz * dx - rx * dz;
  const uz = rx * dy - ry * dx;
  const r = Math.sqrt(rnd()) * Math.tan(spread);
  const a = rnd() * Math.PI * 2;
  const ox = Math.cos(a) * r;
  const oy = Math.sin(a) * r;
  return normalize([dx + rx * ox + ux * oy, dy + ry * ox + uy * oy, dz + rz * ox + uz * oy]);
}
