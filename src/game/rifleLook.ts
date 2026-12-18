// The BR-7, AWM, M9 and M67 use their Blender shapes and baked finishes (br7_bake.py).
// Keep the code-built parts and pivots so the same animation, lenses, rounds and hands
// work with or without the finish. The MP5 has its own complete rig in mp5Model.ts.
import * as THREE from 'three';
import { loadWeaponAsset } from './weaponAssets';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import rifle from './models/br7_battle_rifle.glb?url';
import rifleGpu from './models/gpu/br7_battle_rifle.glb?url';
import sniper from './models/awm_sniper_rifle.glb?url';
import sniperGpu from './models/gpu/awm_sniper_rifle.glb?url';
import pistol from './models/m9_pistol.glb?url';
import pistolGpu from './models/gpu/m9_pistol.glb?url';
import grenade from './models/m67_grenade.glb?url';
import grenadeGpu from './models/gpu/m67_grenade.glb?url';
import type { RifleMaterials, RifleParts } from './rifleModel';

/** The rifle's parts as the .glb names them: its empties, named after RifleParts' fields. */
export const LOOK_PARTS = ['gun', 'body', 'bolt', 'puller', 'knob', 'mag'] as const;
export type LookPart = (typeof LOOK_PARTS)[number];

export interface RifleLook {
  /** Each baked mesh's shape in its part's space, by `<part>_<material>` (the material key in the game). */
  shapes: Map<string, THREE.BufferGeometry>;
  material: THREE.Material;
}

/** Reads the look out of the loaded .glb's scene. */
export function readRifleLook(root: THREE.Object3D): RifleLook {
  root.updateMatrixWorld(true);
  const shapes = new Map<string, THREE.BufferGeometry>();
  let material: THREE.Material | null = null;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const part = root.getObjectByName(o.name.split('_')[0]);
    if (!part) throw new Error(`weapon finish: ${o.name} has no part`);
    const toPart = part.matrixWorld.clone().invert().multiply(o.matrixWorld);
    shapes.set(o.name, (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(toPart));
    material = o.material as THREE.Material;
  });
  if (!material) throw new Error('weapon finish: no meshes');
  return { shapes, material };
}

/**
 * Dresses a rifle built in code (buildRifleParts) in the look: each of its parts' gun meshes takes
 * the baked shape and material. Everything else stays: the hands baked into the body, the rounds on
 * the magazine, the sight's glass and reticle. Returns how many meshes were swapped.
 */
export function dressRifle(parts: RifleParts, mats: RifleMaterials, look: RifleLook): number {
  return dressWeapon(Object.fromEntries(LOOK_PARTS.map((name) => [name, parts[name]])), mats, look);
}

/** Match only direct children by material so hands and nested animated parts stay independent. */
export function dressWeapon<M>(
  parts: Record<string, THREE.Object3D>,
  mats: { [K in keyof M]: THREE.Material },
  look: RifleLook | undefined,
): number {
  if (!look) return 0;
  const keyOf = new Map<THREE.Material, string>();
  for (const key in mats) keyOf.set(mats[key], key);
  let swapped = 0;
  for (const [name, part] of Object.entries(parts)) {
    for (const o of part.children) {
      if (!(o instanceof THREE.Mesh)) continue;
      const key = keyOf.get(o.material as THREE.Material);
      const shape = key && look.shapes.get(`${name}_${key}`);
      if (!shape) continue;
      o.geometry.dispose();
      o.geometry = shape;
      o.material = look.material;
      swapped++;
    }
  }
  return swapped;
}

/**
 * The whole rifle in the look, its parts at rest, as one shape in the body's space (rifleGeometry's):
 * the soldiers' rifles, one draw each. Null if the meshes can't be merged.
 */
export function wholeRifle(root: THREE.Object3D): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true);
  const body = root.getObjectByName('body');
  if (!body) return null;
  const toBody = body.matrixWorld.clone().invert();
  const list: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) list.push((o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld.clone().premultiply(toBody)));
  });
  const geo = list.length ? mergeGeometries(list) : null;
  for (const g of list) g.dispose();
  return geo;
}

const files = { rifle: [rifle, rifleGpu], sniper: [sniper, sniperGpu], pistol: [pistol, pistolGpu], grenade: [grenade, grenadeGpu] } as const;
type Weapon = keyof typeof files;
const looks: Partial<Record<Weapon, RifleLook>> = {};
const soldiers: Partial<Record<Weapon, THREE.BufferGeometry>> = {};
let loading: Promise<void> | null = null;

/** Start all four while the menu is open. A slow or missing file only affects its own model. */
export function loadWeaponLooks(): Promise<void> {
  loading ??= Promise.race([
    Promise.all((Object.keys(files) as Weapon[]).map(load)).then(() => {}),
    new Promise<void>((done) => setTimeout(done, 15_000)),
  ]);
  return loading;
}

async function load(id: Weapon) {
  try {
    const { scene } = await loadWeaponAsset(files[id][0], files[id][1]);
    const look = readRifleLook(scene);
    const m = look.material as THREE.MeshStandardMaterial;
    for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
      if (!t) continue;
      t.anisotropy = 8;
      t.userData.shared = true; // Soldier.dispose leaves maps shared with the view alone
    }
    if (id === 'rifle' || id === 'sniper') {
      const shape = wholeRifle(scene);
      if (shape) soldiers[id] = shape;
    }
    looks[id] = look;
  } catch (e) {
    console.warn(`Could not load the ${id} finish. Keeping its plain materials.`, e);
  }
}

export function soldierRifle(id: 'rifle' | 'sniper' = 'rifle') {
  const shape = soldiers[id], look = looks[id];
  return shape && look ? { shape, material: look.material } : null;
}

export function weaponLook(id: Weapon) {
  return looks[id];
}
