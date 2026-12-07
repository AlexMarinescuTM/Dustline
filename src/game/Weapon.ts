// First-person weapon viewmodels (rendered in their own scene so they never clip into walls).
import * as THREE from 'three';
import type { WeaponId } from '../../shared/constants';
import { MuzzleFlash } from './muzzleFlash';
import { PartBuilder, type V3 } from './parts';

const SIGHT_H = 0.05; // how far the rifle's rail sits below the sight line
const SPRINT_ROT = new THREE.Euler(-0.25, 0.75, 0.35);

export interface WeaponFrame {
  ads: number; // 0..1
  speed: number; // horizontal speed (m/s)
  onGround: boolean;
  sprinting: boolean;
  reload: number | null; // 0..1 while reloading
  reloadEmpty: boolean; // a reload from empty works the bolt or slide; a tactical one (rounds left) doesn't
  reloadTime: number; // how long this reload takes (seconds)
  empty: boolean; // the magazine is empty (a pistol's slide locks back)
  draw: number; // 0..1 while raising a weapon after a switch, 1 when it is ready
  lookDX: number; // mouse movement this frame (for sway)
  lookDY: number;
}

/** A pose of the gun or of the left hand: position and rotation (Euler XYZ). */
interface Pose {
  p: V3;
  r: V3;
}

/**
 * How a gun is reloaded from empty. Times are fractions of the reload (0..1), matched to the
 * reload sounds (Audio.reload: magazine out at 0.12, in at 0.55, bolt back at 0.8, forward at 0.88).
 * The tactical reload (rounds left) is worked out from it: see tacticalPlan.
 */
interface ReloadPlan {
  keys: (Pose & { t: number })[]; // the left hand's path, in the gun's space
  holdKey: number; // the key at which the hand holds a magazine seated in the gun
  seated: number; // the magazine change is done (after this the bolt or slide is worked)
  oldMag: [number, number] | null; // the hand pulls the old magazine out (else it drops free)
  drop: number; // the old magazine falls away from here
  dropVel: V3; // ... starting at this speed (gun space, m/s)
  newMag: [number, number]; // the hand brings the new magazine, seated at the end
  pull: { key: number; span: [number, number]; max: number } | null; // the hand takes hold of the
  // slide at `key`, pulls it back up to `max` metres over `span`, then lets it fly forward
  magPose: Pose; // the gun's offset while the magazine is changed
  rackPose: Pose; // ... and while the bolt or slide is worked
  slam: number | null; // the bolt or slide slams home here (a jolt), if it is worked at all
}

/** A reload plan with its hand keys ready to interpolate. */
interface Reload {
  plan: ReloadPlan;
  keyPos: THREE.Vector3[];
  keyQuat: THREE.Quaternion[];
}

const TACTICAL_MAG_IN = 0.68; // the new magazine seats here in a tactical reload (Audio.reload)

/**
 * A tactical reload: the same magazine change, but a round is still chambered, so the bolt or
 * slide isn't worked. It is stretched so the magazine seats at TACTICAL_MAG_IN, then the hand goes
 * straight back to the gun.
 */
function tacticalPlan(p: ReloadPlan): ReloadPlan {
  const k = TACTICAL_MAG_IN / p.newMag[1];
  const s = (t: number) => t * k;
  const keys = p.keys.filter((key) => key.t <= p.seated).map((key) => ({ ...key, t: s(key.t) }));
  keys.push({ t: 1, p: p.keys[0].p, r: p.keys[0].r });
  return {
    ...p,
    keys,
    seated: s(p.seated),
    oldMag: p.oldMag && [s(p.oldMag[0]), s(p.oldMag[1])],
    drop: s(p.drop),
    newMag: [s(p.newMag[0]), s(p.newMag[1])],
    pull: null,
    rackPose: p.magPose,
    slam: null,
  };
}

const readyReload = (plan: ReloadPlan): Reload => ({
  plan,
  keyPos: plan.keys.map((k) => new THREE.Vector3(...k.p)),
  keyQuat: plan.keys.map((k) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...k.r))),
});

/** One first-person gun. Its origin sits on the sight line, so ADS = sights centred on screen. */
interface GunModel {
  id: WeaponId;
  group: THREE.Group;
  body: THREE.Object3D; // the gun's frame of reference for the hand, magazine and moving parts
  hip: THREE.Vector3; // where the gun sits in front of the camera from the hip
  ads: THREE.Vector3; // ... and when aiming down sights
  mag: THREE.Object3D;
  dropMag: THREE.Object3D; // the old magazine falling away during a reload
  hand: THREE.Object3D; // the left hand, free to let go of the gun
  arm: Arm; // the left forearm, from the wrist to the elbow
  wrist: THREE.Vector3; // the wrist, in the hand's space
  forearm: THREE.Vector3; // from the wrist to the elbow at rest (off screen); it turns with the hand
  puller: THREE.Object3D; // the pistol's slide (the rifle's charging handle, which stays put)
  slideCycles: boolean; // the puller moves back with every shot (pistol slide)
  eject: THREE.Object3D; // the ejection port; its +Y points the way the casing's bullet end faces
  ejectDir: THREE.Vector3; // which way casings fly (gun space)
  muzzle: THREE.Object3D;
  flash: MuzzleFlash;
  kick: number; // how much the gun flips up when it fires
  plan: ReloadPlan; // the reload from empty
  // Worked out from the plan
  keyPos: THREE.Vector3[];
  keyQuat: THREE.Quaternion[];
  tactical: Reload; // the reload with rounds left
  magRest: THREE.Matrix4;
  magHold: THREE.Matrix4; // the magazine relative to the hand while held
}

