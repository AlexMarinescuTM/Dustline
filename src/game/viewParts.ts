// Building blocks for the first-person views (the guns in Weapon.ts, the grenade in grenadeView.ts):
// their materials, shape shortcuts, and gloved hands and forearms.
import * as THREE from 'three';
import { PartBuilder, type V3 } from './parts';
import { projectUVs } from './gunParts';
import type { PosedHand } from './handPoses';

export interface Materials {
  metal: THREE.Material; // black anodised metal (receivers, rails, pistol slide)
  steel: THREE.Material; // barrel, flash hider, small parts
  polymer: THREE.Material; // tan furniture (handguard, stock)
  dark: THREE.Material; // black polymer and rubber, slots and openings
  grip: THREE.Material; // the rifle's stippled tan grip
  gripDark: THREE.Material; // the pistol's stippled grip panels
  pistolSlide: THREE.Material; // its nitrided steel slide
  pistolFrame: THREE.Material; // its black polymer frame
  brass: THREE.Material; // cartridge cases
  copper: THREE.Material; // bullets
  glove: THREE.Material; // the glove's stretch fabric
  gloveGuard: THREE.Material; // its moulded knuckle guard and finger pads
  gloveTrim: THREE.Material; // its suede palm and fingertips
  sleeve: THREE.Material;
}

export const ORIGIN: V3 = [0, 0, 0]; // for parts already shaped in the gun's space
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
/** Cylinders along each axis. */
export const cylZ = (r: number, len: number, seg = 16) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
export const cylX = (r: number, len: number, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
export const cylY = (r: number, len: number, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg);

/**
 * Merges a builder's parts into `parent` (one mesh per material), casting and receiving shadows,
 * with box-projected UVs where the material has surface maps.
 */
export function bake(b: PartBuilder, parent: THREE.Object3D) {
  const before = parent.children.length;
  b.build(parent, true);
  for (const m of parent.children.slice(before)) {
    const mesh = m as THREE.Mesh;
    if ((mesh.material as THREE.MeshStandardMaterial).normalMap) projectUVs(mesh.geometry);
  }
}

/**
 * Adds a posed gloved hand (handPoses.ts) to `b`: the glove, its rubber guard and its suede patches.
 * Returns where its forearm starts (inside the glove's cuff), in the same space.
 */
export function gloveHand(b: PartBuilder, mats: Materials, hand: PosedHand): V3 {
  const parts: [THREE.BufferGeometry | null, THREE.Material][] = [
    [hand.geo.glove, mats.glove],
    [hand.geo.guard, mats.gloveGuard],
    [hand.geo.trim, mats.gloveTrim],
  ];
  for (const [geo, mat] of parts) {
    if (!geo) continue;
    const g = geo.clone(); // the builder merges (and frees) what it's given; the hand is shared
    projectUVs(g); // every part merged together needs UVs
    b.add(g, mat, ORIGIN);
  }
  return hand.geo.skeleton.at(0, CUFF_IN, 0);
}
/**
 * How far back from the wrist joint (along the hand) its forearm, and so the sleeve, starts: just
 * behind the joint, so the sleeve comes down to the wrist. (It was 3 cm back, and where the wrist
 * bends, as on the rifle's handguard, a few centimetres of glove showed between hand and sleeve.)
 */
const CUFF_IN = -0.012;

/**
 * The sleeve from the wrist (where `gloveHand` says the forearm starts) to the elbow (off screen):
 * the same shape as `armMesh`'s, for a forearm that doesn't move.
 */
export function forearm(b: PartBuilder, mats: Materials, wrist: V3, elbow: V3) {
  const a = new THREE.Vector3(...wrist);
  const dir = new THREE.Vector3(...elbow).sub(a);
  const len = dir.length();
  const lay = new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(Y_UP, dir.normalize()), new THREE.Vector3(1, 1, 1));
  const tube = (r: number, h: number) => new THREE.CylinderGeometry(r, r, h, 14).translate(0, h / 2, 0).applyMatrix4(lay);
  b.add(tube(0.042, len), mats.sleeve, ORIGIN);
  b.add(tube(0.045, EDGE), mats.sleeve, ORIGIN); // rolled sleeve edge
}
const Y_UP = new THREE.Vector3(0, 1, 0);

/**
 * A forearm that follows a moving hand: a rolled sleeve edge at the wrist and a sleeve stretched to
 * the elbow, laid along +Y from the wrist.
 */
export interface Arm {
  group: THREE.Group;
  sleeve: THREE.Mesh;
}
/**
 * Where the sleeve starts, from the forearm's start: right there, so the sleeve reaches the wrist
 * and covers the glove's cuff.
 */
export const CUFF = 0;
const EDGE = 0.035; // the rolled sleeve edge's length
export function armMesh(mats: Materials): Arm {
  const group = new THREE.Group();
  const b = new PartBuilder();
  b.add(new THREE.CylinderGeometry(0.045, 0.045, EDGE, 14), mats.sleeve, [0, CUFF + EDGE / 2, 0]);
  bake(b, group);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1, 14).translate(0, 0.5, 0), mats.sleeve);
  projectUVs(sleeve.geometry);
  sleeve.castShadow = sleeve.receiveShadow = true;
  sleeve.position.y = CUFF;
  group.add(sleeve);
  return { group, sleeve };
}

/**
 * A rotation (Euler XYZ) that turns a hand from its rest pose so its palm faces `palmTo` and its
 * forearm runs towards `wristTo` (both in the gun's space). `palm` and `wrist` are those
 * directions at rest. This keeps the wrist from bending unnaturally.
 */
export function aimHand(palm: V3, wrist: V3, palmTo: V3, wristTo: V3): V3 {
  const frame = (n: V3, w: V3) => {
    const e1 = new THREE.Vector3(...n).normalize();
    const w2 = new THREE.Vector3(...w);
    const e2 = w2.addScaledVector(e1, -w2.dot(e1)).normalize();
    return new THREE.Matrix4().makeBasis(e1, e2, new THREE.Vector3().crossVectors(e1, e2));
  };
  const rot = frame(palmTo, wristTo).multiply(frame(palm, wrist).transpose());
  const e = new THREE.Euler().setFromRotationMatrix(rot);
  return [e.x, e.y, e.z];
}

/** Builds a hand into its own group with its origin at `origin` (gun space). */
export function handGroup(b: PartBuilder, origin: V3) {
  const hand = new THREE.Group();
  bake(b, hand);
  for (const m of hand.children) (m as THREE.Mesh).geometry.translate(-origin[0], -origin[1], -origin[2]);
  hand.position.set(...origin);
  return hand;
}
