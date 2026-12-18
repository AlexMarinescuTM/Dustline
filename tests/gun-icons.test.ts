// The loadout's gun icons (src/components/gunIcons.ts) are traced from the guns' real models: they
// must stay the models' size and shape, so a model whose outline changes fails here until its icon
// is traced again.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import * as THREE from 'three';
import { PRIMARIES, type PrimaryId } from '../shared/constants';
import { GUN_ICON_BOX, GUN_ICONS } from '../src/components/gunIcons';
import { rifleGeometry } from '../src/game/rifleModel';
import { sniperGeometry } from '../src/game/sniperModel';

/** Every point of a path ("M x y L x y ... Z", one or more loops) */
function points(d: string): [number, number][] {
  return [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
}

/** The model's side outline in icon units (10 mm): its length along z and its height */
function modelSize(geo: ReadonlyMap<string, THREE.BufferGeometry>) {
  const b = new THREE.Box3();
  for (const g of geo.values()) {
    g.computeBoundingBox();
    b.union(g.boundingBox!);
  }
  return { length: (b.max.z - b.min.z) * 100, height: (b.max.y - b.min.y) * 100 };
}

/** The MP5's: the bounds of every mesh in its .glb (each straight under the gun, unmoved). */
function glbSize(file: string) {
  const b = fs.readFileSync(file);
  const gltf = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))) as {
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[] }[];
  };
  const box = new THREE.Box3();
  for (const m of gltf.meshes)
    for (const p of m.primitives) {
      const a = gltf.accessors[p.attributes.POSITION];
      box.union(new THREE.Box3(new THREE.Vector3(...a.min), new THREE.Vector3(...a.max)));
    }
  return { length: (box.max.z - box.min.z) * 100, height: (box.max.y - box.min.y) * 100 };
}

const sizes: Record<PrimaryId, () => { length: number; height: number }> = {
  rifle: () => modelSize(rifleGeometry()),
  sniper: () => modelSize(sniperGeometry() as ReadonlyMap<string, THREE.BufferGeometry>),
  mp5: () => glbSize('src/game/models/mp5_submachine_gun.glb'),
  shotgun: () => glbSize('src/game/models/remington_870_shotgun.glb'),
};

describe('the loadout gun icons', () => {
  it('has one for every primary weapon, inside the shared view box', () => {
    for (const id of PRIMARIES) {
      const g = GUN_ICONS[id];
      for (const d of [g.all, g.mid, g.light]) {
        expect(d).toMatch(/^M.*Z$/);
        for (const [x, y] of points(d)) {
          expect(g.x + x).toBeGreaterThanOrEqual(0);
          expect(g.x + x).toBeLessThanOrEqual(GUN_ICON_BOX.w);
          expect(g.y + y).toBeGreaterThanOrEqual(0);
          expect(g.y + y).toBeLessThanOrEqual(GUN_ICON_BOX.h);
        }
      }
    }
  });

  it("is each gun's real length and height, traced from its model", () => {
    for (const id of PRIMARIES) {
      const pts = points(GUN_ICONS[id].all);
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const size = sizes[id]();
      // within 3 mm (the trace's pixel steps and simplification)
      expect(Math.abs(Math.max(...xs) - Math.min(...xs) - size.length)).toBeLessThan(0.3);
      expect(Math.abs(Math.max(...ys) - Math.min(...ys) - size.height)).toBeLessThan(0.3);
    }
  });

  it('draws the furniture inside the gun, the sniper and the shotgun longer than the rifle and the MP5 shortest', () => {
    for (const id of PRIMARIES) {
      const g = GUN_ICONS[id];
      const all = points(g.all), light = points(g.light);
      const span = (p: [number, number][]) => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0]))];
      const [a0, a1] = span(all), [l0, l1] = span(light);
      expect(l0).toBeGreaterThanOrEqual(a0 - 0.2);
      expect(l1).toBeLessThanOrEqual(a1 + 0.2);
    }
    const len = (id: PrimaryId) => { const xs = points(GUN_ICONS[id].all).map((p) => p[0]); return Math.max(...xs) - Math.min(...xs); };
    expect(len('sniper')).toBeGreaterThan(len('rifle'));
    expect(len('rifle')).toBeGreaterThan(len('mp5'));
    expect(len('shotgun')).toBeGreaterThan(len('rifle'));
  });
});
