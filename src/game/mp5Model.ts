// The H&K MP5A3: made in Blender (dustline_blender/weapons/scripts/mp5_model.py), its worn steel,
// polymer and walnut baked into one material (mp5_bake.py) and saved as a .glb, its moving parts
// apart. Unlike the BR-7 (built in code, then dressed in its Blender look) the MP5 is the Blender
// model itself: Weapon.ts adds the hands, Soldier.ts gives it to the soldiers as one shape.
//
// Its space is the .glb's (the gun's "body" space): the bore is the z axis, the receiver's back is at
// z = 0, the muzzle points -z, x is to the right; metres. gunShapes.ts has its outlines for the hands.
import * as THREE from 'three';
import { loadWeaponAsset } from './weaponAssets';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import glbUrl from './models/mp5_submachine_gun.glb?url';
import glbUrlGpu from './models/gpu/mp5_submachine_gun.glb?url';
import { MP5_SIGHT } from './gunShapes';
import type { V3 } from './parts';

/** The parts as the .glb names them (its empties, each with its `<part>_mesh`), all under `gun`, at rest where they are. */
export const MP5_PARTS = ['body', 'bolt', 'mag', 'puller', 'selector', 'stock', 'trigger'] as const;
export type Mp5Part = (typeof MP5_PARTS)[number];
export type Mp5Parts = Record<Mp5Part | 'gun', THREE.Object3D>;

/** The bore under the sight line: a gun built round its sights (Weapon.ts) sets its body this low. */
export const MP5_BODY_Y = -MP5_SIGHT.y;
export const MP5_MUZZLE: V3 = [0, 0, -0.452]; // the muzzle's face
export const MP5_EJECT: V3 = [0.016, 0.006, -0.203]; // where a spent case leaves the port, on the right of the receiver
/** The bolt as the port shows it: its front at home, and how far it can go back (as far as the cocking handle takes it). */
export const MP5_BOLT = { front: -0.232, travel: 0.105 };

let template: THREE.Object3D | null = null;
let soldiers: THREE.BufferGeometry | null = null;
let material: THREE.Material | null = null;
let loading: Promise<boolean> | null = null;
const LOAD_WAIT = 15_000; // ms: how long a match waits for it

/**
 * Loads the MP5 (once; later calls share it). Wait for it before a match starts: the first-person
 * view is built then. It never fails, nor keeps a match waiting more than LOAD_WAIT: if the file
 * can't be had in time, the MP5 is a plain stand-in (buildMp5Parts) and the soldiers carry the BR-7
 * instead, until a later match finds it loaded. Resolves true once it has loaded.
 */
export function loadMp5Look(): Promise<boolean> {
  loading ??= Promise.race([load(), new Promise<boolean>((done) => setTimeout(() => done(template !== null), LOAD_WAIT))]);
  return loading;
}

function load(): Promise<boolean> {
  return loadWeaponAsset(glbUrl, glbUrlGpu)
    .then((gltf) => {
      const gun = gltf.scene.getObjectByName('gun');
      if (!gun) throw new Error('mp5: no `gun` in the .glb');
      for (const p of MP5_PARTS) if (!gun.getObjectByName(p)) throw new Error(`mp5: no part ${p}`);
      splitRearSight(gun);
      gun.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material as THREE.MeshStandardMaterial;
        material = m;
        // Sharp up close (the gun fills the view): sampled at a steep angle too; shared by the
        // first-person gun and every soldier's, so Soldier.dispose leaves them alone
        for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
          if (!t) continue;
          t.anisotropy = 8;
          t.userData.shared = true;
        }
      });
      soldiers = wholeMp5(gun);
      template = gun;
      return true;
    })
    .catch((e: unknown) => {
      console.warn('The MP5 did not load; it is a plain stand-in this match.', e);
      return false;
    });
}

/** The whole gun, its parts at rest, as one shape in its space: the soldiers' MP5s, one draw each. Null if the meshes can't be merged. */
export function wholeMp5(gun: THREE.Object3D): THREE.BufferGeometry | null {
  gun.updateMatrixWorld(true);
  const toGun = gun.matrixWorld.clone().invert();
  const list: THREE.BufferGeometry[] = [];
  gun.traverse((o) => {
    if (o instanceof THREE.Mesh) list.push((o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld.clone().premultiply(toGun)));
  });
  const geo = list.length ? mergeGeometries(list) : null;
  for (const g of list) g.dispose();
  return geo;
}

