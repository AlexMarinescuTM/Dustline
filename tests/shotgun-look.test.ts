// The 870 (src/game/shotgunModel.ts) is the Blender model itself (remington_870_field.blend), baked
// into a .glb by remington_870_game_bake.py: these check the file has the parts the game moves, each
// where the game expects it, that it is the gun's real size, and that the stand-in used when the file
// can't be had has the same parts.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import * as THREE from 'three';
import { buildShotgunParts, SG_EJECT, SG_MUZZLE, SG_PARTS } from '../src/game/shotgunModel';
import { SG_FORE, SG_RECEIVER, SG_SIGHT } from '../src/game/gunShapes';

interface GltfNode {
  name: string;
  mesh?: number;
  children?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}
const GLB = 'src/game/models/remington_870_shotgun.glb';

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

describe('the 870 .glb', () => {
  const glb = readGlb();
  const byName = new Map(glb.nodes.map((n, i) => [n.name, i]));
  const boxOf = (mesh: string) => {
    const m = glb.meshes[glb.nodes[byName.get(mesh)!].mesh!];
    const box = new THREE.Box3();
    for (const p of m.primitives) {
      const a = glb.accessors[p.attributes.POSITION];
      box.union(new THREE.Box3(new THREE.Vector3(...a.min), new THREE.Vector3(...a.max)));
    }
    return box;
  };

  it('has every moving part under `gun`, each with its own mesh, none moved', () => {
    const gun = glb.nodes[byName.get('gun')!];
    expect(gun.children!.map((c) => glb.nodes[c].name).sort()).toEqual([...SG_PARTS].sort());
    for (const p of SG_PARTS) {
      const part = glb.nodes[byName.get(p)!];
      expect(part.children!.map((c) => glb.nodes[c].name), p).toContain(`${p}_mesh`);
      for (const n of [part, ...part.children!.map((c) => glb.nodes[c])]) {
        expect(n.translation ?? [0, 0, 0], n.name).toEqual([0, 0, 0]);
        expect(n.rotation ?? [0, 0, 0, 1], n.name).toEqual([0, 0, 0, 1]);
        expect(n.scale ?? [1, 1, 1], n.name).toEqual([1, 1, 1]);
      }
    }
  });

  it('is one worn material with texture coordinates, and no animations (the game moves the parts)', () => {
    expect(glb.materials.map((m) => m.name)).toEqual(['r870_worn']);
    for (const m of glb.meshes) for (const p of m.primitives) expect(p.attributes.TEXCOORD_0, m.name).toBeDefined();
    expect(glb.animations ?? []).toHaveLength(0);
    for (const e of glb.extensionsRequired ?? []) expect(['EXT_texture_webp']).toContain(e);
  });

  it('is the 26-inch Wingmaster: 1176 mm long, the receiver at the origin, its muzzle where the flash comes from', () => {
    const box = new THREE.Box3();
    for (const n of SG_PARTS) box.union(boxOf(`${n}_mesh`));
    expect(box.max.z - box.min.z).toBeCloseTo(1.176, 2);
    expect(box.min.z).toBeCloseTo(SG_MUZZLE[2], 2);
    const body = boxOf('body_mesh');
    expect(body.max.y).toBeCloseTo(SG_SIGHT.y + 0.002, 2); // the front bead stands just over the rib's line
    expect(Math.abs(body.max.x)).toBeLessThan(SG_RECEIVER.halfW + 0.003);
  });

  it('moves the fore-end and the bolt as the pump: the fore-end where the left hand holds it, the bolt behind the ejection port', () => {
    const slide = boxOf('slide_mesh');
    expect(slide.min.z).toBeCloseTo(SG_FORE.z0, 2);
    expect(slide.min.y).toBeCloseTo(SG_FORE.y0, 2);
    const bolt = boxOf('bolt_mesh');
    expect(bolt.min.z).toBeLessThan(SG_EJECT[2]);
    expect(bolt.max.z).toBeGreaterThan(SG_EJECT[2] - SG_FORE.travel);
    // the trigger blade hangs in the guard, under the receiver (its top in the trigger plate)
    const trigger = boxOf('trigger_mesh');
    expect(trigger.max.y).toBeLessThan(SG_RECEIVER.y0 + 0.003);
    expect(trigger.min.y).toBeGreaterThan(SG_RECEIVER.y0 - 0.025);
  });
});

describe('the 870 in the game', () => {
  it('has a stand-in with the same parts while the .glb has not loaded', () => {
    const parts = buildShotgunParts();
    for (const p of ['gun', ...SG_PARTS] as const) expect(parts[p], p).toBeInstanceOf(THREE.Object3D);
    let meshes = 0;
    parts.gun.traverse((o) => { if (o instanceof THREE.Mesh) meshes++; });
    expect(meshes).toBeGreaterThan(3);
  });
});