interface Materials {
  metal: THREE.Material; // black anodised metal (receivers, rails, pistol slide)
  steel: THREE.Material; // barrel, flash hider, small parts
  polymer: THREE.Material; // tan furniture (handguard, stock, grip)
  dark: THREE.Material; // black polymer and rubber, slots and openings
  glove: THREE.Material;
  sleeve: THREE.Material;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
/** Cylinders along each axis. */
const cylZ = (r: number, len: number, seg = 16) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
const cylX = (r: number, len: number, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const cylY = (r: number, len: number, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg);
/** An eight-sided tube along z (the rifle's handguard). */
const octZ = (r: number, len: number) => new THREE.CylinderGeometry(r, r, len, 8).rotateX(Math.PI / 2).rotateZ(Math.PI / 8);

/** A finger bent at the middle knuckle: two short capsules through three points. */
function finger(b: PartBuilder, m: THREE.Material, pts: V3[], r: number) {
  for (let i = 0; i < pts.length - 1; i++) b.limb(pts[i], pts[i + 1], r, m, 0, 1, 8);
  b.add(new THREE.SphereGeometry(r, 8, 6), m, pts[pts.length - 1]);
}

/** Glove cuff and sleeve from the wrist to the elbow (off screen). */
function forearm(b: PartBuilder, mats: Materials, wrist: V3, elbow: V3) {
  b.limb(wrist, elbow, 0.03, mats.glove, 0, 0.14, 14); // glove cuff
  b.limb(wrist, elbow, 0.042, mats.sleeve, 0.1, 1, 14);
  b.limb(wrist, elbow, 0.045, mats.sleeve, 0.1, 0.17, 14); // rolled sleeve edge
}

/**
 * A forearm that follows a moving hand: glove cuff, rolled sleeve edge and a sleeve stretched to
 * the elbow, laid along +Y from the wrist.
 */
interface Arm {
  group: THREE.Group;
  sleeve: THREE.Mesh;
}
const CUFF = 0.06; // where the sleeve starts, from the wrist
function armMesh(mats: Materials): Arm {
  const group = new THREE.Group();
  const b = new PartBuilder();
  b.limb([0, 0, 0], [0, CUFF + 0.02, 0], 0.03, mats.glove, 0, 1, 14);
  b.add(new THREE.CylinderGeometry(0.045, 0.045, 0.035, 14), mats.sleeve, [0, CUFF + 0.017, 0]);
  b.build(group, false);
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1, 14).translate(0, 0.5, 0), mats.sleeve);
  sleeve.position.y = CUFF;
  group.add(sleeve);
  return { group, sleeve };
}

/**
 * A rotation (Euler XYZ) that turns a hand from its rest pose so its palm faces `palmTo` and its
 * forearm runs towards `wristTo` (both in the gun's space). `palm` and `wrist` are those
 * directions at rest. This keeps the wrist from bending unnaturally.
 */