/**
 * The rear sight's drum and the ears round it, which the eye looks through aiming, as a mesh of their
 * own (`rear_sight`, in the body): Weapon.ts fades it as the gun comes up to the eye, the way a peep
 * sight blurs away while the eye focuses on the front post. Taken out of the body's mesh by where
 * its triangles are (above the sight's base, at the receiver's back); both keep the same vertices.
 */
export const REAR_SIGHT = { z0: -0.036, z1: -0.01, y0: 0.036, halfW: 0.013 };
export function splitRearSight(gun: THREE.Object3D) {
  const body = gun.getObjectByName('body_mesh') as THREE.Mesh | undefined;
  if (!body || !body.geometry.index) return;
  const geo = body.geometry;
  const pos = geo.attributes.position, index = geo.index!;
  const { z0, z1, y0, halfW } = REAR_SIGHT;
  const keep: number[] = [], sight: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    (z > z0 && z < z1 && y > y0 && Math.abs(x) < halfW ? sight : keep).push(a, b, c);
  }
  if (!sight.length) return;
  const rest = new THREE.BufferGeometry();
  const own = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) {
    rest.setAttribute(name, attr);
    own.setAttribute(name, attr);
  }
  rest.setIndex(keep);
  own.setIndex(sight);
  body.geometry = rest;
  const mesh = new THREE.Mesh(own, body.material);
  mesh.name = 'rear_sight';
  body.parent!.add(mesh);
}

/** Whether the MP5 itself has loaded (else buildMp5Parts gives the stand-in). */
export function mp5Loaded(): boolean {
  return template !== null;
}

/**
 * The MP5's parts, a copy of the loaded gun (its shapes and material shared), or the stand-in if
 * it hasn't loaded: `gun` holds them all in its space; the magazine holds its top `round`.
 */
export function buildMp5Parts(): Mp5Parts {
  const gun = template ? template.clone(true) : standIn();
  gun.position.set(0, 0, 0);
  const parts = { gun } as Mp5Parts;
  for (const p of MP5_PARTS) parts[p] = gun.getObjectByName(p)!;
  return parts;
}

/** The soldiers' MP5 (wholeMp5) and its material, if it has loaded. */
export function soldierMp5(): { shape: THREE.BufferGeometry; material: THREE.Material } | null {
  return soldiers && material ? { shape: soldiers, material } : null;
}

/** A plain dark MP5 of boxes, its parts named as the .glb's: the gun while the real one can't be had. */
function standIn(): THREE.Object3D {
  const steel = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.5, metalness: 0.6 });
  const polymer = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.8 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a04a, roughness: 0.3, metalness: 0.85 });
  const box = (w: number, h: number, d: number, at: V3, mat: THREE.Material, rx = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(...at);
    m.rotation.x = rx;
    return m;
  };
  const part = (name: string, ...meshes: THREE.Object3D[]) => {
    const g = new THREE.Group();
    g.name = name;
    g.add(...meshes);
    return g;
  };
  const round = box(0.009, 0.009, 0.03, [0, -0.026, -0.228], brass);
  round.name = 'round';
  const gun = part(
    'gun',
    part(
      'body',
      box(0.032, 0.05, 0.25, [0, 0.003, -0.125], steel), // the receiver
      box(0.016, 0.016, 0.21, [0, 0, -0.345], steel), // the barrel and the tube over it
      box(0.04, 0.038, 0.13, [0, 0, -0.315], polymer), // the handguard
      box(0.03, 0.026, 0.185, [0, -0.036, -0.095], polymer), // the trigger housing
      box(0.03, 0.08, 0.035, [0, -0.095, -0.04], polymer, -0.35), // the grip
      box(0.012, 0.018, 0.018, [0, 0.04, -0.023], steel), // the rear sight
      box(0.004, 0.012, 0.004, [0, 0.036, -0.393], steel), // the front post
    ),
    part('bolt', box(0.018, 0.016, 0.07, [0, 0.006, -0.19], steel)),
    part('mag', box(0.025, 0.16, 0.035, [0, -0.13, -0.24], steel, 0.35), round),
    part('puller', box(0.025, 0.008, 0.008, [-0.016, 0.034, -0.376], steel)),
    part('selector'),
    part('stock', box(0.04, 0.1, 0.03, [0, -0.04, 0.195], polymer), box(0.03, 0.012, 0.2, [0, 0.01, 0.1], steel)),
    part('trigger', box(0.006, 0.018, 0.006, [0, -0.055, -0.106], steel)),
  );
  return gun;
}
