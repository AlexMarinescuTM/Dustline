// The BR-7's worn look, made in Blender: worn steel, walnut furniture, a painted magazine, baked into
// textures (dustline_blender/weapons/scripts/br7_bake.py) and saved with the rifle's own shapes as a
// .glb. The first-person rifle (Weapon.ts) is still built in code (rifleModel.ts), its parts and
// moving parts and hands as before; dressRifle then swaps each part's gun meshes for the baked ones.
// The soldiers' rifles take it too: the whole rifle as one shape (soldierRifle).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import glbUrl from './models/br7_battle_rifle.glb?url';
import type { RifleMaterials, RifleParts } from './rifleModel';

/** The rifle's parts as the .glb names them: its empties, named after RifleParts' fields. */
export const LOOK_PARTS = ['gun', 'body', 'bolt', 'puller', 'knob', 'mag'] as const;
export type LookPart = (typeof LOOK_PARTS)[number];

export interface RifleLook {
  /** Each baked mesh's shape in its part's space, by `<part>_<material>` (the material: rifleMaterials' key). */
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
    if (!part) throw new Error(`rifle look: ${o.name} has no part`);
    const toPart = part.matrixWorld.clone().invert().multiply(o.matrixWorld);
    shapes.set(o.name, (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(toPart));
    material = o.material as THREE.Material;
  });
  if (!material) throw new Error('rifle look: no meshes');
  return { shapes, material };
}

/**
 * Dresses a rifle built in code (buildRifleParts) in the look: each of its parts' gun meshes takes
 * the baked shape and material. Everything else stays: the hands baked into the body, the rounds on
 * the magazine, the sight's glass and reticle. Returns how many meshes were swapped.
 */
export function dressRifle(parts: RifleParts, mats: RifleMaterials, look: RifleLook): number {
  const keyOf = new Map<THREE.Material, string>(Object.entries(mats).map(([k, m]) => [m, k]));
  let swapped = 0;
  for (const name of LOOK_PARTS) {
    for (const o of parts[name].children) {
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

let look: RifleLook | null = null;
let soldiers: THREE.BufferGeometry | null = null;
let loading: Promise<RifleLook | null> | null = null;
const LOAD_WAIT = 15_000; // ms: how long a match waits for it

/**
 * Loads the look (once; later calls share it). Wait for it before a match starts: the first-person
 * view is built then. It never fails, nor keeps a match waiting more than LOAD_WAIT: if the file
 * can't be had in time, the rifle keeps its code-built look (and takes the worn one next match).
 */
export function loadRifleLook(): Promise<RifleLook | null> {
  loading ??= Promise.race([load(), new Promise<RifleLook | null>((done) => setTimeout(() => done(look), LOAD_WAIT))]);
  return loading;
}

function load(): Promise<RifleLook | null> {
  return new GLTFLoader()
    .loadAsync(glbUrl)
    .then((gltf) => {
      soldiers = wholeRifle(gltf.scene);
      const l = readRifleLook(gltf.scene);
      // The textures are sharp up close (the gun fills the view): sample them at a steep angle too
      const m = l.material as THREE.MeshStandardMaterial;
      for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
        if (!t) continue;
        t.anisotropy = 8;
        t.userData.shared = true; // the first-person rifle's and every soldier's: Soldier.dispose leaves them alone
      }
      look = l;
      return look;
    })
    .catch((e: unknown) => {
      console.warn('The BR-7 look did not load; the rifle keeps its plain look.', e);
      return null;
    });
}

/** The soldiers' rifle in the look (wholeRifle) and its material, if it has loaded. */
export function soldierRifle(): { shape: THREE.BufferGeometry; material: THREE.Material } | null {
  return look && soldiers ? { shape: soldiers, material: look.material } : null;
}

/** The look, if it has loaded. */
export function rifleLook(): RifleLook | null {
  return look;
}
