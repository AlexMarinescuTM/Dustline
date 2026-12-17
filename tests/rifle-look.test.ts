import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildRifleParts, rifleMaterials } from '../src/game/rifleModel';
import { dressRifle, LOOK_PARTS, type RifleLook } from '../src/game/rifleLook';

// The BR-7's worn look (rifleLook.ts) is the rifle's own shapes, baked in Blender and saved as a .glb:
// it has to match the rifle the code builds, part for part, or the hands and moving parts would be
// off the gun. If the rifle's shapes change in rifleModel.ts, export and bake the look again
// (dustline_blender/weapons/scripts/br7_bake.py).

interface GltfNode {
  name: string;
  mesh?: number;
  children?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

/** The .glb's JSON chunk: its nodes, meshes and accessors (each position accessor has its bounds). */
function readGlb(file: string) {
  const b = fs.readFileSync(file);
  expect(b.toString('latin1', 0, 4)).toBe('glTF');
  const len = b.readUInt32LE(12);
  return JSON.parse(b.toString('utf8', 20, 20 + len)) as {
    nodes: GltfNode[];
    materials: {
      normalTexture: { index: number };
      pbrMetallicRoughness: { baseColorTexture: { index: number }; metallicRoughnessTexture: { index: number } };
    }[];
    meshes: { primitives: { attributes: { POSITION: number; TEXCOORD_0?: number } }[] }[];
    accessors: { min?: number[]; max?: number[] }[];
    extensionsRequired?: string[];
  };
}

const GLB = 'src/game/models/br7_battle_rifle.glb';
const MM = 1e-4; // 0.1 mm

/** The code-built rifle's gun meshes by `<part>_<material>` (the look's names), in their part's space. */
function codeMeshes() {
  const mats = rifleMaterials();
  const parts = buildRifleParts(mats);
  const keyOf = new Map<THREE.Material, string>(Object.entries(mats).map(([k, m]) => [m, k]));
  const meshes = new Map<string, THREE.Mesh>();
  for (const name of LOOK_PARTS) {
    for (const o of parts[name].children) {
      if (!(o instanceof THREE.Mesh)) continue;
      const key = keyOf.get(o.material as THREE.Material);
      if (key) meshes.set(`${name}_${key}`, o);
    }
  }
  return { parts, mats, meshes };
}

describe("the BR-7's worn look", () => {
  it('holds every gun mesh of the code-built rifle, in its part, the same size and place', () => {
    const glb = readGlb(GLB);
    const { meshes } = codeMeshes();
    const parentOf = new Map<number, number>();
    glb.nodes.forEach((n, i) => n.children?.forEach((c) => parentOf.set(c, i)));
    const baked = glb.nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.mesh !== undefined);
    expect(baked.map(({ n }) => n.name).sort()).toEqual([...meshes.keys()].sort());
    for (const { n, i } of baked) {
      const code = meshes.get(n.name)!;
      // Straight under its part's empty, with no move of its own: its shape is in the part's space
      expect(glb.nodes[parentOf.get(i)!].name).toBe(n.name.split('_')[0]);
      expect(n.translation ?? [0, 0, 0]).toEqual([0, 0, 0]);
      expect(n.rotation ?? [0, 0, 0, 1]).toEqual([0, 0, 0, 1]);
      expect(n.scale ?? [1, 1, 1]).toEqual([1, 1, 1]);
      const prim = glb.meshes[n.mesh!].primitives;
      expect(prim).toHaveLength(1);
      expect(prim[0].attributes.TEXCOORD_0).toBeDefined();
      const pos = glb.accessors[prim[0].attributes.POSITION];
      code.geometry.computeBoundingBox();
      const box = code.geometry.boundingBox!;
      pos.min!.forEach((v, k) => expect(Math.abs(v - box.min.getComponent(k)), `${n.name} min`).toBeLessThan(MM));
      pos.max!.forEach((v, k) => expect(Math.abs(v - box.max.getComponent(k)), `${n.name} max`).toBeLessThan(MM));
    }
  });

  it("has the parts where the rifle has them: the body under the sight, the bolt, the charging handle and knob, the magazine", () => {
    const glb = readGlb(GLB);
    const { parts } = codeMeshes();
    for (const name of LOOK_PARTS) {
      const n = glb.nodes.find((x) => x.name === name && x.mesh === undefined);
      expect(n, name).toBeDefined();
      // the gun's own empty is the .glb's root: where the rifle is placed is up to the view
      if (name === 'gun') continue;
      const o = parts[name];
      const t = n!.translation ?? [0, 0, 0], r = n!.rotation ?? [0, 0, 0, 1], s = n!.scale ?? [1, 1, 1];
      t.forEach((v, k) => expect(Math.abs(v - o.position.getComponent(k)), `${name} position`).toBeLessThan(MM));
      expect(Math.abs(new THREE.Quaternion(...r).angleTo(o.quaternion)), `${name} turn`).toBeLessThan(1e-3);
      s.forEach((v, k) => expect(Math.abs(v - o.scale.getComponent(k)), `${name} scale`).toBeLessThan(MM));
    }
  });

  it('is small enough to load with the game, its pictures as WebP', () => {
    expect(fs.statSync(GLB).size).toBeLessThan(4 * 1024 * 1024);
    expect(readGlb(GLB).extensionsRequired).toContain('EXT_texture_webp');
  });

  it("dresses only the rifle's gun meshes: the rounds and anything else on a part keep theirs", () => {
    const { mats } = codeMeshes();
    const brass = new THREE.MeshStandardMaterial(), copper = new THREE.MeshStandardMaterial();
    const withRounds = buildRifleParts(mats, { brass, copper });
    const glove = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    withRounds.body.add(glove); // as the first-person view bakes the right hand into the body
    const worn = new THREE.MeshStandardMaterial();
    const shapes = new Map<string, THREE.BufferGeometry>();
    for (const name of LOOK_PARTS) for (const k of Object.keys(mats)) shapes.set(`${name}_${k}`, new THREE.BufferGeometry());
    const look: RifleLook = { shapes, material: worn };
    const swapped = dressRifle(withRounds, mats, look);
    expect(swapped).toBe(codeMeshes().meshes.size);
    expect(glove.material).not.toBe(worn);
    const rounds = withRounds.rounds!.children as THREE.Mesh[];
    expect(rounds.length).toBeGreaterThan(0);
    for (const m of rounds) expect([brass, copper]).toContain(m.material);
    for (const name of LOOK_PARTS)
      for (const o of withRounds[name].children)
        if (o instanceof THREE.Mesh && o !== glove) expect(o.material, name).toBe(worn);
  });
});

