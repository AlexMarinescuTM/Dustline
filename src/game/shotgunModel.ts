// The Remington 870 Wingmaster: made in Blender (dustline_blender/weapons/scripts/remington_870_model.py),
// its worn blued steel, alloy and walnut baked into one material (remington_870_game_bake.py) and
// saved as a .glb, its moving parts apart: the slide (the fore-end on its twin action bars, which
// the pump runs back), the bolt (it rides back with them) and the trigger. As the MP5 (mp5Model.ts),
// the gun is the Blender model itself: Weapon.ts adds the hands, Soldier.ts gives it to the
// soldiers as one shape.
//
// Its space is the .glb's (the gun's "body" space): the bore is the z axis, the receiver's back is at
// z = 0, the muzzle points -z, x is to the right; metres. gunShapes.ts has its outlines for the hands.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadWeaponAsset } from './weaponAssets';
import glbUrl from './models/remington_870_shotgun.glb?url';
import glbUrlGpu from './models/gpu/remington_870_shotgun.glb?url';
import { SG_SHELL, SG_SIGHT } from './gunShapes';
import { wholeMp5 } from './mp5Model';
import type { V3 } from './parts';

/** The parts as the .glb names them (its empties, each with its `<part>_mesh`), all under `gun`, at rest where they are. */
export const SG_PARTS = ['body', 'slide', 'bolt', 'trigger'] as const;
export type SgPart = (typeof SG_PARTS)[number];
export type SgParts = Record<SgPart | 'gun', THREE.Object3D>;

/** The bore under the sight line: a gun built round its sights (Weapon.ts) sets its body this low. */
export const SG_BODY_Y = -SG_SIGHT.y;
export const SG_MUZZLE: V3 = [0, 0, -0.835]; // the muzzle's face (the choke tube's)
export const SG_EJECT: V3 = [0.02, 0.002, -0.142]; // where a spent hull leaves the ejection port, on the right of the receiver
/** Where a shell pushed up through the loading port sits once it is in the magazine tube's mouth (seated: hidden in the receiver). */
export const SG_SHELL_SEATED: V3 = [0, -0.031, -0.13];

let template: THREE.Object3D | null = null;
let soldiers: THREE.BufferGeometry | null = null;
let material: THREE.Material | null = null;
let loading: Promise<boolean> | null = null;
const LOAD_WAIT = 15_000; // ms: how long a match waits for it

/**
 * Loads the 870 (once; later calls share it). Wait for it before a match starts: the first-person
 * view is built then. It never fails, nor keeps a match waiting more than LOAD_WAIT: if the file
 * can't be had in time, the 870 is a plain stand-in (buildShotgunParts) and the soldiers carry the
 * BR-7 instead, until a later match finds it loaded. Resolves true once it has loaded.
 */
export function loadShotgunLook(): Promise<boolean> {
  loading ??= Promise.race([load(), new Promise<boolean>((done) => setTimeout(() => done(template !== null), LOAD_WAIT))]);
  return loading;
}

function load(): Promise<boolean> {
  return loadWeaponAsset(glbUrl, glbUrlGpu)
    .then((gltf) => {
      const gun = gltf.scene.getObjectByName('gun');
      if (!gun) throw new Error('870: no `gun` in the .glb');
      for (const p of SG_PARTS) if (!gun.getObjectByName(p)) throw new Error(`870: no part ${p}`);
      gun.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material as THREE.MeshStandardMaterial;
        material = m;
        // Sharp up close (the receiver and the rib fill the view aiming): sampled at a steep angle
        // too; shared by the first-person gun and every soldier's, so Soldier.dispose leaves them alone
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
      console.warn('The 870 did not load; it is a plain stand-in this match.', e);
      return false;
    });
}

/** Whether the 870 itself has loaded (else buildShotgunParts gives the stand-in). */
export function shotgunLoaded(): boolean {
  return template !== null;
}

/** The 870's parts, a copy of the loaded gun (its shapes and material shared), or the stand-in if it hasn't loaded. */
export function buildShotgunParts(): SgParts {
  const gun = template ? template.clone(true) : standIn();
  gun.position.set(0, 0, 0);
  const parts = { gun } as SgParts;
  for (const p of SG_PARTS) parts[p] = gun.getObjectByName(p)!;
  return parts;
}

/** The soldiers' 870 (the whole gun as one shape) and its material, if it has loaded. */
export function soldierShotgun(): { shape: THREE.BufferGeometry; material: THREE.Material } | null {
  return soldiers && material ? { shape: soldiers, material } : null;
}

/**
 * A 12 gauge shell (SG_SHELL) lying along z, its brass head at +z and its crimped end at -z, its
 * middle at the origin: the red hull and the brass head, as two shapes (the hull's, the head's).
 */
export function shellGeometries(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const { len, r, rimR, brass } = SG_SHELL;
  const hull = new THREE.LatheGeometry(
    [[0, 0], [r * 0.55, 0], [r * 0.9, 0.0015], [r, 0.004], [r, len - brass + 0.001]].map(([x, y]) => new THREE.Vector2(x, y)),
    16,
  );
  const head = new THREE.LatheGeometry(
    [[r * 1.002, len - brass], [r * 1.002, len - 0.0012], [rimR, len - 0.0012], [rimR, len], [r * 0.25, len], [0, len]].map(([x, y]) => new THREE.Vector2(x, y)),
    16,
  );
  for (const g of [hull, head]) g.rotateX(Math.PI / 2).translate(0, 0, -len / 2);
  return [hull, head];
}

/** The shell's two materials: a red plastic hull, and brass. */
export function shellMaterials(): [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] {
  return [
    new THREE.MeshStandardMaterial({ color: 0x8e1a14, roughness: 0.55 }),
    new THREE.MeshStandardMaterial({ color: 0xc9a04a, roughness: 0.3, metalness: 0.85 }),
  ];
}

/** One shell as one shape, coloured by vertex (red hull, brass head): the spent hulls on the ground (debris.ts). */
export function shellDebrisGeometry(): THREE.BufferGeometry {
  const [hull, head] = shellGeometries();
  const paint = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  const g = mergeGeometries([paint(hull, new THREE.Color(0x8e1a14)), paint(head, new THREE.Color(0xc9a04a))]);
  hull.dispose();
  head.dispose();
  return g;
}

/** A plain dark 870 of boxes, its parts named as the .glb's: the gun while the real one can't be had. */
function standIn(): THREE.Object3D {
  const steel = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.45, metalness: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a2c16, roughness: 0.6 });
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
  return part(
    'gun',
    part(
      'body',
      box(0.036, 0.06, 0.19, [0, -0.0175, -0.095], steel), // the receiver
      box(0.022, 0.022, 0.645, [0, 0, -0.51], steel), // the barrel
      box(0.007, 0.004, 0.63, [0, 0.015, -0.51], steel), // the vent rib
      box(0.022, 0.022, 0.29, [0, -0.031, -0.32], steel), // the magazine tube
      box(0.034, 0.05, 0.3, [0, -0.06, 0.18], wood, 0.12), // the stock
      box(0.011, 0.025, 0.11, [0, -0.06, -0.058], steel), // the trigger guard
    ),
    part('slide', box(0.046, 0.052, 0.177, [0, -0.031, -0.366], wood)),
    part('bolt', box(0.02, 0.018, 0.077, [0, 0, -0.136], steel)),
    part('trigger', box(0.006, 0.019, 0.006, [0, -0.056, -0.021], steel)),
  );
}
