// First-person weapon viewmodels (rendered in their own scene so they never clip into walls).
import * as THREE from 'three';
import type { WeaponId } from '../../shared/constants';
import { MuzzleFlash } from './muzzleFlash';
import { PartBuilder, type V3 } from './parts';
import { along, lathe, picatinny, projectUVs, rbox, side, slottedPanel, withSurface } from './gunParts';
import { penumbraScale } from './softShadows';

const SIGHT_H = 0.05; // how far the rifle's rail sits below the sight line
/** Aim-down-sights progress (0-1) past which the sights count as up: the red dot appears and the HUD crosshair hides. */
export const SIGHTS_UP = 0.6;
const SPRINT_ROT = new THREE.Euler(-0.25, 0.75, 0.35);
/** Fully raised against a wall: moved back, down and right (m), muzzle up and in, a little canted (rad). */
const WALL_POSE: Pose = { p: [0.02, -0.06, 0.12], r: [0.7, 0.1, 0.18] };
/** How far the gun cants (rad) at a full lean, on top of the view's own tilt. */
const LEAN_CANT = 0.06;
const KEY_INTENSITY = 2.2; // the sun's light on the gun and hands, in full sun
const KEY_DISTANCE = 2.5; // how far back towards the sun the key light sits from the gun
const SKY_INTENSITY = 0.9; // sky and sand light on the gun (hemisphere)
const ENV_INTENSITY = 0.6; // sky reflections and image lighting on the gun (environment map)
// In shade the sky light dims too: whatever casts the shadow also hides part of the sky. This keeps
// the gun in shade about as dark as the world's own shaded surfaces.
const SHADE_FILL = 0.55;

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
  wall: number; // 0..1: how far a wall in front pushes the gun back and up (1: fully raised)
  lean: number; // -1 (left) .. 1 (right): the gun cants a little with a lean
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
  keys: (Pose & { t: number; f?: V3 })[]; // the left hand's path, in the gun's space (f: see Reload)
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

/**
 * A reload plan with its hand keys ready to interpolate. keyFore: which way the forearm runs from
 * the wrist at each key (unit vectors, gun space). It turns with the hand, unless the key sets it
 * (f): a hand turned palm down over the gun would otherwise swing the forearm up and across the
 * view, where the elbow stays low beside the body.
 */
interface Reload {
  plan: ReloadPlan;
  keyPos: THREE.Vector3[];
  keyQuat: THREE.Quaternion[];
  keyFore: THREE.Vector3[];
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

/** Readies a plan's keys (`forearm`: from the wrist to the elbow with the hand at rest). */
function readyReload(plan: ReloadPlan, forearm: THREE.Vector3): Reload {
  const keyQuat = plan.keys.map((k) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...k.r)));
  return {
    plan,
    keyPos: plan.keys.map((k) => new THREE.Vector3(...k.p)),
    keyQuat,
    keyFore: plan.keys.map((k, i) => (k.f ? new THREE.Vector3(...k.f) : forearm.clone().applyQuaternion(keyQuat[i])).normalize()),
  };
}

/**
 * A bolt carrier seen through an ejection port that spans `front`..`rear` (z, gun space). `part`
 * is BOLT_LEN long along +z from its origin; as the bolt goes back it is moved and shortened so
 * only the part still inside the port shows. (BOLT_LEN is about the length that shows, so the
 * steel's surface map, laid out in metres, is never squeezed or stretched much.)
 */
const BOLT_LEN = 0.04;
interface BoltView {
  part: THREE.Object3D;
  front: number; // the carrier's front edge when it is home
  rear: number; // the port's rear edge
}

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
  puller: THREE.Object3D; // what the hand pulls to chamber a round: the pistol's slide, the rifle's charging handle
  bolt: BoltView | null; // the rifle's bolt carrier, seen through the ejection port (the pistol's moves with its slide)
  cycle: number; // how far the slide or bolt goes back with each shot
  lockBack: number; // ... and how far it stays back while the magazine is empty
  eject: THREE.Object3D; // the ejection port; its +Y points the way the casing's bullet end faces
  ejectDir: THREE.Vector3; // which way casings fly (gun space)
  muzzle: THREE.Object3D;
  flash: MuzzleFlash;
  reticle: THREE.Object3D | null; // the red dot (rifle only); shown only while aiming down sights
  kick: number; // how much the gun flips up when it fires
  plan: ReloadPlan; // the reload from empty
  // Worked out from the plan
  keyPos: THREE.Vector3[];
  keyQuat: THREE.Quaternion[];
  keyFore: THREE.Vector3[];
  tactical: Reload; // the reload with rounds left
  magRest: THREE.Matrix4;
  magHold: THREE.Matrix4; // the magazine relative to the hand while held
}

interface Materials {
  metal: THREE.Material; // black anodised metal (receivers, rails, pistol slide)
  steel: THREE.Material; // barrel, flash hider, small parts
  polymer: THREE.Material; // tan furniture (handguard, stock)
  dark: THREE.Material; // black polymer and rubber, slots and openings
  grip: THREE.Material; // the rifle's stippled tan grip
  gripDark: THREE.Material; // the pistol's stippled grip panels
  glove: THREE.Material;
  sleeve: THREE.Material;
}