function aimHand(palm: V3, wrist: V3, palmTo: V3, wristTo: V3): V3 {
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

/** Builds the left hand into its own group with its origin at `origin` (gun space). */
function handGroup(b: PartBuilder, origin: V3) {
  const hand = new THREE.Group();
  b.build(hand, false);
  for (const m of hand.children) (m as THREE.Mesh).geometry.translate(-origin[0], -origin[1], -origin[2]);
  hand.position.set(...origin);
  return hand;
}

/** Fills in the parts of a GunModel that are worked out from its reload plan. */
function finish(m: Omit<GunModel, 'keyPos' | 'keyQuat' | 'tactical' | 'magRest' | 'magHold'>): GunModel {
  const { keyPos, keyQuat } = readyReload(m.plan);
  const magRest = new THREE.Matrix4().compose(m.mag.position, m.mag.quaternion, m.mag.scale);
  const hold = new THREE.Matrix4().compose(keyPos[m.plan.holdKey], keyQuat[m.plan.holdKey], new THREE.Vector3(1, 1, 1));
  const magHold = hold.invert().multiply(magRest);
  return { ...m, keyPos, keyQuat, tactical: readyReload(tacticalPlan(m.plan)), magRest, magHold };
}

const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** M4-style carbine with a tube red-dot sight. */
function buildRifle(mats: Materials): GunModel {
  const { metal, steel, polymer, dark, glove } = mats;
  const g = new THREE.Group();
  // The gun hangs below the sight so it blocks less of the view when aiming
  const body = new THREE.Group();
  body.position.y = -(SIGHT_H - 0.02);
  g.add(body);
  const b = new PartBuilder();

  // Upper receiver with a full-length top rail
  b.add(box(0.052, 0.05, 0.3), metal, [0, -0.045, 0]);
  b.add(box(0.024, 0.008, 0.56), metal, [0, -0.024, -0.13]);
  for (let z = 0.14; z > -0.41; z -= 0.018) b.add(box(0.027, 0.0035, 0.008), metal, [0, -0.0185, z]);
  b.add(box(0.003, 0.022, 0.065), dark, [0.0265, -0.048, -0.01]); // ejection port
  b.add(box(0.012, 0.02, 0.02), metal, [0.028, -0.04, 0.045]); // brass deflector
  b.add(cylZ(0.008, 0.035), metal, [0.024, -0.034, 0.07]); // forward assist
  // Charging handle (moves when the bolt is pulled back)
  const puller = new THREE.Group();
  const cb = new PartBuilder();
  cb.add(box(0.022, 0.01, 0.04), metal, [0, -0.024, 0.165]);
  cb.add(box(0.05, 0.01, 0.014), metal, [0, -0.024, 0.18]);
  cb.build(puller, false);
  body.add(puller);
  // Lower receiver, magazine well, trigger group
  b.add(box(0.05, 0.045, 0.22), metal, [0, -0.09, 0.02]);
  b.add(box(0.058, 0.055, 0.085), metal, [0, -0.115, -0.065]);
  b.add(box(0.006, 0.005, 0.07), metal, [0, -0.13, 0.03]); // trigger guard
  b.add(box(0.005, 0.022, 0.006), steel, [0, -0.118, 0.035], [0.3, 0, 0]); // trigger
  b.add(cylX(0.008, 0.054), metal, [0, -0.085, 0.08]); // selector
  b.add(box(0.003, 0.006, 0.022), steel, [0.029, -0.085, 0.086]);
  b.add(box(0.004, 0.012, 0.012), steel, [0.027, -0.1, -0.02]); // magazine release
  b.add(box(0.005, 0.022, 0.014), steel, [-0.027, -0.082, -0.035]); // bolt catch (slapped after a reload)
  // Pistol grip
  b.add(box(0.034, 0.105, 0.046), polymer, [0, -0.15, 0.095], [-0.35, 0, 0]);
  b.add(box(0.03, 0.03, 0.02), polymer, [0, -0.12, 0.125], [-0.35, 0, 0]);
  // Collapsible stock on a buffer tube
  b.add(cylZ(0.017, 0.2), metal, [0, -0.06, 0.24]);
  b.add(box(0.046, 0.075, 0.17), polymer, [0, -0.078, 0.31]);
  b.add(box(0.04, 0.022, 0.15), polymer, [0, -0.033, 0.3]);
  b.add(box(0.026, 0.03, 0.09), polymer, [0, -0.125, 0.35], [0.15, 0, 0]);
  b.add(box(0.05, 0.11, 0.025), dark, [0, -0.085, 0.4]); // butt pad
  // Free-floating handguard with mounting slots
  b.add(cylZ(0.037, 0.012, 8).rotateZ(Math.PI / 8), metal, [0, -0.058, -0.15]); // barrel nut
  b.add(octZ(0.034, 0.29), polymer, [0, -0.058, -0.3]);
  for (const z of [-0.22, -0.3, -0.38]) {
    for (const side of [-1, 1]) b.add(box(0.004, 0.012, 0.05), dark, [side * 0.0325, -0.058, z]);
    b.add(box(0.012, 0.004, 0.05), dark, [0, -0.0905, z]);
  }
  b.add(box(0.022, 0.01, 0.035), metal, [0, -0.015, -0.39]); // folded front sight
  // Barrel, gas block, flash hider
  b.add(cylZ(0.0105, 0.2), steel, [0, -0.058, -0.545]);
  b.add(box(0.026, 0.026, 0.025), metal, [0, -0.052, -0.47]);
  b.add(cylZ(0.0155, 0.06), steel, [0, -0.058, -0.665]);
  b.add(box(0.033, 0.004, 0.035), dark, [0, -0.058, -0.672]); // flash hider slots
  b.add(box(0.004, 0.033, 0.035), dark, [0, -0.058, -0.672]);

  // Right hand on the grip, finger on the trigger
  b.limb([0.03, -0.112, 0.112], [0.03, -0.178, 0.136], 0.027, glove, 0, 1, 12); // palm
  for (let i = 0; i < 3; i++) {
    const y = -0.128 - i * 0.022, z = 0.066 + i * 0.008;
    finger(b, glove, [[0.03, y, z + 0.018], [0.022, y, z - 0.004], [-0.02, y, z]], 0.0095);
  }
  finger(b, glove, [[0.03, -0.105, 0.085], [0.016, -0.11, 0.052], [0.004, -0.117, 0.036]], 0.009); // index
  finger(b, glove, [[0.026, -0.1, 0.112], [-0.004, -0.094, 0.1], [-0.026, -0.094, 0.086]], 0.0105); // thumb
  forearm(b, mats, [0.034, -0.168, 0.142], [0.16, -0.42, 0.45]);
  b.build(body, false);

  // Left hand under the handguard, fingers over its right side. It lets go to reload.
  const HAND: V3 = [-0.014, -0.098, -0.3];
  const wrist: V3 = [-0.036, -0.105, -0.255], elbow: V3 = [-0.42, -0.42, 0.0];
  const lh = new PartBuilder();
  lh.limb([-0.026, -0.097, -0.27], [-0.002, -0.1, -0.33], 0.026, glove, 0, 1, 12); // palm
  for (let i = 0; i < 4; i++) {
    const z = -0.27 - i * 0.019;
    finger(lh, glove, [[0.0, -0.098, z], [0.035, -0.082, z - 0.003], [0.04, -0.054, z - 0.006]], 0.0092);
  }
  finger(lh, glove, [[-0.034, -0.09, -0.27], [-0.04, -0.066, -0.295], [-0.036, -0.044, -0.32]], 0.0105); // thumb
  const hand = handGroup(lh, HAND);
  const arm = armMesh(mats);
  body.add(hand, arm.group);

  // Magazine: curved, in two sections, with a base plate
  const mag = new THREE.Group();
  mag.position.set(0, -0.13, -0.065);
  const mb = new PartBuilder();
  mb.add(box(0.026, 0.075, 0.068), metal, [0, -0.03, 0], [0.1, 0, 0]);
  mb.add(box(0.026, 0.07, 0.068), metal, [0, -0.093, -0.012], [0.26, 0, 0]);
  mb.add(box(0.0275, 0.004, 0.06), dark, [0, -0.06, -0.005], [0.18, 0, 0]);
  mb.add(box(0.032, 0.014, 0.078), dark, [0, -0.133, -0.026], [0.32, 0, 0]);
  mb.build(mag, false);
  const dropMag = mag.clone();
  dropMag.visible = false;
  body.add(mag, dropMag);

  const eject = new THREE.Object3D();
  eject.position.set(0.03, -0.048, -0.01);
  eject.rotation.x = -Math.PI / 2; // the case's bullet end faces forward
  body.add(eject);

  // Red-dot sight: a tube centred on the sight line (y = 0), on a mount clamped to the rail
  const sz = -0.03;
  const sb = new PartBuilder();
  sb.add(new THREE.CylinderGeometry(0.027, 0.027, 0.07, 28, 1, true).rotateX(Math.PI / 2), tubeMat(metal), [0, 0, sz]);
  sb.add(new THREE.TorusGeometry(0.027, 0.0045, 8, 28), metal, [0, 0, sz - 0.035]);
  sb.add(new THREE.TorusGeometry(0.027, 0.0045, 8, 28), metal, [0, 0, sz + 0.035]);
  sb.add(cylY(0.009, 0.014), metal, [0, 0.033, sz + 0.005]); // elevation turret
  sb.add(cylX(0.009, 0.014), metal, [0.033, 0, sz + 0.005]); // windage turret
  sb.add(box(0.026, 0.02, 0.045), metal, [0, -0.035, sz]); // mount
  sb.add(box(0.036, 0.008, 0.05), metal, [0, -0.0425, sz]);
  sb.build(g, false);
  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(0.025, 28),
    new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.1, depthWrite: false }),
  );
  lens.position.set(0, 0, sz - 0.03);
  lens.renderOrder = 1;
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.0016, 16),
    new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false, depthTest: false }),
  );
  dot.position.set(0, 0, sz - 0.0305);
  dot.renderOrder = 2;
  g.add(lens, dot);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, -0.058, -0.7);
  body.add(muzzle);
  const flash = new MuzzleFlash(0.4);
  muzzle.add(flash.group);

  // Reload: the hand takes the magazine, pulls it out and lets it fall, fetches a new one from
  // the vest, seats it with a push and a second tap, then slaps the bolt catch so the bolt
  // slams forward
  const palm: V3 = [0, 1, 0], fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const MAG_GRIP: V3 = [0, -0.282, -0.095]; // palm under the magazine's base plate, which stays in view
  const gripRot = aimHand(palm, fore, [0, 0.95, 0.31], [-0.4, -0.5, 0.75]);
  const POUCH: V3 = [-0.2, -0.42, 0.06];
  const pouchRot = aimHand(palm, fore, [-0.3, 0.3, -0.9], [-0.3, -0.8, 0.5]);
  const SLAP: V3 = [-0.058, -0.082, -0.035]; // palm on the bolt catch, on the left of the receiver
  const slapRot = aimHand(palm, fore, [1, 0, 0], [-0.6, -0.5, 0.6]);
  const restRot: V3 = [0, 0, 0];
  const plan: ReloadPlan = {
    keys: [
      { t: 0, p: HAND, r: restRot },
      { t: 0.1, p: MAG_GRIP, r: gripRot },
      { t: 0.13, p: MAG_GRIP, r: gripRot },
      { t: 0.2, p: add3(MAG_GRIP, [0, -0.1, -0.012]), r: gripRot },
      { t: 0.31, p: POUCH, r: pouchRot },
      { t: 0.35, p: POUCH, r: pouchRot },
      { t: 0.46, p: add3(MAG_GRIP, [0, -0.1, -0.012]), r: gripRot },
      { t: 0.53, p: add3(MAG_GRIP, [0, 0.006, 0]), r: gripRot },
      { t: 0.56, p: MAG_GRIP, r: gripRot },
      { t: 0.62, p: add3(MAG_GRIP, [0, 0.004, 0]), r: gripRot },
      { t: 0.66, p: MAG_GRIP, r: gripRot },
      { t: 0.77, p: add3(SLAP, [-0.04, -0.01, 0]), r: slapRot },
      { t: 0.83, p: add3(SLAP, [-0.06, -0.005, 0]), r: slapRot },
      { t: 0.87, p: SLAP, r: slapRot },
      { t: 0.91, p: add3(SLAP, [-0.03, 0.01, 0]), r: slapRot },
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 1,
    seated: 0.66, // after the second tap
    oldMag: [0.1, 0.2],
    drop: 0.2,
    dropVel: [-0.15, -0.5, 0],
    newMag: [0.35, 0.56],
    pull: null,
    magPose: { p: [-0.1, 0.12, -0.06], r: [0.6, 0.3, -0.5] }, // muzzle up so the well shows and the stock stays low
    rackPose: { p: [-0.09, 0.12, 0.02], r: [0.18, 0.28, -0.3] },
    slam: 0.875, // the bolt slams forward when the catch is slapped
  };

  return finish({
    id: 'rifle',
    group: g,
    body,
    hip: new THREE.Vector3(0.2, -0.16, -0.44),
    ads: new THREE.Vector3(0, 0, -0.36),
    mag,
    dropMag,
    hand,
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller,
    slideCycles: false,
    eject,
    ejectDir: new THREE.Vector3(1, 0.3, -0.1).normalize(),
    muzzle,
    flash,
    kick: 1,
    plan,
  });
}

