// The MP5 (src/game/mp5Model.ts) is the Blender model itself, loaded from its .glb: these check the
// file has the parts the game moves, each where the game expects it, and that the stand-in used
// when the file can't be had has the same parts.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import * as THREE from 'three';
import { buildMp5Parts, MP5_MUZZLE, MP5_PARTS, REAR_SIGHT, splitRearSight } from '../src/game/mp5Model';
import { MP5_SIGHT } from '../src/game/gunShapes';

interface GltfNode {
  name: string;
  mesh?: number;
  children?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}
const GLB = 'src/game/models/mp5_submachine_gun.glb';

function readGlb() {
  const b = fs.readFileSync(GLB);
  expect(b.toString('latin1', 0, 4)).toBe('glTF');
  const len = b.readUInt32LE(12);
  return JSON.parse(b.toString('utf8', 20, 20 + len)) as {
    nodes: GltfNode[];
    meshes: { name: string; primitives: { attributes: { POSITION: number; TEXCOORD_0?: number }; material?: number }[] }[];
    accessors: { min: number[]; max: number[] }[];
    materials: { name: string }[];
    extensionsRequired?: string[];
    animations?: unknown[];
  };
}

describe('the MP5 .glb', () => {
  const glb = readGlb();
  const byName = new Map(glb.nodes.map((n, i) => [n.name, i]));

  it('has every moving part under `gun`, each with its own mesh, none moved', () => {
    const gun = glb.nodes[byName.get('gun')!];
    expect(gun.children!.map((c) => glb.nodes[c].name).sort()).toEqual([...MP5_PARTS].sort());
    for (const p of MP5_PARTS) {
      const part = glb.nodes[byName.get(p)!];
      expect(part.children!.map((c) => glb.nodes[c].name), p).toContain(`${p}_mesh`);
      for (const n of [part, ...part.children!.map((c) => glb.nodes[c])]) {
        expect(n.translation ?? [0, 0, 0], n.name).toEqual([0, 0, 0]);
        expect(n.rotation ?? [0, 0, 0, 1], n.name).toEqual([0, 0, 0, 1]);
        expect(n.scale ?? [1, 1, 1], n.name).toEqual([1, 1, 1]);
      }
    }
    // the magazine's top round, shown on a magazine taken out with rounds in it
    expect(glb.nodes[byName.get('mag')!].children!.map((c) => glb.nodes[c].name)).toContain('round');
  });

  it('is one worn material with texture coordinates, and no animations (the game moves the parts)', () => {
    expect(glb.materials.map((m) => m.name)).toEqual(['mp5_worn']);
    for (const m of glb.meshes) for (const p of m.primitives) expect(p.attributes.TEXCOORD_0, m.name).toBeDefined();
    expect(glb.animations ?? []).toHaveLength(0);
    for (const e of glb.extensionsRequired ?? []) expect(['EXT_texture_webp']).toContain(e);
  });

  it('is the MP5A3: 664 mm long, its muzzle where the flash comes from, its bore on z', () => {
    const box = new THREE.Box3();
    for (const m of glb.meshes)
      for (const p of m.primitives) {
        const a = glb.accessors[p.attributes.POSITION];
        box.union(new THREE.Box3(new THREE.Vector3(...a.min), new THREE.Vector3(...a.max)));
      }
    expect(box.max.z - box.min.z).toBeCloseTo(0.664, 2);
    expect(box.min.z).toBeCloseTo(MP5_MUZZLE[2], 2);
    expect(box.max.y).toBeGreaterThan(MP5_SIGHT.y); // the sights stand over the bore
    expect(box.max.y).toBeLessThan(MP5_SIGHT.y + 0.015);
  });
});

describe('the MP5 in the game', () => {
  it('has a stand-in with the same parts while the .glb has not loaded', () => {
    const parts = buildMp5Parts();
    for (const p of ['gun', ...MP5_PARTS] as const) expect(parts[p], p).toBeInstanceOf(THREE.Object3D);
    expect(parts.mag.getObjectByName('round')).toBeDefined();
    let meshes = 0;
    parts.gun.traverse((o) => { if (o instanceof THREE.Mesh) meshes++; });
    expect(meshes).toBeGreaterThan(5);
  });

  it("takes the rear sight's triangles out of the body's mesh, so it can fade aiming", () => {
    // Two triangles: one on the rear drum, one on the receiver's side
    const { z0, z1, y0 } = REAR_SIGHT;
    const zm = (z0 + z1) / 2;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, y0 + 0.004, zm, 0.002, y0 + 0.006, zm, -0.002, y0 + 0.006, zm, 0.015, 0, -0.1, 0.015, 0.01, -0.1, 0.015, 0, -0.12], 3));
    geo.setIndex([0, 1, 2, 3, 4, 5]);
    const gun = new THREE.Group();
    const body = new THREE.Group();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
    mesh.name = 'body_mesh';
    body.add(mesh);
    gun.add(body);
    splitRearSight(gun);
    const sight = gun.getObjectByName('rear_sight') as THREE.Mesh;
    expect(sight).toBeDefined();
    expect([...sight.geometry.index!.array]).toEqual([0, 1, 2]);
    expect([...mesh.geometry.index!.array]).toEqual([3, 4, 5]);
    expect(sight.geometry.attributes.position).toBe(mesh.geometry.attributes.position); // the vertices shared
  });
});