const ORIGIN: V3 = [0, 0, 0]; // for parts already shaped in the gun's space
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
/** Cylinders along each axis. */
const cylZ = (r: number, len: number, seg = 16) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);
const cylX = (r: number, len: number, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const cylY = (r: number, len: number, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg);

/**
 * Merges a builder's parts into `parent` (one mesh per material), casting and receiving shadows,
 * with box-projected UVs where the material has surface maps.
 */
function bake(b: PartBuilder, parent: THREE.Object3D) {
  const before = parent.children.length;
  b.build(parent, true);
  for (const m of parent.children.slice(before)) {
    const mesh = m as THREE.Mesh;
    if ((mesh.material as THREE.MeshStandardMaterial).normalMap) projectUVs(mesh.geometry);
  }
}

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
  bake(b, hand);
  for (const m of hand.children) (m as THREE.Mesh).geometry.translate(-origin[0], -origin[1], -origin[2]);
  hand.position.set(...origin);
  return hand;
}

/** Fills in the parts of a GunModel that are worked out from its reload plan. */
function finish(m: Omit<GunModel, 'keyPos' | 'keyQuat' | 'keyFore' | 'tactical' | 'magRest' | 'magHold'>): GunModel {
  const { keyPos, keyQuat, keyFore } = readyReload(m.plan, m.forearm);
  const magRest = new THREE.Matrix4().compose(m.mag.position, m.mag.quaternion, m.mag.scale);
  const hold = new THREE.Matrix4().compose(keyPos[m.plan.holdKey], keyQuat[m.plan.holdKey], new THREE.Vector3(1, 1, 1));
  const magHold = hold.invert().multiply(magRest);
  return { ...m, keyPos, keyQuat, keyFore, tactical: readyReload(tacticalPlan(m.plan), m.forearm), magRest, magHold };
}

const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** A direction given in view space, in the space of a gun held turned as in `pose`. */
function fromView(pose: Pose, d: V3): V3 {
  const v = new THREE.Vector3(...d).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...pose.r)).invert());
  return [v.x, v.y, v.z];
}