/** The inside of the sight tube is seen when aiming through it. */
const tubeMats = new WeakMap<THREE.Material, THREE.Material>();
function tubeMat(m: THREE.Material) {
  let t = tubeMats.get(m);
  if (!t) {
    t = m.clone();
    t.side = THREE.DoubleSide;
    tubeMats.set(m, t);
  }
  return t;
}

/** Striker-fired pistol with iron sights, held in both hands. */
function buildPistol(mats: Materials): GunModel {
  const { metal, steel, dark, glove } = mats;
  const g = new THREE.Group();
  const b = new PartBuilder();
  const rake = -0.25; // the grip leans back

  // Slide (top at y = -0.008) with cocking serrations, ejection port, the barrel's muzzle and the
  // sights. It moves back with every shot, locks back when empty and is racked on a reload.
  const slide = new THREE.Group();
  const sl = new PartBuilder();
  sl.add(box(0.03, 0.03, 0.185), metal, [0, -0.023, -0.0375]);
  sl.add(box(0.026, 0.026, 0.012), metal, [0, -0.024, -0.134]);
  for (let i = 0; i < 7; i++) sl.add(box(0.0315, 0.022, 0.0025), dark, [0, -0.024, 0.024 + i * 0.0055]);
  for (let i = 0; i < 4; i++) sl.add(box(0.0315, 0.018, 0.0025), dark, [0, -0.026, -0.1 + i * 0.0055]);
  sl.add(box(0.002, 0.012, 0.04), dark, [0.0152, -0.016, -0.03]); // ejection port
  sl.add(cylZ(0.0075, 0.006), steel, [0, -0.025, -0.1385]);
  sl.add(new THREE.CircleGeometry(0.0052, 12).rotateY(Math.PI), dark, [0, -0.025, -0.1416]); // bore
  // Iron sights: the tops of the rear notch and the front post sit on the sight line (y = 0)
  sl.add(box(0.009, 0.009, 0.008), metal, [-0.0075, -0.0045, 0.05]);
  sl.add(box(0.009, 0.009, 0.008), metal, [0.0075, -0.0045, 0.05]);
  sl.add(box(0.026, 0.003, 0.012), metal, [0, -0.0085, 0.05]);
  sl.add(box(0.004, 0.009, 0.006), frontPostMat, [0, -0.0045, -0.12]); // bright so it is easy to find
  sl.build(slide, false);
  g.add(slide);
  // The barrel shows in the ejection port when the slide is back
  b.add(box(0.012, 0.012, 0.05), steel, [0, -0.02, -0.03]);
  // Frame: accessory rail, trigger guard, trigger, grip with a textured panel, beavertail
  b.add(box(0.028, 0.022, 0.15), dark, [0, -0.0485, -0.045]);
  b.add(box(0.024, 0.008, 0.045), dark, [0, -0.062, -0.09]);
  b.add(box(0.008, 0.005, 0.055), dark, [0, -0.083, -0.02]);
  b.add(box(0.008, 0.026, 0.006), dark, [0, -0.07, -0.047], [0.15, 0, 0]);
  b.add(box(0.005, 0.018, 0.006), steel, [0, -0.068, -0.006], [0.25, 0, 0]);
  b.add(box(0.03, 0.1, 0.046), dark, [0, -0.1, 0.04], [rake, 0, 0]);
  b.add(box(0.031, 0.06, 0.03), gripMat(dark), [0, -0.105, 0.04], [rake, 0, 0]);
  b.add(box(0.028, 0.012, 0.024), dark, [0, -0.052, 0.064], [rake, 0, 0]);
  b.add(box(0.003, 0.006, 0.025), steel, [-0.0155, -0.042, -0.02]); // slide stop

  // Two-handed grip: right hand on the grip, left hand wrapped over its fingers
  b.limb([0.022, -0.074, 0.056], [0.022, -0.136, 0.072], 0.023, glove, 0, 1, 12);
  for (let i = 0; i < 3; i++) {
    const y = -0.086 - i * 0.02, z = 0.02 + i * 0.005;
    finger(b, glove, [[0.024, y, z + 0.02], [0.018, y, z], [-0.016, y, z - 0.002]], 0.0085);
  }
  finger(b, glove, [[0.02, -0.066, 0.034], [0.012, -0.068, 0.012], [0.003, -0.071, -0.004]], 0.0075); // trigger finger
  finger(b, glove, [[0.018, -0.062, 0.05], [0.0, -0.056, 0.03], [-0.016, -0.054, 0.006]], 0.0085); // thumb
  forearm(b, mats, [0.024, -0.13, 0.078], [0.13, -0.4, 0.42]);
  b.build(g, false);

  // The left hand (it lets go to reload)
  const HAND: V3 = [-0.024, -0.108, 0.054];
  const wrist: V3 = [-0.026, -0.13, 0.07], elbow: V3 = [-0.18, -0.4, 0.42];
  const lh = new PartBuilder();
  lh.limb([-0.024, -0.08, 0.046], [-0.024, -0.136, 0.062], 0.023, glove, 0, 1, 12);
  for (let i = 0; i < 3; i++) {
    const y = -0.086 - i * 0.02, z = 0.02 + i * 0.005;
    finger(lh, glove, [[-0.026, y + 0.004, z + 0.012], [-0.02, y + 0.004, z - 0.012], [0.018, y + 0.004, z - 0.014]], 0.0088);
  }
  finger(lh, glove, [[-0.022, -0.066, 0.04], [-0.02, -0.06, 0.0], [-0.018, -0.057, -0.03]], 0.009); // thumb
  const hand = handGroup(lh, HAND);
  const arm = armMesh(mats);
  g.add(hand, arm.group);

  const mag = new THREE.Group();
  mag.position.set(0, -0.106, 0.042);
  mag.rotation.x = rake;
  const mb = new PartBuilder();
  mb.add(box(0.024, 0.1, 0.034), metal, [0, 0, 0]);
  mb.add(box(0.03, 0.012, 0.044), dark, [0, -0.054, 0.002]);
  mb.build(mag, false);
  const dropMag = mag.clone();
  dropMag.visible = false;
  g.add(mag, dropMag);

  const eject = new THREE.Object3D();
  eject.position.set(0.017, -0.017, -0.03);
  eject.rotation.x = -Math.PI / 2;
  g.add(eject);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, -0.025, -0.145);
  g.add(muzzle);
  const flash = new MuzzleFlash(0.28);
  muzzle.add(flash.group);

  // Reload: the right thumb drops the magazine, the left hand fetches a new one, pushes it up into
  // the grip, then racks the slide over the top and lets it fly forward
  const palm: V3 = [1, 0, 0], fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const INSERT: V3 = [0, -0.19, 0.06]; // palm under the magazine's base
  const insertRot = aimHand(palm, fore, [0, 1, 0], [-0.3, -0.75, 0.6]);
  const down: V3 = [0, -0.087, 0.022]; // a magazine length down the grip
  const POUCH: V3 = [-0.22, -0.42, 0.12];
  const pouchRot = aimHand(palm, fore, [0.3, 0.6, -0.5], [-0.3, -0.8, 0.5]);
  const RACK: V3 = [-0.005, 0.02, 0.035]; // palm over the back of the slide
  const rackRot = aimHand(palm, fore, [0, -1, 0], [-0.85, -0.5, 0.1]); // over the top from the left
  const awayRot = aimHand(palm, fore, [0.5, 0.6, -0.4], [-0.5, -0.7, 0.5]);
  const restRot: V3 = [0, 0, 0];
  const plan: ReloadPlan = {
    keys: [
      { t: 0, p: HAND, r: restRot },
      { t: 0.1, p: [-0.09, -0.17, 0.1], r: awayRot },
      { t: 0.22, p: POUCH, r: pouchRot },
      { t: 0.3, p: POUCH, r: pouchRot },
      { t: 0.44, p: add3(INSERT, down), r: insertRot },
      { t: 0.53, p: add3(INSERT, [0, 0.006, 0]), r: insertRot },
      { t: 0.56, p: INSERT, r: insertRot },
      { t: 0.68, p: RACK, r: rackRot },
      { t: 0.74, p: RACK, r: rackRot },
      { t: 0.8, p: add3(RACK, [0, 0, 0.03]), r: rackRot },
      { t: 0.86, p: add3(RACK, [0, 0, 0.03]), r: rackRot },
      { t: 0.9, p: add3(RACK, [-0.05, 0.02, 0.05]), r: rackRot },
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 6,
    seated: 0.56,
    oldMag: null,
    drop: 0.12,
    dropVel: [0, -0.6, 0.15],
    newMag: [0.3, 0.56],
    pull: { key: 8, span: [0.74, 0.86], max: 0.03 },
    magPose: { p: [-0.08, 0.14, -0.08], r: [0.45, 0.5, -0.5] }, // magazine well turned towards the camera
    rackPose: { p: [-0.07, 0.06, -0.12], r: [0.05, 0.5, 0.45] }, // pushed out, top of the slide towards the camera
    slam: 0.875, // the slide flies forward
  };

  return finish({
    id: 'pistol',
    group: g,
    body: g,
    hip: new THREE.Vector3(0.12, -0.1, -0.3),
    ads: new THREE.Vector3(0, 0, -0.3),
    mag,
    dropMag,
    hand,
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller: slide,
    slideCycles: true,
    eject,
    ejectDir: new THREE.Vector3(0.6, 1, 0.1).normalize(),
    muzzle,
    flash,
    kick: 2,
    plan,
  });
}

