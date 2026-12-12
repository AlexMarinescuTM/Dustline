// Building blocks for the first-person views (the guns in Weapon.ts, the grenade in grenadeView.ts):
// their materials, shape shortcuts, gloved hands and the arms (ViewArm).
import * as THREE from 'three';
import { PartBuilder, type V3 } from './parts';
import { projectUVs } from './gunParts';
import { ArmLoft, ArmRig, CUFF_BAND, cuffRadius, FORE, SHOULDER_TOP, SLEEVE_END, sleeveRadius, UPPER } from './armShape';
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
  return hand.geo.skeleton.at(0, -CUFF_IN, 0);
}
/**
 * How far back from the wrist joint (along the hand) its forearm starts: just behind the joint.
 * The arm (ViewArm) puts the wrist joint back this far from there.
 */
const CUFF_IN = 0.012;

/**
 * A first-person arm, shoulder to wrist (armShape.ts): the uniform's sleeve, shaped like a real arm
 * and creased like cloth, with its cuff closed round the glove's. It is laid (`lay`) from where its
 * forearm starts inside the glove (`gloveHand`), towards its elbow, with the hand's turn; the
 * forearm is a real forearm's length, and the upper arm runs from the elbow to a shoulder beside
 * the camera (`shoulder`, which Weapon sets). Its geometry is in its parent's space, remade only
 * when the arm moves.
 */
export class ViewArm {
  readonly group = new THREE.Group();
  /** The wrist joint, kept where the arm was last laid (a probe for the light on the arm). */
  readonly wristMark = new THREE.Object3D();
  /** A point beside the camera where the shoulder is; without one the upper arm runs straight on from the forearm. */
  shoulder: THREE.Object3D | null = null;
  private rig = new ArmRig();
  private sleeve = new ArmLoft(SHOULDER_TOP, SLEEVE_END, 0.009, 32, sleeveRadius, { cap0: true });
  private cuff = new ArmLoft(CUFF_BAND[0], CUFF_BAND[1], 0.004, 32, cuffRadius);
  private palmRest: THREE.Vector3;
  private start = new THREE.Vector3();
  private toElbow = new THREE.Vector3(0, 1, 0);
  private handQuat = new THREE.Quaternion();
  private joints = { shoulder: new THREE.Vector3(), elbow: new THREE.Vector3(), wrist: new THREE.Vector3(), palm: new THREE.Vector3(), side: 1 as 1 | -1 };
  private was = { wrist: new THREE.Vector3(Infinity, 0, 0), elbow: new THREE.Vector3(), shoulder: new THREE.Vector3(), palm: new THREE.Vector3() };
  private v = new THREE.Vector3();

  /** `side`: 1 right, -1 left. `palm`: which way the hand's palm faces at rest, in the hand's space. */
  constructor(mats: Materials, readonly side: 1 | -1, palm: THREE.Vector3) {
    this.palmRest = palm.clone().normalize();
    this.joints.side = side;
    for (const [geo, mat] of [[this.sleeve.geo, mats.sleeve], [this.cuff.geo, mats.sleeve]] as const) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.group.add(this.wristMark);
    this.group.userData.viewArm = this; // so the view finds its arms (to give them shoulders)
  }

  /**
   * Lays the arm: `start` is where the forearm starts (inside the glove's cuff), `toElbow` which way
   * the elbow is from there, and `hand` the hand's turn from its rest (all in the parent's space).
   */
  lay(start: THREE.Vector3, toElbow: THREE.Vector3, hand?: THREE.Quaternion) {
    this.start.copy(start);
    this.toElbow.copy(toElbow).normalize();
    if (hand) this.handQuat.copy(hand);
    else this.handQuat.identity();
    this.relay();
  }

  /** Lays it again as last laid (the shoulder may have moved). */
  relay() {
    const j = this.joints, f = this.toElbow;
    j.wrist.copy(this.start).addScaledVector(f, -CUFF_IN); // the wrist joint, just past where the forearm starts (f runs up the arm)
    j.elbow.copy(j.wrist).addScaledVector(f, FORE);
    const up = this.v.copy(f);
    if (this.shoulder && this.group.parent) {
      this.shoulder.getWorldPosition(this.v);
      this.group.parent.updateWorldMatrix(true, false);
      this.group.parent.worldToLocal(this.v).sub(j.elbow);
      if (this.v.lengthSq() < 1e-6) up.copy(f);
      up.normalize();
    }
    j.shoulder.copy(j.elbow).addScaledVector(up, UPPER);
    j.palm.copy(this.palmRest).applyQuaternion(this.handQuat);
    this.wristMark.position.copy(j.wrist);
    // remade only when it has moved (the shoulder, off screen, by a centimetre or more)
    const w = this.was;
    if (
      w.wrist.distanceToSquared(j.wrist) < 1e-8 &&
      w.elbow.distanceToSquared(j.elbow) < 1e-8 &&
      w.shoulder.distanceToSquared(j.shoulder) < 1e-4 &&
      w.palm.distanceToSquared(j.palm) < 1e-7
    )
      return;
    w.wrist.copy(j.wrist);
    w.elbow.copy(j.elbow);
    w.shoulder.copy(j.shoulder);
    w.palm.copy(j.palm);
    this.rig.set(j);
    this.sleeve.update(this.rig);
    this.cuff.update(this.rig);
  }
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