/** M4-style carbine with a tube red-dot sight. */
function buildRifle(mats: Materials): GunModel {
  const { metal, steel, polymer, dark, glove } = mats;
  const g = new THREE.Group();
  // The gun hangs below the sight so it blocks less of the view when aiming
  const body = new THREE.Group();
  body.position.y = -(SIGHT_H - 0.02);
  g.add(body);
  const b = new PartBuilder();

  // Upper receiver: flat-top with a full-length Picatinny rail. On the right: the ejection port
  // with the bolt carrier showing, the brass deflector and the forward assist.
  b.add(side([[0.15, -0.07], [0.15, -0.021, 0.004], [-0.15, -0.021], [-0.15, -0.07]], 0.052, { bevel: 0.0025 }), metal, ORIGIN);
  picatinny(b, metal, -0.0168, -0.41, 0.15, 0.022, 0.01, 0.0048, 0.011);
  b.add(rbox(0.001, 0.022, 0.064, 0.0004), dark, [0.0263, -0.048, -0.01]); // ejection port
  // The bolt carrier in the port: locked back when the magazine runs dry, picked up by the
  // charging handle on a reload, back and forth with every shot
  const boltPart = new THREE.Group();
  const bb = new PartBuilder();
  bb.add(box(0.0012, 0.013, BOLT_LEN), steel, [0, 0, BOLT_LEN / 2]);
  bb.add(box(0.0014, 0.0022, BOLT_LEN), dark, [0.0001, 0.0028, BOLT_LEN / 2]); // the cam pin's track
  bake(bb, boltPart);
  boltPart.position.set(0.0268, -0.047, 0);
  body.add(boltPart);
  b.add(rbox(0.01, 0.022, 0.02, 0.003), metal, [0.0285, -0.04, 0.045]); // brass deflector
  b.add(rbox(0.012, 0.016, 0.034, 0.004), metal, [0.026, -0.036, 0.076]); // forward assist housing
  b.add(lathe([[0.093, 0], [0.093, 0.0062], [0.097, 0.0066], [0.099, 0.0055], [0.099, 0]], 16), steel, [0.027, -0.036, 0]);
  // Charging handle (moves when the bolt is pulled back)
  const puller = new THREE.Group();
  const cb = new PartBuilder();
  cb.add(rbox(0.02, 0.009, 0.04, 0.0015), metal, [0, -0.0235, 0.165]);
  cb.add(side([[0.172, -0.0285, 0.002], [0.172, -0.019, 0.002], [0.19, -0.019, 0.004], [0.19, -0.0285, 0.003]], 0.05, { bevel: 0.0015 }), metal, ORIGIN);
  cb.add(rbox(0.006, 0.006, 0.014, 0.0015), metal, [-0.026, -0.0225, 0.181]); // latch
  bake(cb, puller);
  body.add(puller);
  // Lower receiver: the body, the flared magazine well, the trigger guard (cut through), pins
  b.add(
    side([[-0.096, -0.0675], [0.132, -0.0675], [0.132, -0.084, 0.004], [0.118, -0.1, 0.006], [0.07, -0.112], [-0.096, -0.112, 0.003]], 0.05, { bevel: 0.002 }),
    metal,
    ORIGIN,
  );
  b.add(
    side([[-0.108, -0.078], [-0.022, -0.078], [-0.021, -0.141, 0.003], [-0.112, -0.141, 0.003], [-0.115, -0.133, 0.002], [-0.108, -0.125, 0.004]], 0.056, { bevel: 0.0025 }),
    metal,
    ORIGIN,
  );
  b.add(rbox(0.03, 0.001, 0.07, 0.0003), dark, [0, -0.1412, -0.065]); // the well's opening
  b.add(
    side([[-0.022, -0.108], [0.074, -0.108], [0.074, -0.124, 0.004], [0.066, -0.1375, 0.005], [-0.022, -0.1375, 0.003]], 0.012, {
      bevel: 0.0015,
      holes: [[[-0.013, -0.1135], [0.064, -0.1135], [0.064, -0.124, 0.006], [0.058, -0.131, 0.004], [-0.013, -0.131, 0.003]]],
    }),
    metal,
    ORIGIN,
  );
  b.add(side([[0.028, -0.108], [0.037, -0.108], [0.0365, -0.119, 0.005], [0.03, -0.1285, 0.003], [0.0265, -0.128], [0.0305, -0.119, 0.005]], 0.005, { bevel: 0.0008 }), steel, ORIGIN); // trigger
  for (const [z, y] of [[-0.088, -0.074], [0.122, -0.074], [0.033, -0.104], [0.063, -0.098]]) b.add(cylX(0.0028, 0.0515), steel, [0, y, z]); // pins
  b.add(cylX(0.0055, 0.054), steel, [0, -0.085, 0.08]); // selector
  b.add(rbox(0.003, 0.0055, 0.026, 0.0012), steel, [-0.0275, -0.081, 0.071], [-0.35, 0, 0]);
  b.add(rbox(0.003, 0.005, 0.014, 0.001), steel, [0.0275, -0.083, 0.086], [-0.35, 0, 0]);
  b.add(cylX(0.005, 0.006), steel, [0.0275, -0.099, -0.02]); // magazine release
  // Bolt catch (holds the bolt back when the magazine runs dry)
  b.add(side([[-0.044, -0.072, 0.002], [-0.029, -0.072, 0.002], [-0.026, -0.092, 0.003], [-0.04, -0.094, 0.003]], 0.004, { bevel: 0.001 }), metal, [-0.0265, 0, 0]);
  // Pistol grip: finger ridge at the front, a backstrap that fills the hand, stippled
  b.add(
    side(
      [
        [0.058, -0.104], [0.108, -0.104], [0.12, -0.113, 0.008], [0.114, -0.128, 0.006], [0.124, -0.168, 0.02], [0.143, -0.204, 0.008],
        [0.138, -0.213, 0.005], [0.095, -0.207, 0.006], [0.087, -0.19, 0.012], [0.077, -0.155, 0.006], [0.082, -0.148, 0.004],
        [0.071, -0.139, 0.006], [0.062, -0.115, 0.004],
      ],
      0.032,
      { bevel: 0.006, segments: 4 },
    ),
    mats.grip,
    ORIGIN,
  );
  // Collapsible stock on a buffer tube: castle nut and end plate, a sling slot through the stock,
  // a rubber butt pad and the adjustment lever underneath
  b.add(lathe([[0.128, 0], [0.128, 0.0172], [0.395, 0.0172], [0.395, 0]], 24), metal, [0, -0.06, 0]);
  b.add(lathe([[0.134, 0], [0.134, 0.0205], [0.1365, 0.0215], [0.1455, 0.0215], [0.148, 0.0195], [0.148, 0]], 24), metal, [0, -0.06, 0]);
  b.add(rbox(0.046, 0.034, 0.004, 0.0012), metal, [0, -0.072, 0.131]);
  b.add(
    side(
      [[0.222, -0.036, 0.004], [0.3, -0.031], [0.392, -0.027, 0.006], [0.398, -0.03], [0.398, -0.142], [0.37, -0.142, 0.008], [0.3, -0.1, 0.01], [0.245, -0.086, 0.008], [0.222, -0.08, 0.004]],
      0.046,
      { bevel: 0.004, holes: [[[0.35, -0.112, 0.0039], [0.38, -0.112, 0.0039], [0.38, -0.104, 0.0039], [0.35, -0.104, 0.0039]]] },
    ),
    polymer,
    ORIGIN,
  );
  b.add(side([[0.396, -0.025, 0.002], [0.414, -0.024, 0.006], [0.418, -0.08], [0.416, -0.143, 0.006], [0.396, -0.146, 0.002]], 0.05, { bevel: 0.003 }), dark, ORIGIN);
  b.add(rbox(0.012, 0.007, 0.03, 0.002), dark, [0, -0.088, 0.25]);
  // Free-floating handguard: an eight-sided tube with M-LOK slots cut through it (the barrel
  // shows through them), on a barrel nut
  const HG_Y = -0.058, HG_A = 0.0314, HG_T = 0.0025;
  const faceW = 2 * HG_A * Math.tan(Math.PI / 8) + 0.0004;
  const mlok: [number, number][] = [];
  for (let z = -0.43; z < -0.19; z += 0.05) mlok.push([z, z + 0.032]);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4; // 0: the top face, then round to the left
    const slots = k === 0 || k === 1 || k === 7 ? [] : mlok;
    b.add(slottedPanel(faceW, -0.445, -0.156, HG_T, slots, 0.0072), polymer, [-Math.sin(a) * HG_A, HG_Y + Math.cos(a) * HG_A, 0], [0, 0, a]);
  }
  b.add(lathe([[-0.162, 0], [-0.162, 0.033], [-0.16, 0.035], [-0.15, 0.035], [-0.148, 0.033], [-0.148, 0]], 24), metal, [0, HG_Y, 0]); // barrel nut
  // Folded front sight on the rail
  b.add(rbox(0.024, 0.006, 0.03, 0.0015), metal, [0, -0.0138, -0.39]);
  b.add(rbox(0.016, 0.004, 0.028, 0.0015), metal, [0, -0.0095, -0.392]);
  // Barrel (through the handguard), gas tube and low-profile gas block, three-prong flash hider
  b.add(lathe([[-0.648, 0], [-0.648, 0.0098], [-0.48, 0.0098], [-0.48, 0.0108], [-0.44, 0.0108], [-0.3, 0.0116], [-0.16, 0.0122], [-0.16, 0]], 20), steel, [0, HG_Y, 0]);
  b.add(cylZ(0.0028, 0.31, 10), steel, [0, HG_Y + 0.0165, -0.315]);
  b.add(rbox(0.024, 0.028, 0.022, 0.003), metal, [0, HG_Y + 0.004, -0.469]);
  b.add(cylY(0.0028, 0.002, 10), dark, [0, HG_Y - 0.0101, -0.469]); // set screw
  b.add(lathe([[-0.664, 0], [-0.664, 0.0142], [-0.662, 0.0152], [-0.652, 0.0152], [-0.65, 0.0135], [-0.646, 0.0135], [-0.646, 0]], 20), steel, [0, HG_Y, 0]);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    b.add(rbox(0.0055, 0.0075, 0.036, 0.0015), steel, [Math.cos(a) * 0.0105, HG_Y + Math.sin(a) * 0.0105, -0.682], [0, 0, a]);
  }
  b.add(new THREE.CircleGeometry(0.0062, 16).rotateY(Math.PI), dark, [0, HG_Y, -0.6645]); // bore

  // Right hand on the grip, finger on the trigger
  b.limb([0.03, -0.112, 0.112], [0.03, -0.178, 0.136], 0.027, glove, 0, 1, 12); // palm
  for (let i = 0; i < 3; i++) {
    const y = -0.128 - i * 0.022, z = 0.066 + i * 0.008;
    finger(b, glove, [[0.03, y, z + 0.018], [0.022, y, z - 0.004], [-0.02, y, z]], 0.0095);
  }
  finger(b, glove, [[0.03, -0.105, 0.085], [0.016, -0.11, 0.052], [0.004, -0.117, 0.036]], 0.009); // index
  finger(b, glove, [[0.026, -0.1, 0.112], [-0.004, -0.094, 0.1], [-0.026, -0.094, 0.086]], 0.0105); // thumb
  forearm(b, mats, [0.034, -0.168, 0.142], [0.16, -0.42, 0.45]);
  bake(b, body);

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

  // Magazine: polymer, curved, with grip ribs low on its sides and a base plate
  const mag = new THREE.Group();
  mag.position.set(0, -0.13, -0.065);
  const mb = new PartBuilder();
  mb.add(side([[0.033, 0.008], [0.034, -0.05, 0.03], [0.012, -0.132, 0.004], [-0.054, -0.114, 0.004], [-0.04, -0.045, 0.03], [-0.034, 0.008]], 0.026, { bevel: 0.002 }), dark, ORIGIN);
  for (const s of [-0.018, -0.006, 0.006, 0.018]) {
    mb.add(rbox(0.0285, 0.0028, 0.046, 0.001), dark, [0, -0.093 - 0.966 * s, -0.012 - 0.257 * s], [0.26, 0, 0]);
  }
  mb.add(rbox(0.031, 0.012, 0.074, 0.003), dark, [0, -0.133, -0.026], [0.32, 0, 0]);
  bake(mb, mag);
  const dropMag = mag.clone();
  dropMag.visible = false;
  body.add(mag, dropMag);

  const eject = new THREE.Object3D();
  eject.position.set(0.03, -0.048, -0.01);
  eject.rotation.x = -Math.PI / 2; // the case's bullet end faces forward
  body.add(eject);

  // Red-dot sight: a tube centred on the sight line (y = 0), with a flared objective bell and a
  // rear ring, capped turrets, and a mount clamped to the rail (throw lever on the left)
  const sz = -0.03;
  const sb = new PartBuilder();
  sb.add(
    lathe(
      [
        [sz - 0.038, 0.0265], [sz - 0.038, 0.0318], [sz - 0.034, 0.0324], [sz - 0.026, 0.0324], [sz - 0.022, 0.0302], [sz + 0.026, 0.0302],
        [sz + 0.029, 0.0318], [sz + 0.036, 0.0318], [sz + 0.038, 0.0298], [sz + 0.038, 0.0265], [sz - 0.038, 0.0265],
      ],
      32,
    ),
    metal,
    ORIGIN,
  );
  const turret = (): [number, number][] => [[0.026, 0], [0.026, 0.0105], [0.033, 0.0105], [0.0345, 0.0094], [0.04, 0.0094], [0.0412, 0.0082], [0.0412, 0]];
  sb.add(lathe(turret(), 20, false, 'y'), metal, [0, 0, sz + 0.005]); // elevation
  sb.add(lathe(turret(), 20, false, 'x'), metal, [0, 0, sz + 0.005]); // windage
  sb.add(rbox(0.026, 0.0165, 0.045, 0.002), metal, [0, -0.0368, sz]); // mount
  sb.add(rbox(0.036, 0.008, 0.05, 0.0015), metal, [0, -0.0425, sz]);
  sb.add(rbox(0.004, 0.006, 0.034, 0.0015), steel, [-0.0195, -0.0425, sz]); // throw lever
  sb.add(cylX(0.004, 0.004), steel, [0.0195, -0.0425, sz]); // cross-bolt nut
  bake(sb, g);
  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(0.025, 28),
    new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.1, depthWrite: false }),
  );
  lens.position.set(0, 0, sz - 0.03);
  lens.renderOrder = 1;
  // Depth-tested, so the sight's housing hides the dot whenever you aren't looking through the tube
  // (with depthTest off it was drawn on top of everything, floating over the sight at the hip)
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.0016, 16),
    new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }),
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
  // the vest and seats it with a push and a second tap. From empty it then reaches over to the
  // charging handle, hooks its latch, pulls it all the way back (picking up the locked-back bolt)
  // and lets go, so the bolt slams forward and chambers a round.
  const palm: V3 = [0, 1, 0], fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const MAG_GRIP: V3 = [0, -0.282, -0.095]; // palm under the magazine's base plate, which stays in view
  const gripRot = aimHand(palm, fore, [0, 0.95, 0.31], [-0.4, -0.5, 0.75]);
  const POUCH: V3 = [-0.2, -0.42, 0.06];
  const pouchRot = aimHand(palm, fore, [-0.3, 0.3, -0.9], [-0.3, -0.8, 0.5]);
  // Over the charging handle, fingers down in front of it and hooked back under it (aimHand turns
  // the fingers here, which point along +x at rest); the forearm runs down to the elbow
  const CHARGE: V3 = [0, 0.014, 0.152];
  const chargeRot = aimHand(palm, [1, 0, 0], [0, 0, 1], [0, -1, 0]);
  const CHARGE_PULL = 0.065; // the charging handle's travel
  const rackPose: Pose = { p: [-0.12, 0.1, -0.08], r: [0.2, 0.4, 0.45] }; // turned and canted left: the back of the receiver in view
  const chargeFore = fromView(rackPose, [-0.45, -0.65, 0.6]);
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
      { t: 0.74, p: add3(CHARGE, [-0.02, 0.03, -0.03]), r: chargeRot, f: chargeFore }, // over the top
      { t: 0.775, p: CHARGE, r: chargeRot, f: chargeFore }, // hooked
      { t: 0.835, p: add3(CHARGE, [0, 0, CHARGE_PULL]), r: chargeRot, f: chargeFore }, // pulled back
      { t: 0.86, p: add3(CHARGE, [-0.004, 0.006, CHARGE_PULL + 0.006]), r: chargeRot, f: chargeFore }, // let go
      { t: 0.9, p: add3(CHARGE, [-0.06, -0.04, 0.03]), r: chargeRot, f: chargeFore },
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 1,
    seated: 0.66, // after the second tap
    oldMag: [0.1, 0.2],
    drop: 0.2,
    dropVel: [-0.15, -0.5, 0],
    newMag: [0.35, 0.56],
    pull: { key: 12, span: [0.775, 0.86], max: CHARGE_PULL },
    magPose: { p: [-0.1, 0.12, -0.06], r: [0.6, 0.3, -0.5] }, // muzzle up so the well shows and the stock stays low
    rackPose,
    slam: 0.875, // the bolt slams forward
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
    bolt: { part: boltPart, front: -0.035, rear: 0.0205 },
    cycle: 0.07,
    lockBack: 0.032,
    eject,
    ejectDir: new THREE.Vector3(1, 0.3, -0.1).normalize(),
    muzzle,
    flash,
    reticle: dot,
    kick: 1,
    plan,
  });
}

