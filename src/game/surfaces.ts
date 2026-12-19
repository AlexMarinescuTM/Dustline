// What a bullet hit: the level box under a point on its surface, and what it is made of.
// Used for impact sounds and impact particles, and to keep blood splatters on one face.
import { MAP_BOXES, type Box, type BoxKind } from '../../shared/map';
import type { Vec3 } from '../../shared/math';

/**
 * - `masonry`: the perimeter's block walls
 * - `stone`: concrete walls and jersey barriers
 * - `metal`: shipping containers
 * - `wood`: crates
 * - `sand`: sandbags and the ground
 */
export type Surface = 'masonry' | 'stone' | 'metal' | 'wood' | 'sand';

const KIND_SURFACE: Record<BoxKind, Surface> = {
  wall: 'masonry',
  concrete: 'stone',
  barrier: 'stone',
  container: 'metal',
  crate: 'wood',
  sandbag: 'sand',
};

/** The box whose face, facing `normal`, the point `at` lies on (null: the ground, or nothing). */
export function boxAt(at: Vec3, normal: Vec3): Box | null {
  const k = Math.abs(normal[0]) > 0.5 ? 0 : Math.abs(normal[1]) > 0.5 ? 1 : 2;
  const eps = 0.02;
  for (const b of MAP_BOXES) {
    if (Math.abs(at[k] - (normal[k] > 0 ? b.max[k] : b.min[k])) > eps) continue;
    let onFace = true;
    for (let i = 0; i < 3; i++) if (i !== k && (at[i] < b.min[i] - eps || at[i] > b.max[i] + eps)) onFace = false;
    if (onFace) return b;
  }
  return null;
}

/** What the surface at `at` (facing `normal`) is made of. */
export function surfaceAt(at: Vec3, normal: Vec3): Surface {
  const b = boxAt(at, normal);
  return b ? KIND_SURFACE[b.kind] : 'sand';
}

/** Place the emitter a centimetre outside the face so the line-of-sight ray doesn't
 * immediately hit the same box and muffle the strike on the exposed side. */
export function impactSoundPoint(at: Vec3, normal: Vec3): Vec3 {
  return [at[0] + normal[0] * 0.01, at[1] + normal[1] * 0.01, at[2] + normal[2] * 0.01];
}