const frontPostMat = new THREE.MeshBasicMaterial({ color: 0xff8a1a, toneMapped: false });
/** The pistol grip's textured panels: the frame's polymer, a little lighter and rougher. */
function gripMat(m: THREE.Material) {
  const t = (m as THREE.MeshStandardMaterial).clone();
  t.color.multiplyScalar(1.35);
  t.roughness = 1;
  return t;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const smoothstep = (a: number, b: number, x: number) => smooth((x - a) / (b - a));
const bump = (x: number, at: number, width: number) => Math.max(0, 1 - Math.abs(x - at) / width);

export interface Ejection {
  pos: THREE.Vector3; // world space
  quat: THREE.Quaternion; // the casing's orientation (its +Y: the bullet end)
  dir: THREE.Vector3; // which way it flies (unit)
}

export class Weapon {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private root = new THREE.Group();
  private guns: Record<WeaponId, GunModel>;
  private gun: GunModel;
  private kick = 0;
  private kickSide = 0;
  private flashLight = new THREE.PointLight(0xffb878, 0, 1.2, 2); // the flash lighting the gun and hands
  private flashLightT = 0;
  private bob = 0;
  private sway = new THREE.Vector2();
  private sprintT = 0;
  private landDip = 0;
  private wasGround = true;
  private lastReload: number | null = null;
  private droppedMag: WeaponId | null = null;
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private m = new THREE.Matrix4();
  private m2 = new THREE.Matrix4();
  private one = new THREE.Vector3(1, 1, 1);

  constructor(fov: number, aspect: number) {
    this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.01, 10);
    this.scene.add(this.camera);
    this.camera.add(this.root);

    this.scene.add(new THREE.HemisphereLight(0xe8eeff, 0x6b5a40, 0.9));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.2);
    key.position.set(1, 2, 1.5);
    this.scene.add(key);

    const materials: Materials = {
      metal: new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.5, metalness: 0.35 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x4a4c50, roughness: 0.35, metalness: 0.6 }),
      polymer: new THREE.MeshStandardMaterial({ color: 0x8c7d58, roughness: 0.75 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.8 }),
      glove: new THREE.MeshStandardMaterial({ color: 0x3e352a, roughness: 0.9 }),
      sleeve: new THREE.MeshStandardMaterial({ color: 0x555b3b, roughness: 0.95 }),
    };
    this.guns = { rifle: buildRifle(materials), pistol: buildPistol(materials) };
    for (const g of Object.values(this.guns)) {
      g.group.visible = false;
      this.root.add(g.group);
      this.pose(g, null, false);
    }
    this.gun = this.guns.rifle;
    this.gun.group.visible = true;
    this.gun.muzzle.add(this.flashLight);
    this.root.position.copy(this.gun.hip);
  }

  /** Sky lighting for the guns (the level's environment map), so metal reflects the sky. */
  setEnvironment(env: THREE.Texture) {
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.6;
  }

  set visible(v: boolean) {
    this.root.visible = v;
  }

  /** Show another gun. The caller animates the switch through WeaponFrame.draw. */
  setGun(id: WeaponId) {
    const next = this.guns[id];
    if (next === this.gun) return;
    this.gun.group.visible = false;
    this.gun.flash.hide();
    this.pose(this.gun, null, false); // in case it was put away mid-reload
    this.gun = next;
    this.gun.group.visible = true;
    this.gun.muzzle.add(this.flashLight);
    this.kick = 0;
    this.flashLightT = 0;
    this.lastReload = null;
  }

  fire() {
    this.kick = 1;
    this.kickSide = (Math.random() - 0.5) * 2;
    this.gun.flash.fire();
    this.flashLightT = 0.05;
  }

  /**
   * A point in the viewmodel camera's space, in world space where it appears on screen. The gun
   * is drawn with its own FOV, so its parts are scaled towards the screen centre first.
   */
  private viewToWorld(p: THREE.Vector3, cam: THREE.PerspectiveCamera) {
    const rad = THREE.MathUtils.degToRad;
    const k = Math.tan(rad(cam.fov) / 2) / Math.tan(rad(this.camera.fov) / 2);
    p.x *= k;
    p.y *= k;
    return p.applyMatrix4(cam.matrixWorld);
  }

  /** The muzzle in world space, where it shows on screen (`cam`: the world camera). */
  getMuzzleWorld(cam: THREE.PerspectiveCamera, out = new THREE.Vector3()) {
    this.scene.updateMatrixWorld();
    return this.viewToWorld(this.gun.muzzle.getWorldPosition(out), cam);
  }

  /** Where a spent casing leaves the gun, how it is turned and which way it flies (world space). */
  getEjection(cam: THREE.PerspectiveCamera): Ejection {
    this.scene.updateMatrixWorld();
    const gun = this.gun;
    const camQuat = cam.getWorldQuaternion(new THREE.Quaternion());
    const pos = this.viewToWorld(gun.eject.getWorldPosition(new THREE.Vector3()), cam);
    const quat = camQuat.clone().multiply(gun.eject.getWorldQuaternion(this.q));
    const dir = gun.ejectDir.clone();
    dir.x += (Math.random() - 0.5) * 0.3;
    dir.y += (Math.random() - 0.5) * 0.3;
    dir.z += (Math.random() - 0.5) * 0.3;
    dir.normalize().applyQuaternion(gun.group.getWorldQuaternion(this.q)).applyQuaternion(camQuat);
    return { pos, quat, dir };
  }

  /** The gun whose old magazine just fell out of it (once per reload), else null. */
  takeMagDrop(): WeaponId | null {
    const id = this.droppedMag;
    this.droppedMag = null;
    return id;
  }

  /** The left hand's pose at reload progress `r`, in the gun's space. */
  private handAt(rl: Reload, r: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
    const keys = rl.plan.keys;
    let i = 0;
    while (i < keys.length - 2 && r >= keys[i + 1].t) i++;
    const u = smooth((r - keys[i].t) / (keys[i + 1].t - keys[i].t));
    pos.lerpVectors(rl.keyPos[i], rl.keyPos[i + 1], u);
    quat.slerpQuaternions(rl.keyQuat[i], rl.keyQuat[i + 1], u);
  }

  /** Puts a magazine where the hand holds it (`hand`: the hand's matrix). */
  private magInHand(gun: GunModel, mag: THREE.Object3D, hand: THREE.Matrix4) {
    this.m2.multiplyMatrices(hand, gun.magHold).decompose(mag.position, mag.quaternion, mag.scale);
  }

  /**
   * Poses the left hand, both magazines and the charging handle or slide for reload progress
   * `r` (null: not reloading) of reload `rl`, which takes `reloadTime` seconds. `empty`: the gun
   * is empty. Returns how far the reload moves and turns the whole gun.
   */
  private pose(gun: GunModel, r: number | null, empty: boolean, rl: Reload = gun, reloadTime = 1) {
    const plan = rl.plan;
    const { hand, mag, dropMag } = gun;
    // The left hand, and the forearm from its wrist to the elbow, turning with the hand
    if (r === null) {
      hand.position.copy(gun.keyPos[0]);
      hand.quaternion.copy(gun.keyQuat[0]);
    } else this.handAt(rl, r, hand.position, hand.quaternion);
    const start = this.v.copy(gun.wrist).applyQuaternion(hand.quaternion).add(hand.position);
    const fore = this.v2.copy(gun.forearm).applyQuaternion(hand.quaternion);
    const len = fore.length();
    gun.arm.group.position.copy(start);
    gun.arm.group.quaternion.setFromUnitVectors(Y_AXIS, fore.divideScalar(len));
    gun.arm.sleeve.scale.set(1, Math.max(0.01, len - CUFF), 1);

    // The magazine in the gun or in the hand, and the old one falling away
    gun.magRest.decompose(mag.position, mag.quaternion, mag.scale);
    mag.visible = true;
    dropMag.visible = false;
    if (r !== null) {
      this.m.compose(hand.position, hand.quaternion, this.one);
      const holding = (plan.oldMag && r >= plan.oldMag[0] && r < plan.drop) || (r >= plan.newMag[0] && r < plan.newMag[1]);
      if (holding) this.magInHand(gun, mag, this.m);
      else if (r >= plan.drop && r < plan.newMag[0]) mag.visible = false;
      if (r >= plan.drop) {
        const s = (r - plan.drop) * reloadTime; // seconds since it was let go
        if (s < 0.6) {
          if (plan.oldMag) {
            this.handAt(rl, plan.drop, this.v, this.q);
            this.magInHand(gun, dropMag, this.m.compose(this.v, this.q, this.one));
          } else gun.magRest.decompose(dropMag.position, dropMag.quaternion, dropMag.scale);
          const [vx, vy, vz] = plan.dropVel;
          dropMag.position.x += vx * s;
          dropMag.position.y += vy * s - 3.5 * s * s; // falls (in view space: a short moment)
          dropMag.position.z += vz * s;
          dropMag.rotateX(-1.5 * s);
          dropMag.visible = true;
        }
      }
    }

    // Charging handle or slide: back with each shot (pistol), locked back on an empty pistol,
    // pulled by the hand on a reload, then let go so it snaps forward
    let back = gun.slideCycles ? 0.024 * Math.min(1, this.kick * 1.3) : 0;
    const pull = plan.pull;
    if (gun.slideCycles && empty && (r === null || !pull || r < pull.span[1])) back = Math.max(back, 0.022);
    if (pull && r !== null && r >= pull.span[0]) {
      if (r < pull.span[1]) back = Math.max(back, Math.min(pull.max, Math.max(0, hand.position.z - rl.keyPos[pull.key].z)));
      else back = Math.max(back, pull.max * (1 - smooth((r - pull.span[1]) / 0.02)));
    }
    gun.puller.position.z = back;

    // The whole gun: turned to show the magazine well, then the charging handle or slide (from
    // empty only), with a jolt as the magazine seats and as the bolt or slide slams home
    const pos = new THREE.Vector3();
    const rot = new THREE.Vector3();
    if (r !== null) {
      const w = smoothstep(0, 0.12, r) * (1 - smoothstep(0.88, 1, r));
      const c = smoothstep(0.56, 0.68, r);
      const { magPose: a, rackPose: b } = plan;
      pos.set(...a.p).lerp(this.v.set(...b.p), c).multiplyScalar(w);
      rot.set(...a.r).lerp(this.v.set(...b.r), c).multiplyScalar(w);
      const jolt = bump(r, plan.newMag[1] - 0.03, 0.03) + (plan.slam === null ? 0 : bump(r, plan.slam, 0.025));
      pos.y -= 0.006 * jolt;
      rot.x -= 0.04 * jolt;
    }
    return { pos, rot };
  }

  update(dt: number, f: WeaponFrame) {
    const gun = this.gun;
    // Kick recovery
    this.kick *= Math.exp(-dt * 20);
    gun.flash.update(dt);
    this.flashLightT = Math.max(0, this.flashLightT - dt);
    this.flashLight.intensity = 0.25 * (this.flashLightT / 0.05) ** 2;

    this.sprintT += ((f.sprinting ? 1 : 0) - this.sprintT) * (1 - Math.exp(-dt * 10));
    if (f.onGround && !this.wasGround) this.landDip = 1;
    this.wasGround = f.onGround;
    this.landDip *= Math.exp(-dt * 8);

    // Bob
    const moving = f.onGround ? Math.min(1, f.speed / 5.5) : 0;
    this.bob += dt * (6 + f.speed * 1.2) * (moving > 0.05 ? 1 : 0);
    const bobAmt = moving * (1 - f.ads * 0.85) * (1 + this.sprintT * 0.8);
    const bx = Math.sin(this.bob) * 0.012 * bobAmt;
    const by = -Math.abs(Math.cos(this.bob)) * 0.012 * bobAmt;

    // Sway lags behind mouse look
    const swayScale = 1 - f.ads * 0.8;
    this.sway.x += (-f.lookDX * 0.0004 * swayScale - this.sway.x) * Math.min(1, dt * 8);
    this.sway.y += (f.lookDY * 0.0004 * swayScale - this.sway.y) * Math.min(1, dt * 8);
    this.sway.clampScalar(-0.04, 0.04);

    // Reload
    const r = f.reload === null ? null : Math.min(1, Math.max(0, f.reload));
    const rl = f.reloadEmpty ? gun : gun.tactical;
    const drop = rl.plan.drop;
    if (r !== null && this.lastReload !== null && this.lastReload < drop && r >= drop) this.droppedMag = gun.id;
    this.lastReload = r;
    const reload = this.pose(gun, r, f.empty, rl, f.reloadTime);

    // After a switch the gun comes up from below the screen, fast at first then settling
    const lower = Math.pow(1 - Math.min(1, Math.max(0, f.draw)), 3);

    const pos = new THREE.Vector3().lerpVectors(gun.hip, gun.ads, f.ads).add(reload.pos);
    pos.x += bx + this.sway.x + this.sprintT * -0.05;
    pos.y += by + this.sway.y - this.landDip * 0.03 - this.sprintT * 0.04 - lower * 0.25;
    pos.z += this.kick * (0.045 - f.ads * 0.02);
    this.root.position.copy(pos);

    this.root.rotation.set(
      this.kick * gun.kick * 0.07 * (1 - f.ads * 0.6) + reload.rot.x + SPRINT_ROT.x * this.sprintT - lower * 0.6,
      this.kick * this.kickSide * 0.015 + reload.rot.y + SPRINT_ROT.y * this.sprintT + this.sway.x * 1.5,
      reload.rot.z + SPRINT_ROT.z * this.sprintT,
    );
  }

  setFov(fov: number, aspect: number) {
    this.camera.fov = fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
