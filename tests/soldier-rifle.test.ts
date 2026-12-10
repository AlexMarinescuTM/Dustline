import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { skeleton } from '../src/game/hand';
import { HANDGUARD, RIFLE_GRIP, RIFLE_GRIP_W } from '../src/game/gunShapes';
import { posedHand, SOLDIER_RIFLE } from '../src/game/handPoses';
import { buildRifleParts, RIFLE_MUZZLE, rifleGeometry, rifleMaterials } from '../src/game/rifleModel';
import { profileX, type V3 } from '../src/game/sdfMesh';

// Building the hands takes a few seconds, longer on a slow CI runner than vitest's default 5 s
const SLOW = 20_000;

// Every soldier carries the player's own rifle (rifleModel.ts): the same parts, merged into one shape
// per material and shared, and held by hands posed round its grip and handguard (handPoses.ts).

const tris = (g: THREE.BufferGeometry) => g.index!.count / 3;
/** A point in the soldier's shoulder space, in the rifle's body space (the gun shapes'). */
const toBody = (p: number[]): V3 => [p[0] - SOLDIER_RIFLE[0], p[1] - SOLDIER_RIFLE[1], p[2] - SOLDIER_RIFLE[2]];

/** Each finger bone's middle (fingers `which`, bones 1 and 2: past the knuckle), in body space, with its radius. */
function boneMiddles(id: 'soldierRight' | 'soldierLeft', which: number[]) {
  const sk = skeleton(posedHand(id).pose);
  const out: { p: V3; r: number }[] = [];
  for (const i of which) {
    const f = sk.fingers[i];
    for (let k = 1; k < 3; k++) out.push({ p: toBody(f.joints[k].map((v, j) => (v + f.joints[k + 1][j]) / 2)), r: (f.rad[k] + f.rad[k + 1]) / 2 });
  }
  return out;
}

describe("the soldiers' rifle", () => {
  it("is the player's rifle, every part of it, merged into one shape per material and made once", () => {
    const { gun } = buildRifleParts(rifleMaterials());
    let parts = 0;
    gun.traverse((o) => {
      if (o instanceof THREE.Mesh) parts += tris(o.geometry);
    });
    const merged = rifleGeometry();
    expect([...merged.keys()].sort()).toEqual(['dark', 'grip', 'metal', 'polymer', 'steel']);
    let total = 0;
    for (const g of merged.values()) {
      for (const v of g.attributes.position.array) expect(Number.isFinite(v)).toBe(true);
      total += tris(g);
    }
    expect(total).toBe(parts);
    expect(rifleGeometry()).toBe(merged);
  });

  it("is an M4's length, with the muzzle where its shots leave it", () => {
    const box = new THREE.Box3();
    for (const g of rifleGeometry().values()) {
      g.computeBoundingBox();
      box.union(g.boundingBox!);
    }
    expect(box.max.z - box.min.z).toBeGreaterThan(0.85); // a real M4: 0.76 m with the stock closed, 0.84 m open
    expect(box.max.z - box.min.z).toBeLessThan(0.95);
    expect(box.min.z).toBeCloseTo(RIFLE_MUZZLE[2], 2);
  });

  it('is held round the grip by the right hand, its fingers on the grip and not through it', () => {
    const grip = profileX(RIFLE_GRIP, RIFLE_GRIP_W / 2);
    for (const { p, r } of boneMiddles('soldierRight', [1, 2, 3])) {
      const gap = grip(...p) - r;
      expect(gap).toBeGreaterThan(-0.003);
      expect(gap).toBeLessThan(0.008);
    }
  }, SLOW);

  it('is held under the handguard by the left hand, its fingers up the side and not through it', () => {
    const { y, apothem, z0, z1 } = HANDGUARD;
    const corner = apothem / Math.cos(Math.PI / 8); // the octagon's corners
    for (const { p, r } of boneMiddles('soldierLeft', [0, 1, 2, 3])) {
      expect(p[2]).toBeGreaterThan(z0);
      expect(p[2]).toBeLessThan(z1);
      const fromAxis = Math.hypot(p[0], p[1] - y) - r;
      expect(fromAxis).toBeGreaterThan(apothem - 0.003);
      expect(fromAxis).toBeLessThan(corner + 0.012);
    }
  }, SLOW);
});