const PISTOL_LOCK = 0.024; // how far back the slide locks when the magazine is empty
const PISTOL_TRAVEL = 0.042; // the slide's full travel, as far as the hand pulls it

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
  // Chamfered top edges, a narrower nose, slanted serrations front and back, the striker's cover
  // plate at the back
  sl.add(along([[-0.015, -0.0385], [0.015, -0.0385], [0.015, -0.0165], [0.0105, -0.008, 0.002], [-0.0105, -0.008, 0.002], [-0.015, -0.0165]], -0.128, 0.0555, { bevel: 0.0012 }), metal, ORIGIN);
  sl.add(along([[-0.0135, -0.037], [0.0135, -0.037], [0.0135, -0.017], [0.0095, -0.0095, 0.002], [-0.0095, -0.0095, 0.002], [-0.0135, -0.017]], -0.1415, -0.126, { bevel: 0.002 }), metal, ORIGIN);
  for (let i = 0; i < 7; i++) sl.add(rbox(0.0306, 0.017, 0.0022, 0.0006), dark, [0, -0.0265, 0.022 + i * 0.0048], [-0.25, 0, 0]);
  for (let i = 0; i < 4; i++) sl.add(rbox(0.0306, 0.015, 0.0022, 0.0006), dark, [0, -0.0275, -0.104 + i * 0.0048], [-0.25, 0, 0]);
  sl.add(rbox(0.0012, 0.0105, 0.04, 0.0004), dark, [0.0151, -0.0215, -0.03]); // ejection port
  sl.add(rbox(0.019, 0.019, 0.0012, 0.0005), steel, [0, -0.0255, 0.0558]); // striker cover plate
  sl.add(cylZ(0.0078, 0.004), steel, [0, -0.025, -0.1405]);
  sl.add(new THREE.CircleGeometry(0.0052, 12).rotateY(Math.PI), dark, [0, -0.025, -0.1426]); // bore
  // Iron sights: the tops of the rear notch and the front post sit on the sight line (y = 0).
  // White dots either side of the notch frame the bright front post.
  sl.add(rbox(0.009, 0.0095, 0.008, 0.001), metal, [-0.0075, -0.00475, 0.05]);
  sl.add(rbox(0.009, 0.0095, 0.008, 0.001), metal, [0.0075, -0.00475, 0.05]);
  sl.add(rbox(0.026, 0.0035, 0.012, 0.0008), metal, [0, -0.0085, 0.05]);
  sl.add(new THREE.CircleGeometry(0.0011, 12), sightDotMat, [-0.0075, -0.0036, 0.0541]);
  sl.add(new THREE.CircleGeometry(0.0011, 12), sightDotMat, [0.0075, -0.0036, 0.0541]);
  sl.add(box(0.004, 0.009, 0.006), frontPostMat, [0, -0.0045, -0.12]); // bright so it is easy to find
  bake(sl, slide);
  g.add(slide);
  // The barrel shows in the ejection port when the slide is back, and its muzzle sticks out of
  // the front of the slide
  b.add(rbox(0.012, 0.012, 0.05, 0.001), steel, [0, -0.02, -0.03]);
  b.add(cylZ(0.0062, 0.086), steel, [0, -0.025, -0.098]);
  b.add(new THREE.CircleGeometry(0.0042, 12).rotateY(Math.PI), dark, [0, -0.025, -0.1411]); // bore
  // Frame: dust cover with a rail, a squared trigger guard cut through, an undercut behind it,
  // the raked grip with a beavertail and stippled panels, the trigger and the levers
  b.add(
    side(
      [
        [-0.125, -0.0378], [0.056, -0.0378], [0.07, -0.043, 0.005], [0.062, -0.05, 0.004], [0.0745, -0.14, 0.01], [0.072, -0.146, 0.004],
        [0.031, -0.156, 0.004], [0.012, -0.095, 0.008], [0.0, -0.087, 0.003], [-0.05, -0.087, 0.006], [-0.053, -0.062, 0.003],
        [-0.07, -0.058], [-0.125, -0.058, 0.003],
      ],
      0.028,
      { bevel: 0.002, holes: [[[-0.0035, -0.0605], [-0.0045, -0.081, 0.004], [-0.045, -0.081, 0.005], [-0.046, -0.0605, 0.003]]] },
    ),
    dark,
    ORIGIN,
  );
  b.add(side([[0.05, -0.058, 0.004], [0.066, -0.136, 0.006], [0.035, -0.146, 0.006], [0.016, -0.09, 0.006], [0.014, -0.066, 0.004]], 0.0305, { bevel: 0.0015 }), mats.gripDark, ORIGIN);
  for (const z of [-0.1, -0.085]) b.add(rbox(0.024, 0.0015, 0.004, 0.0004), dark, [0, -0.0586, z]); // rail slots
  b.add(side([[-0.012, -0.0605], [-0.004, -0.0605], [-0.005, -0.07, 0.004], [-0.009, -0.079, 0.003], [-0.0135, -0.0785], [-0.01, -0.07, 0.004]], 0.006, { bevel: 0.0008 }), steel, ORIGIN); // trigger
  b.add(rbox(0.003, 0.006, 0.03, 0.0012), steel, [-0.0155, -0.042, -0.02]); // slide stop
  b.add(rbox(0.0035, 0.008, 0.008, 0.0015), steel, [-0.0157, -0.041, -0.008]);
  b.add(rbox(0.0025, 0.0045, 0.012, 0.001), steel, [-0.0148, -0.044, -0.05]); // takedown lever

  // Two-handed grip: right hand on the grip, left hand wrapped over its fingers
  b.limb([0.022, -0.074, 0.056], [0.022, -0.136, 0.072], 0.023, glove, 0, 1, 12);
  for (let i = 0; i < 3; i++) {
    const y = -0.086 - i * 0.02, z = 0.02 + i * 0.005;
    finger(b, glove, [[0.024, y, z + 0.02], [0.018, y, z], [-0.016, y, z - 0.002]], 0.0085);
  }
  finger(b, glove, [[0.02, -0.066, 0.034], [0.012, -0.068, 0.012], [0.003, -0.071, -0.004]], 0.0075); // trigger finger
  finger(b, glove, [[0.018, -0.062, 0.05], [0.0, -0.056, 0.03], [-0.016, -0.054, 0.006]], 0.0085); // thumb
  forearm(b, mats, [0.024, -0.13, 0.078], [0.13, -0.4, 0.42]);
  bake(b, g);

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
  mb.add(rbox(0.024, 0.1, 0.034, 0.002), steel, [0, 0, 0]);
  mb.add(rbox(0.03, 0.012, 0.044, 0.003), dark, [0, -0.054, 0.002]);
  bake(mb, mag);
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

  // Reload: the right thumb drops the magazine, the left hand fetches a new one and pushes it up
  // into the grip. From empty the gun is then canted in, and the hand grips the locked-back slide
  // over the top, pulls it to the end of its travel and lets go, so it flies forward and chambers
  // a round.
  const palm: V3 = [1, 0, 0], fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const INSERT: V3 = [0, -0.19, 0.06]; // palm under the magazine's base
  const insertRot = aimHand(palm, fore, [0, 1, 0], [-0.3, -0.75, 0.6]);
  const down: V3 = [0, -0.087, 0.022]; // a magazine length down the grip
  const POUCH: V3 = [-0.22, -0.42, 0.12];
  const pouchRot = aimHand(palm, fore, [0.3, 0.6, -0.5], [-0.3, -0.8, 0.5]);
  // Palm down behind the locked-back slide, fingers forward over its top and hooked down onto the
  // rear serrations, the thumb along its right side (aimHand turns the fingers here, which point
  // along -z at rest); the forearm runs down to the elbow
  const RACK: V3 = [-0.006, 0.026, 0.079 + PISTOL_LOCK];
  const rackRot = aimHand(palm, [0, 0, -1], [0, -1, 0], [0, 0, -1]);
  const PULL = PISTOL_TRAVEL - PISTOL_LOCK; // how far the hand drags the slide
  // Turned left and canted in, so the slide runs across the view (it moves along the line of sight
  // otherwise) with its top towards the camera
  const rackPose: Pose = { p: [-0.03, 0, -0.05], r: [0.25, 0.6, 0.35] };
  const rackFore = fromView(rackPose, [-0.45, -0.85, 0.3]);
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
      { t: 0.68, p: add3(RACK, [-0.03, 0.03, 0.02]), r: rackRot, f: rackFore }, // reaching over
      { t: 0.76, p: RACK, r: rackRot, f: rackFore }, // gripped
      { t: 0.835, p: add3(RACK, [0, 0, PULL]), r: rackRot, f: rackFore }, // the slide at the end of its travel
      { t: 0.86, p: add3(RACK, [-0.004, 0.008, PULL + 0.008]), r: rackRot, f: rackFore }, // let go
      { t: 0.9, p: add3(RACK, [-0.05, 0.05, PULL + 0.06]), r: rackRot, f: rackFore }, // flicked off, back and up
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 6,
    seated: 0.56,
    oldMag: null,
    drop: 0.12,
    dropVel: [0, -0.6, 0.15],
    newMag: [0.3, 0.56],
    pull: { key: 8, span: [0.76, 0.86], max: PISTOL_TRAVEL },
    magPose: { p: [-0.08, 0.14, -0.08], r: [0.45, 0.5, -0.5] }, // magazine well turned towards the camera
    rackPose,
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
    bolt: null,
    cycle: 0.024,
    lockBack: PISTOL_LOCK,
    eject,
    ejectDir: new THREE.Vector3(0.6, 1, 0.1).normalize(),
    muzzle,
    flash,
    reticle: null, // iron sights
    kick: 2,
    plan,
  });
}