describe('the other baked weapon finishes', () => {
  it.each([
    ['m9_pistol', ['gun_gripDark', 'gun_pistolFrame', 'slide_pistolSlide', 'barrel_steel', 'hammer_steel', 'stop_steel', 'mag_steel']],
    ['awm_sniper_rifle', ['body_metal', 'body_steel', 'body_polymer', 'bolt_steel', 'mag_steel']],
    ['m67_grenade', ['group_paint', 'group_band', 'group_zinc', 'group_bare', 'spoon_paint', 'pin_wire']],
  ] as const)('%s keeps moving parts separate and shares one set of surface maps', (name, keys) => {
    const glb = readGlb(`src/game/models/${name}.glb`);
    expect(glb.materials).toHaveLength(1);
    const { normalTexture, pbrMetallicRoughness: pbr } = glb.materials[0];
    expect(new Set([normalTexture.index, pbr.baseColorTexture.index, pbr.metallicRoughnessTexture.index]).size).toBe(3);
    for (const key of keys) {
      const part = glb.nodes.find((n) => n.name === key.split('_')[0]);
      const mesh = part?.children?.map((i) => glb.nodes[i]).find((n) => n.name === key);
      expect(mesh?.mesh, key).toBeDefined();
      expect(glb.meshes[mesh!.mesh!].primitives[0].attributes.TEXCOORD_0, key).toBeDefined();
    }
  });
});
