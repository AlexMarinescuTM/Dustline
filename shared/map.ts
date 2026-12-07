import type { Vec3 } from './math';
import { yawTowards } from './math';

export type BoxKind = 'wall' | 'concrete' | 'container' | 'crate' | 'sandbag' | 'barrier';

export interface Box {
  min: Vec3;
  max: Vec3;
  kind: BoxKind;
  color?: number;
}

export interface SpawnPoint {
  pos: Vec3;
  yaw: number;
}

/** Half size of the playable area (the arena spans -ARENA..ARENA on X and Z). */
export const ARENA = 30;

function box(cx: number, cz: number, w: number, d: number, h: number, kind: BoxKind, y0 = 0, color?: number): Box {
  return {
    min: [cx - w / 2, y0, cz - d / 2],
    max: [cx + w / 2, y0 + h, cz + d / 2],
    kind,
    color,
  };
}

/** Rotates a box 90° * k around the map centre (keeps the map fair for every spawn). */
function rotate(b: Box, k: number): Box {
  let [x0, y0, z0] = b.min;
  let [x1, y1, z1] = b.max;
  for (let i = 0; i < k; i++) {
    // (x, z) -> (-z, x)
    const nx0 = -z1, nx1 = -z0, nz0 = x0, nz1 = x1;
    x0 = nx0; x1 = nx1; z0 = nz0; z1 = nz1;
  }
  return { min: [x0, y0, z0], max: [x1, y1, z1], kind: b.kind, color: b.color };
}

const CONTAINER_COLORS = [0x9b3b2f, 0x2f5b8a, 0x4f6e3a, 0xb8672a, 0x2f6e6a, 0x8a7a55, 0x6b4a7a, 0x7a2f2f];

/** One quarter of the map; it is rotated 4 times around the centre. */
function quadrant(k: number): Box[] {
  const c1 = CONTAINER_COLORS[k * 2];
  const c2 = CONTAINER_COLORS[k * 2 + 1];
  return [
    // Shipping containers (2.6 m tall)
    box(-19, -19, 6, 2.4, 2.6, 'container', 0, c1),
    box(0, -19, 6, 2.4, 2.6, 'container', 0, c2),
    // Crate "stairs" to climb on top of the middle container
    box(3.75, -19, 1.1, 1.1, 2.2, 'crate'),
    box(4.95, -19, 1.1, 1.1, 1.1, 'crate'),
    // Central compound wall (one side, with a doorway in the middle)
    box(-3.85, -6, 4.7, 0.4, 3, 'concrete'),
    box(3.85, -6, 4.7, 0.4, 3, 'concrete'),
    // Sandbag lines (1 m – shoot over them or jump on them)
    box(-10, -10, 4, 0.8, 1.0, 'sandbag'),
    box(0, -24, 5, 0.8, 1.0, 'sandbag'),
    // Concrete jersey barrier
    box(-12, -23, 3, 0.6, 1.1, 'barrier'),
    // Crate clusters
    box(-23, -7, 1.1, 1.1, 1.1, 'crate'),
    box(-21.8, -7, 1.1, 1.1, 1.1, 'crate'),
    box(-23, -7, 1.1, 1.1, 1.1, 'crate', 1.1),
    box(-8, -14, 1.1, 1.1, 1.1, 'crate'),
    // Tall concrete cover wall
    box(-14, -5, 0.5, 3, 3, 'concrete'),
  ].map((b) => rotate(b, k));
}

export const MAP_BOXES: Box[] = [
  // Perimeter walls
  box(0, -ARENA - 0.5, ARENA * 2 + 2, 1, 5, 'wall'),
  box(0, ARENA + 0.5, ARENA * 2 + 2, 1, 5, 'wall'),
  box(-ARENA - 0.5, 0, 1, ARENA * 2, 5, 'wall'),
  box(ARENA + 0.5, 0, 1, ARENA * 2, 5, 'wall'),
  // Crates inside the compound
  box(0.8, -0.8, 1.1, 1.1, 1.1, 'crate'),
  box(0.8, -0.8, 1.1, 1.1, 1.1, 'crate', 1.1),
  box(-0.8, 0.8, 1.1, 1.1, 1.1, 'crate'),
  ...quadrant(0),
  ...quadrant(1),
  ...quadrant(2),
  ...quadrant(3),
];

function spawnAt(x: number, z: number): SpawnPoint {
  return { pos: [x, 0, z], yaw: yawTowards(-x, -z) };
}

export const SPAWN_POINTS: SpawnPoint[] = [
  spawnAt(-26, -26),
  spawnAt(26, -26),
  spawnAt(26, 26),
  spawnAt(-26, 26),
  spawnAt(0, -27),
  spawnAt(27, 0),
  spawnAt(0, 27),
  spawnAt(-27, 0),
  // Between the corner and middle spawns (room for 9 players: 8 bots + 1)
  spawnAt(-13, -27),
  spawnAt(27, -13),
  spawnAt(13, 27),
  spawnAt(-27, 13),
];