const frontPostMat = new THREE.MeshBasicMaterial({ color: 0xff8a1a, toneMapped: false });
const sightDotMat = new THREE.MeshBasicMaterial({ color: 0xe6e6dc }); // the rear sight's white dots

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
  // The sun on the gun and hands: follows the real sun's direction and dims in shade (setSunlight)
  private key = new THREE.DirectionalLight(0xfff0d8, KEY_INTENSITY);
  private sky = new THREE.HemisphereLight(0xe8eeff, 0x6b5a40, SKY_INTENSITY); // sky above, sand below
  private probes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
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

    this.scene.add(this.sky);
    // The key light casts shadows over the gun and hands (fingers on the handguard, the sight on
    // the rail). Its shadow box covers the gun from the hip, aimed and mid-reload, whichever side
    // the sun is on. Until setSunlight is called it shines from behind, above and to the right.
    const key = this.key;
    key.target.position.set(0.05, -0.1, -0.45);
    key.position.set(1, 2, 1.5).normalize().multiplyScalar(KEY_DISTANCE).add(key.target.position);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera;
    sc.left = sc.bottom = -0.7;
    sc.right = sc.top = 0.7;
    sc.near = 1;
    sc.far = 4.5;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.0012;
    key.shadow.radius = penumbraScale(sc, 1024, 1); // same sun size as the world's shadows
    this.scene.add(key, key.target);

    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
    const materials: Materials = {
      metal: withSurface(std({ color: 0x3a3d42, roughness: 0.42, metalness: 0.4 }), 'anodized', 0.2),
      steel: withSurface(std({ color: 0x4a4c50, roughness: 0.36, metalness: 0.65 }), 'steel', 0.25),
      polymer: withSurface(std({ color: 0x8c7b56, roughness: 0.74 }), 'polymer', 0.3),
      dark: withSurface(std({ color: 0x1e1f21, roughness: 0.76 }), 'polymer', 0.3),
      grip: withSurface(std({ color: 0x857557, roughness: 0.92 }), 'stipple', 0.8),
      gripDark: withSurface(std({ color: 0x262729, roughness: 0.95 }), 'stipple', 0.8),
      glove: withSurface(std({ color: 0x3e352a, roughness: 0.92 }), 'fabric', 0.6),
      sleeve: withSurface(std({ color: 0x555b3b, roughness: 0.95 }), 'fabric', 0.6),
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
    this.scene.environmentIntensity = ENV_INTENSITY;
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

  /**
   * Points on the gun and hands in world space, where they show on screen: the muzzle, the
   * receiver, the support hand and the grip. The engine tests them for sunlight (setSunlight).
   */
  getSunProbes(cam: THREE.PerspectiveCamera): readonly THREE.Vector3[] {
    this.scene.updateMatrixWorld();
    const gun = this.gun;
    const [muzzle, receiver, hand, grip] = this.probes;
    this.viewToWorld(gun.muzzle.getWorldPosition(muzzle), cam);
    this.viewToWorld(gun.body.getWorldPosition(receiver), cam);
    this.viewToWorld(gun.hand.getWorldPosition(hand), cam);
    this.viewToWorld(gun.body.localToWorld(grip.set(0, -0.12, 0.15)), cam);
    return this.probes;
  }

  /**
   * Lights the gun and hands like the world around them. `sunlight`: how much of the sun reaches
   * them (0 = in shadow, 1 = full sun). The key light shines from the real sun's direction as seen
   * from `cam`, and the sky and sand light from above and below the world's horizon, so turning
   * changes which side of the gun the sun lights. `sunDir`: towards the sun, world space.
   */
  setSunlight(sunlight: number, sunDir: THREE.Vector3, cam: THREE.Camera) {
    // This scene is the camera's own space: turn world directions into it
    const toView = cam.matrixWorldInverse;
    this.v.copy(sunDir).transformDirection(toView);
    this.key.position.copy(this.key.target.position).addScaledVector(this.v, KEY_DISTANCE);
    this.key.intensity = KEY_INTENSITY * sunlight;
    this.sky.position.set(0, 1, 0).transformDirection(toView);
    const fill = SHADE_FILL + (1 - SHADE_FILL) * sunlight;
    this.sky.intensity = SKY_INTENSITY * fill;
    this.scene.environmentIntensity = ENV_INTENSITY * fill;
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

  /** The left hand's pose and the forearm's direction (if `fore` is given) at reload progress `r`, in the gun's space. */
  private handAt(rl: Reload, r: number, pos: THREE.Vector3, quat: THREE.Quaternion, fore?: THREE.Vector3) {
    const keys = rl.plan.keys;
    let i = 0;
    while (i < keys.length - 2 && r >= keys[i + 1].t) i++;
    const u = smooth((r - keys[i].t) / (keys[i + 1].t - keys[i].t));
    pos.lerpVectors(rl.keyPos[i], rl.keyPos[i + 1], u);
    quat.slerpQuaternions(rl.keyQuat[i], rl.keyQuat[i + 1], u);
    fore?.lerpVectors(rl.keyFore[i], rl.keyFore[i + 1], u).normalize();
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
    // The left hand, and the forearm from its wrist to the elbow
    const fore = this.v2;
    if (r === null) {
      hand.position.copy(gun.keyPos[0]);
      hand.quaternion.copy(gun.keyQuat[0]);
      fore.copy(gun.keyFore[0]);
    } else this.handAt(rl, r, hand.position, hand.quaternion, fore);
    const start = this.v.copy(gun.wrist).applyQuaternion(hand.quaternion).add(hand.position);
    const len = gun.forearm.length();
    gun.arm.group.position.copy(start);
    gun.arm.group.quaternion.setFromUnitVectors(Y_AXIS, fore);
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

    // The slide or bolt: back with each shot, locked back while the magazine is empty, then on a
    // reload from empty pulled by the hand (the pistol's slide straight from where it is locked;
    // the rifle's charging handle from home, picking up the bolt on the way) and let go, so it
    // slams home
    const pull = plan.pull;
    const locked = empty && (r === null || !pull || r < pull.span[1]) ? gun.lockBack : 0;
    let pulled = 0;
    if (pull && r !== null && r >= pull.span[0]) {
      const from = gun.bolt ? 0 : locked;
      if (r < pull.span[1]) pulled = Math.min(pull.max, from + Math.max(0, hand.position.z - rl.keyPos[pull.key].z));
      else pulled = pull.max * (1 - smooth((r - pull.span[1]) / 0.02));
    }
    const back = Math.max(gun.cycle * Math.min(1, this.kick * 1.3), locked, pulled);
    if (gun.bolt) {
      gun.puller.position.z = pulled; // the charging handle stays home when the bolt cycles or locks
      const { part, front, rear } = gun.bolt;
      part.position.z = front + back;
      part.scale.z = Math.max(1e-4, (rear - part.position.z) / BOLT_LEN);
      part.visible = part.position.z < rear;
    } else gun.puller.position.z = back;

    // The whole gun: turned to show the magazine well, then the charging handle or slide (from
    // empty only), with a jolt as the magazine seats and as the bolt or slide slams home
    const pos = new THREE.Vector3();
    const rot = new THREE.Vector3();
    if (r !== null) {
      const w = smoothstep(0, 0.12, r) * (1 - smoothstep(0.88, 1, r));
      const c = smoothstep(plan.seated, plan.seated + 0.1, r);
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
    // A red dot is only seen when looking through the sight
    if (gun.reticle) gun.reticle.visible = f.ads > SIGHTS_UP;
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
    // Sway follows how fast the mouse moves, so it is the same at any frame rate (the mouse
    // movement per frame shrinks as the frame rate rises). Scaled so 60 FPS is as before.
    const swayScale = (1 - f.ads * 0.8) * (dt > 0 ? 1 / (60 * dt) : 0);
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

    // Against a wall the gun comes back towards the chest with the muzzle up and in, so the barrel
    // never pokes into it (eased in and out: smoothstep on the engine's 0..1)
    const w = f.wall * f.wall * (3 - 2 * f.wall);
    const pos = new THREE.Vector3().lerpVectors(gun.hip, gun.ads, f.ads).add(reload.pos);
    pos.x += bx + this.sway.x + this.sprintT * -0.05 + WALL_POSE.p[0] * w;
    pos.y += by + this.sway.y - this.landDip * 0.03 - this.sprintT * 0.04 - lower * 0.25 + WALL_POSE.p[1] * w;
    pos.z += this.kick * (0.045 - f.ads * 0.02) + WALL_POSE.p[2] * w;
    this.root.position.copy(pos);

    this.root.rotation.set(
      this.kick * gun.kick * 0.07 * (1 - f.ads * 0.6) + reload.rot.x + SPRINT_ROT.x * this.sprintT - lower * 0.6 + WALL_POSE.r[0] * w,
      this.kick * this.kickSide * 0.015 + reload.rot.y + SPRINT_ROT.y * this.sprintT + this.sway.x * 1.5 + WALL_POSE.r[1] * w,
      reload.rot.z + SPRINT_ROT.z * this.sprintT + WALL_POSE.r[2] * w - f.lean * LEAN_CANT,
    );
  }

  setFov(fov: number, aspect: number) {
    this.camera.fov = fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
