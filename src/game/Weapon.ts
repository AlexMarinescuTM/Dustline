// First-person weapon viewmodels (rendered in their own scene so they never clip into walls).
import * as THREE from 'three';
import type { WeaponId } from '../../shared/constants';
import { MuzzleFlash } from './muzzleFlash';
import { PartBuilder, type V3 } from './parts';
import { along, lathe, picatinny, rbox, side, slottedPanel, withSurface, type P2 } from './gunParts';
import { penumbraScale } from './softShadows';
import { aimHand, armMesh, bake, box, CUFF, cylX, cylY, cylZ, forearm, gloveHand, handGroup, ORIGIN, type Arm, type Materials } from './viewParts';
import { HANDGUARD, PISTOL_FRAME, PISTOL_GUARD, PISTOL_MAG, PISTOL_PANELS, PISTOL_PANELS_W, PISTOL_SLIDE, RIFLE_GRIP, RIFLE_GRIP_W } from './gunShapes';
import { posedHand, type HandId, type PosedHand } from './handPoses';
import { GRENADE_HIP, GrenadeView, type GrenadeFrame } from './grenadeView';

const SIGHT_H = 0.05; // how far the rifle's rail sits below the sight line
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
  grenade: GrenadeFrame | null; // a grenade is in hand instead of the gun (draw still raises it)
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
 * reload sounds (Audio.reload). The tactical reload (rounds left) is worked out from it: see
 * tacticalPlan.
 */
interface ReloadPlan {
  keys: (Pose & { t: number; f?: V3 })[]; // the left hand's path, in the gun's space (f: see Reload)
  holdKey: number; // the key at which the hand holds a magazine seated in the gun
  seated: number; // the magazine change is done (after this the bolt or slide is worked)
  oldMag: [number, number] | null; // the hand pulls the old magazine out (else it drops free)
  drop: number; // the old magazine falls away from here
  dropVel: V3; // ... starting at this speed (gun space, m/s)
  thrown: V3 | null; // ... or it is flicked out of the gun and flies free at this speed (view space, m/s)
  newMag: [number, number]; // the hand brings the new magazine, seated at the end
  pull: { key: number; span: [number, number]; max: number } | null; // the hand takes hold of the
  // slide at `key`, pulls it back up to `max` metres over `span`, then lets it fly forward
  gunKeys: (Pose & { t: number })[]; // the whole gun's offset from where it's held, through the reload
  slam: number | null; // the bolt or slide slams home here (a jolt), if it is worked at all
  shapes: [number, number, number][]; // [from, to, shape]: the left hand takes another shape (GunModel.handShapes) over these spans
  heft: Heft | null; // the gun has weight (see Heft); else it follows gunKeys exactly
}

/**
 * A gun with weight: a spring carries it after gunKeys, so a quick turn overshoots and settles,
 * and `hits` jolt it (a magazine slammed home, the bolt slamming home). The hand and the gun flow
 * through their keys instead of easing to a stop at each one.
 */
interface Heft {
  freq: number; // the spring's natural frequency (Hz)
  damping: number; // its damping ratio (1: no overshoot)
  hits: { t: number; p: V3; r: V3 }[]; // a kick at `t` to the gun's speed (m/s) and turn rate (rad/s)
}

const _m0 = new THREE.Vector3(), _m1 = new THREE.Vector3();
/**
 * `vals` (at times `keys`) at progress `r`: eased to a stop at each key, or flowing through them
 * (a curve whose speed carries on through each key; a key repeated is still a stop).
 */
function curve(keys: readonly { t: number }[], vals: readonly THREE.Vector3[], r: number, flow: boolean, out: THREE.Vector3) {
  let i = 0;
  while (i < keys.length - 2 && r >= keys[i + 1].t) i++;
  const t0 = keys[i].t, t1 = keys[i + 1].t;
  const u = Math.min(1, Math.max(0, (r - t0) / (t1 - t0)));
  if (!flow) return out.lerpVectors(vals[i], vals[i + 1], smooth(u));
  const slope = (k: number, m: THREE.Vector3) => {
    m.set(0, 0, 0);
    if (k === 0 || k === keys.length - 1) return m;
    const a = vals[k - 1], b = vals[k + 1];
    if (vals[k].distanceToSquared(a) < 1e-10 || vals[k].distanceToSquared(b) < 1e-10) return m;
    return m.subVectors(b, a).multiplyScalar((t1 - t0) / (keys[k + 1].t - keys[k - 1].t));
  };
  const m0 = slope(i, _m0), m1 = slope(i + 1, _m1);
  const u2 = u * u, u3 = u2 * u;
  return out
    .copy(vals[i])
    .multiplyScalar(2 * u3 - 3 * u2 + 1)
    .addScaledVector(m0, u3 - 2 * u2 + u)
    .addScaledVector(vals[i + 1], -2 * u3 + 3 * u2)
    .addScaledVector(m1, u3 - u2);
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
  gunPos: THREE.Vector3[]; // gunKeys' offsets and turns, ready to interpolate
  gunRot: THREE.Vector3[];
}

const TACTICAL_MAG_IN = 0.68; // the new magazine seats here in a tactical reload (Audio.reload)
const TACTICAL_HOLD = 0.88; // the gun stays turned until here in a tactical reload, then comes back
const TACTICAL_REGRIP = 0.94; // the hand, open on its way back, grips the gun again here

/**
 * A tactical reload: the same magazine change, but a round is still chambered, so the bolt or
 * slide isn't worked. It is stretched so the magazine seats at TACTICAL_MAG_IN, then the hand goes
 * straight back to the gun, and the gun comes back after TACTICAL_HOLD.
 */
function tacticalPlan(p: ReloadPlan): ReloadPlan {
  const k = TACTICAL_MAG_IN / p.newMag[1];
  const s = (t: number) => t * k;
  const keys = p.keys.filter((key) => key.t <= p.seated).map((key) => ({ ...key, t: s(key.t) }));
  keys.push({ t: 1, p: p.keys[0].p, r: p.keys[0].r });
  const gunKeys = p.gunKeys.filter((key) => key.t <= p.seated).map((key) => ({ ...key, t: s(key.t) }));
  const last = gunKeys[gunKeys.length - 1];
  gunKeys.push({ ...last, t: Math.max(last.t, TACTICAL_HOLD) }, { ...p.gunKeys[0], t: 1 });
  return {
    ...p,
    keys,
    seated: s(p.seated),
    oldMag: p.oldMag && [s(p.oldMag[0]), s(p.oldMag[1])],
    drop: s(p.drop),
    newMag: [s(p.newMag[0]), s(p.newMag[1])],
    pull: null,
    gunKeys,
    slam: null,
    // ...and the hand goes back open (shape 1, the open hand, where a gun has shapes)
    shapes: [
      ...p.shapes.filter(([a]) => a < p.seated).map(([a, b, k]): [number, number, number] => [s(a), s(Math.min(b, p.seated)), k]),
      ...(p.shapes.length ? [[s(p.seated), TACTICAL_REGRIP, 1] as [number, number, number]] : []),
    ],
    heft: p.heft && { ...p.heft, hits: p.heft.hits.filter((h) => h.t <= p.seated).map((h) => ({ ...h, t: s(h.t) })) },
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
    gunPos: plan.gunKeys.map((k) => new THREE.Vector3(...k.p)),
    gunRot: plan.gunKeys.map((k) => new THREE.Vector3(...k.r)),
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
  dropRound: THREE.Object3D | null; // ...its top round, shown only if it had rounds left
  hand: THREE.Object3D; // the left hand, free to let go of the gun
  handShapes: THREE.Object3D[]; // ... its shapes: first how it grips the gun, then the others ReloadPlan.shapes names, the open hand second
  arm: Arm; // the left forearm, from the wrist to the elbow
  wrist: THREE.Vector3; // the wrist, in the hand's space
  forearm: THREE.Vector3; // from the wrist to the elbow at rest (off screen); it turns with the hand
  puller: THREE.Object3D; // what the hand pulls to chamber a round: the pistol's slide, the rifle's charging handle
  bolt: BoltView | null; // the rifle's bolt carrier, seen through the ejection port (the pistol's moves with its slide)
  cycle: number; // how far the slide or bolt goes back with each shot
  action: SlideAction | null; // the pistol's slide action, timed; else the bolt follows the kick
  lockBack: number; // ... and how far it stays back while the magazine is empty
  eject: THREE.Object3D; // the ejection port; its +Y points the way the casing's bullet end faces
  ejectDir: THREE.Vector3; // which way casings fly (gun space)
  muzzle: THREE.Object3D;
  flash: MuzzleFlash;
  reticle: THREE.Object3D | null; // the red dot (rifle only); shown only while aiming down sights
  kick: number; // how much the gun flips up when it fires
  pivot: THREE.Vector3 | null; // the reload turns the gun about this point (the right wrist, gun space); else about the gun's origin
  rightArm: RightArm | null; // a right forearm the wrist turns the gun against; else it is part of the gun
  plan: ReloadPlan; // the reload from empty
  // Worked out from the plan
  keyPos: THREE.Vector3[];
  keyQuat: THREE.Quaternion[];
  keyFore: THREE.Vector3[];
  gunPos: THREE.Vector3[];
  gunRot: THREE.Vector3[];
  tactical: Reload; // the reload with rounds left
  magRest: THREE.Matrix4;
  magHold: THREE.Matrix4; // the magazine relative to the hand while held
}

/** Fills in the parts of a GunModel that are worked out from its reload plan. */
function finish(m: Omit<GunModel, 'keyPos' | 'keyQuat' | 'keyFore' | 'gunPos' | 'gunRot' | 'tactical' | 'magRest' | 'magHold'>): GunModel {
  const { keyPos, keyQuat, keyFore, gunPos, gunRot } = readyReload(m.plan, m.forearm);
  const magRest = new THREE.Matrix4().compose(m.mag.position, m.mag.quaternion, m.mag.scale);
  const hold = new THREE.Matrix4().compose(keyPos[m.plan.holdKey], keyQuat[m.plan.holdKey], new THREE.Vector3(1, 1, 1));
  const magHold = hold.invert().multiply(magRest);
  return { ...m, keyPos, keyQuat, keyFore, gunPos, gunRot, tactical: readyReload(tacticalPlan(m.plan), m.forearm), magRest, magHold };
}

const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const REST: Pose = { p: [0, 0, 0], r: [0, 0, 0] };

/** A direction given in view space, in the space of a gun held turned as in `pose`. */
function fromView(pose: Pose, d: V3): V3 {
  const v = new THREE.Vector3(...d).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...pose.r)).invert());
  return [v.x, v.y, v.z];
}

/**
 * A point given in view space, as an offset from where the gun is held, in the space of a gun's
 * body (`bodyY`: how far the body sits below the gun's origin) held moved and turned as in `pose`.
 */
function fromViewPoint(pose: Pose, d: V3, bodyY: number): V3 {
  const v = new THREE.Vector3(d[0] - pose.p[0], d[1] - pose.p[1], d[2] - pose.p[2]);
  v.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...pose.r)).invert());
  return [v.x, v.y - bodyY, v.z];
}

/**
 * A slide that cycles over `time` seconds with each shot (back fast, home a little slower), the
 * barrel that tips its breech down as the slide unlocks from it, the hammer the slide rocks back,
 * and the slide stop that rises as the slide locks back.
 */
interface SlideAction {
  time: number;
  barrel: THREE.Object3D;
  stop: THREE.Object3D;
  hammer: THREE.Object3D;
}

/**
 * A right forearm apart from the gun, so the reload can turn the gun at the wrist without
 * swinging the forearm with it: it starts at `wrist` and runs along `fore` (gun space, at rest)
 * and takes only `follow` of the reload's turn.
 */
interface RightArm {
  arm: Arm;
  wrist: THREE.Vector3;
  fore: THREE.Vector3;
  follow: number;
}

/** Where a gun turned as in `pose` about `pivot` (gun space) ends up: the pose, moved so the pivot stays put. */
function turnedAbout(pose: Pose, pivot: THREE.Vector3): Pose {
  const v = pivot.clone().negate().applyEuler(new THREE.Euler(...pose.r)).add(pivot);
  return { p: [pose.p[0] + v.x, pose.p[1] + v.y, pose.p[2] + v.z], r: pose.r };
}

/** A posed hand's own frame: its wrist, and its axes (towards the thumb, along the hand, out of its back). */
function handFrame(h: PosedHand): THREE.Matrix4 {
  const { R, Y, Z, at } = h.geo.skeleton;
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(...R), new THREE.Vector3(...Y), new THREE.Vector3(...Z)).setPosition(...at(0, 0, 0));
}

/**
 * Another shape of the left hand (posed round what it holds then: a magazine, the slide), built for
 * a hand group whose origin is `origin` so that its wrist lands where `grip`'s does. The reload's
 * keys then place every shape alike, and swapping one for another keeps the wrist (and the forearm)
 * still. See heldAs for where a shape sits as it was posed.
 */
function handShape(mats: Materials, id: HandId, grip: PosedHand, origin: V3): THREE.Group {
  const b = new PartBuilder();
  const h = posedHand(id);
  gloveHand(b, mats, h);
  const g = handGroup(b, origin);
  const t = new THREE.Matrix4().makeTranslation(-origin[0], -origin[1], -origin[2]);
  t.multiply(handFrame(grip)).multiply(handFrame(h).invert()).multiply(new THREE.Matrix4().makeTranslation(...origin));
  for (const m of g.children) (m as THREE.Mesh).geometry.applyMatrix4(t);
  g.position.set(0, 0, 0);
  g.visible = false;
  return g;
}

/**
 * The key (the hand group's pose, its origin `origin`) that puts shape `id` (see handShape) where
 * it was posed, round what it holds there, then moves it by `by` (gun space).
 */
function heldAs(id: HandId, grip: PosedHand, origin: V3, by: V3 = [0, 0, 0]): Pose {
  const m = handFrame(posedHand(id)).multiply(handFrame(grip).invert()).multiply(new THREE.Matrix4().makeTranslation(...origin));
  const p = new THREE.Vector3(), q = new THREE.Quaternion();
  m.decompose(p, q, new THREE.Vector3());
  const e = new THREE.Euler().setFromQuaternion(q);
  return { p: [p.x + by[0], p.y + by[1], p.z + by[2]], r: [e.x, e.y, e.z] };
}

/** The gun's turn (Euler XYZ) that points its muzzle along `muzzle` with the top of its slide towards `top` (view space). */
function facing(muzzle: V3, top: V3): V3 {
  const z = new THREE.Vector3(...muzzle).normalize().negate();
  const y = new THREE.Vector3(...top);
  y.addScaledVector(z, -y.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return [e.x, e.y, e.z];
}

/** M4-style carbine with a tube red-dot sight. */
function buildRifle(mats: Materials): GunModel {
  const { metal, steel, polymer, dark } = mats;
  const g = new THREE.Group();
  // The gun hangs below the sight so it blocks less of the view when aiming
  const body = new THREE.Group();
  body.position.y = -(SIGHT_H - 0.02);
  g.add(body);
  const b = new PartBuilder();

  // Upper receiver: flat-top with a full-length Picatinny rail. On the right: the ejection port
  // with the bolt carrier showing, the brass deflector and the forward assist.
  b.add(side([[0.15, -0.07], [0.15, -0.021, 0.004], [-0.15, -0.021], [-0.15, -0.07]], 0.034, { bevel: 0.0025 }), metal, ORIGIN);
  picatinny(b, metal, -0.0168, -0.41, 0.15, 0.022, 0.01, 0.0048, 0.011);
  b.add(rbox(0.001, 0.022, 0.064, 0.0004), dark, [0.0173, -0.048, -0.01]); // ejection port
  // The bolt carrier in the port: locked back when the magazine runs dry, picked up by the
  // charging handle on a reload, back and forth with every shot
  const boltPart = new THREE.Group();
  const bb = new PartBuilder();
  bb.add(box(0.0012, 0.013, BOLT_LEN), steel, [0, 0, BOLT_LEN / 2]);
  bb.add(box(0.0014, 0.0022, BOLT_LEN), dark, [0.0001, 0.0028, BOLT_LEN / 2]); // the cam pin's track
  bake(bb, boltPart);
  boltPart.position.set(0.0178, -0.047, 0);
  body.add(boltPart);
  b.add(rbox(0.01, 0.022, 0.02, 0.003), metal, [0.0195, -0.04, 0.045]); // brass deflector
  b.add(rbox(0.012, 0.016, 0.034, 0.004), metal, [0.018, -0.036, 0.076]); // forward assist housing
  b.add(lathe([[0.093, 0], [0.093, 0.0062], [0.097, 0.0066], [0.099, 0.0055], [0.099, 0]], 16), steel, [0.019, -0.036, 0]);
  // Charging handle (moves when the bolt is pulled back)
  const puller = new THREE.Group();
  const cb = new PartBuilder();
  cb.add(rbox(0.02, 0.009, 0.04, 0.0015), metal, [0, -0.0235, 0.165]);
  cb.add(side([[0.172, -0.0285, 0.002], [0.172, -0.019, 0.002], [0.19, -0.019, 0.004], [0.19, -0.0285, 0.003]], 0.04, { bevel: 0.0015 }), metal, ORIGIN);
  cb.add(rbox(0.006, 0.006, 0.014, 0.0015), metal, [-0.021, -0.0225, 0.181]); // latch
  bake(cb, puller);
  body.add(puller);
  // Lower receiver: the body, the flared magazine well, the trigger guard (cut through), pins
  b.add(
    side([[-0.096, -0.0675], [0.132, -0.0675], [0.132, -0.084, 0.004], [0.118, -0.1, 0.006], [0.07, -0.112], [-0.096, -0.112, 0.003]], 0.032, { bevel: 0.002 }),
    metal,
    ORIGIN,
  );
  b.add(
    side([[-0.108, -0.078], [-0.022, -0.078], [-0.021, -0.141, 0.003], [-0.112, -0.141, 0.003], [-0.115, -0.133, 0.002], [-0.108, -0.125, 0.004]], 0.036, { bevel: 0.0025 }),
    metal,
    ORIGIN,
  );
  b.add(rbox(0.028, 0.001, 0.07, 0.0003), dark, [0, -0.1412, -0.065]); // the well's opening
  b.add(
    side([[-0.022, -0.108], [0.074, -0.108], [0.074, -0.124, 0.004], [0.066, -0.1375, 0.005], [-0.022, -0.1375, 0.003]], 0.012, {
      bevel: 0.0015,
      holes: [[[-0.013, -0.1135], [0.064, -0.1135], [0.064, -0.124, 0.006], [0.058, -0.131, 0.004], [-0.013, -0.131, 0.003]]],
    }),
    metal,
    ORIGIN,
  );
  b.add(side([[0.028, -0.108], [0.037, -0.108], [0.0365, -0.119, 0.005], [0.03, -0.1285, 0.003], [0.0265, -0.128], [0.0305, -0.119, 0.005]], 0.005, { bevel: 0.0008 }), steel, ORIGIN); // trigger
  for (const [z, y] of [[-0.088, -0.074], [0.122, -0.074], [0.033, -0.104], [0.063, -0.098]]) b.add(cylX(0.0028, 0.0335), steel, [0, y, z]); // pins
  b.add(cylX(0.0055, 0.036), steel, [0, -0.085, 0.08]); // selector
  b.add(rbox(0.003, 0.0055, 0.026, 0.0012), steel, [-0.0185, -0.081, 0.071], [-0.35, 0, 0]);
  b.add(rbox(0.003, 0.005, 0.014, 0.001), steel, [0.0185, -0.083, 0.086], [-0.35, 0, 0]);
  b.add(cylX(0.005, 0.006), steel, [0.0185, -0.099, -0.02]); // magazine release
  // Bolt catch (holds the bolt back when the magazine runs dry)
  b.add(side([[-0.044, -0.072, 0.002], [-0.029, -0.072, 0.002], [-0.026, -0.092, 0.003], [-0.04, -0.094, 0.003]], 0.004, { bevel: 0.001 }), metal, [-0.0175, 0, 0]);
  // Pistol grip: finger ridge at the front, a backstrap that fills the hand, stippled
  b.add(
    side(RIFLE_GRIP, RIFLE_GRIP_W, { bevel: 0.006, segments: 4 }),
    mats.grip,
    ORIGIN,
  );
  // Collapsible stock on a buffer tube: castle nut and end plate, a sling slot through the stock,
  // a rubber butt pad and the adjustment lever underneath. The stock is two clicks out, so the gun is
  // about as long as a real M4 (0.76 m closed, 0.84 m open)
  const ST = -0.055; // how much shorter than fully out
  const back = ([z, y, ...r]: P2): P2 => [z + ST, y, ...r] as P2;
  b.add(lathe([[0.128, 0], [0.128, 0.0155], [0.395 + ST, 0.0155], [0.395 + ST, 0]], 24), metal, [0, -0.06, 0]);
  b.add(lathe([[0.134, 0], [0.134, 0.0185], [0.1365, 0.0195], [0.1455, 0.0195], [0.148, 0.0178], [0.148, 0]], 24), metal, [0, -0.06, 0]);
  b.add(rbox(0.034, 0.034, 0.004, 0.0012), metal, [0, -0.072, 0.131]);
  b.add(
    side(
      ([[0.222, -0.036, 0.004], [0.3, -0.031], [0.392, -0.027, 0.006], [0.398, -0.03], [0.398, -0.142], [0.37, -0.142, 0.008], [0.3, -0.1, 0.01], [0.245, -0.086, 0.008], [0.222, -0.08, 0.004]] as P2[]).map(back),
      0.046,
      { bevel: 0.004, holes: [[[0.35 + ST, -0.112, 0.0039], [0.38 + ST, -0.112, 0.0039], [0.38 + ST, -0.104, 0.0039], [0.35 + ST, -0.104, 0.0039]]] },
    ),
    polymer,
    ORIGIN,
  );
  b.add(side(([[0.396, -0.025, 0.002], [0.414, -0.024, 0.006], [0.418, -0.08], [0.416, -0.143, 0.006], [0.396, -0.146, 0.002]] as P2[]).map(back), 0.05, { bevel: 0.003 }), dark, ORIGIN);
  b.add(rbox(0.012, 0.007, 0.03, 0.002), dark, [0, -0.088, 0.25 + ST]);
  // Free-floating handguard: an eight-sided tube with M-LOK slots cut through it (the barrel
  // shows through them), on a barrel nut
  const { y: HG_Y, apothem: HG_A } = HANDGUARD, HG_T = 0.0025;
  const faceW = 2 * HG_A * Math.tan(Math.PI / 8) + 0.0004;
  const mlok: [number, number][] = [];
  for (let z = -0.4; z < -0.19; z += 0.05) mlok.push([z, z + 0.032]);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4; // 0: the top face, then round to the left
    const slots = k === 0 || k === 1 || k === 7 ? [] : mlok;
    b.add(slottedPanel(faceW, HANDGUARD.z0, HANDGUARD.z1, HG_T, slots, 0.0072), polymer, [-Math.sin(a) * HG_A, HG_Y + Math.cos(a) * HG_A, 0], [0, 0, a]);
  }
  b.add(lathe([[-0.162, 0], [-0.162, 0.0265], [-0.16, 0.0285], [-0.15, 0.0285], [-0.148, 0.0265], [-0.148, 0]], 24), metal, [0, HG_Y, 0]); // barrel nut
  // Folded front sight on the rail
  b.add(rbox(0.024, 0.006, 0.03, 0.0015), metal, [0, -0.0138, -0.39]);
  b.add(rbox(0.016, 0.004, 0.028, 0.0015), metal, [0, -0.0095, -0.392]);
  // A 14.5" barrel (through the handguard, as an M4's), gas tube and low-profile gas block, three-prong flash hider
  b.add(lathe([[-0.488, 0], [-0.488, 0.0098], [-0.445, 0.0098], [-0.445, 0.0108], [-0.41, 0.0108], [-0.3, 0.0116], [-0.16, 0.0122], [-0.16, 0]], 20), steel, [0, HG_Y, 0]);
  b.add(cylZ(0.0028, 0.27, 10), steel, [0, HG_Y + 0.0165, -0.295]);
  b.add(rbox(0.024, 0.028, 0.022, 0.003), metal, [0, HG_Y + 0.004, -0.432]);
  b.add(cylY(0.0028, 0.002, 10), dark, [0, HG_Y - 0.0101, -0.432]); // set screw
  b.add(lathe([[-0.504, 0], [-0.504, 0.0142], [-0.502, 0.0152], [-0.492, 0.0152], [-0.49, 0.0135], [-0.486, 0.0135], [-0.486, 0]], 20), steel, [0, HG_Y, 0]);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    b.add(rbox(0.0055, 0.0075, 0.036, 0.0015), steel, [Math.cos(a) * 0.0105, HG_Y + Math.sin(a) * 0.0105, -0.522], [0, 0, a]);
  }
  b.add(new THREE.CircleGeometry(0.0062, 16).rotateY(Math.PI), dark, [0, HG_Y, -0.5045]); // bore

  // Right hand round the grip, the index finger on the trigger and the thumb round the far side
  forearm(b, mats, gloveHand(b, mats, posedHand('rifleRight')), [0.16, -0.42, 0.45]);
  bake(b, body);

  // Left hand under the handguard, fingers round its right side and the thumb up its left. It
  // lets go to reload, and opens as it lets go.
  const HAND: V3 = [-0.014, -0.098, -0.3];
  const elbow: V3 = [-0.42, -0.42, 0.0];
  const left = posedHand('rifleLeft');
  const lh = new PartBuilder();
  const wrist = gloveHand(lh, mats, left);
  const handGrip = handGroup(lh, HAND);
  const lo = new PartBuilder();
  gloveHand(lo, mats, posedHand('rifleOpen'));
  const handOpen = handGroup(lo, HAND);
  const hand = new THREE.Group();
  hand.position.set(...HAND);
  handGrip.position.set(0, 0, 0);
  handOpen.position.set(0, 0, 0);
  handOpen.visible = false;
  hand.add(handGrip, handOpen);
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
  eject.position.set(0.02, -0.048, -0.01);
  eject.rotation.x = -Math.PI / 2; // the case's bullet end faces forward
  body.add(eject);

  // Red-dot sight: a tube centred on the sight line (y = 0), with a flared objective bell and a
  // rear ring, capped turrets, and a mount clamped to the rail (throw lever on the left). About 46 mm
  // across, as a real compact red dot
  const sz = -0.03;
  const sb = new PartBuilder();
  sb.add(
    lathe(
      [
        [sz - 0.03, 0.019], [sz - 0.03, 0.0232], [sz - 0.027, 0.0236], [sz - 0.021, 0.0236], [sz - 0.018, 0.022], [sz + 0.02, 0.022],
        [sz + 0.023, 0.0232], [sz + 0.028, 0.0232], [sz + 0.03, 0.0217], [sz + 0.03, 0.019], [sz - 0.03, 0.019],
      ],
      32,
    ),
    metal,
    ORIGIN,
  );
  const turret = (): [number, number][] => [[0.019, 0], [0.019, 0.0077], [0.024, 0.0077], [0.0252, 0.0069], [0.0292, 0.0069], [0.03, 0.006], [0.03, 0]];
  sb.add(lathe(turret(), 20, false, 'y'), metal, [0, 0, sz + 0.004]); // elevation
  sb.add(lathe(turret(), 20, false, 'x'), metal, [0, 0, sz + 0.004]); // windage
  sb.add(rbox(0.02, 0.022, 0.036, 0.002), metal, [0, -0.033, sz]); // mount
  sb.add(rbox(0.032, 0.008, 0.044, 0.0015), metal, [0, -0.0425, sz]);
  sb.add(rbox(0.004, 0.006, 0.03, 0.0015), steel, [-0.0175, -0.0425, sz]); // throw lever
  sb.add(cylX(0.004, 0.004), steel, [0.0175, -0.0425, sz]); // cross-bolt nut
  bake(sb, g);
  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(0.0185, 28),
    new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.1, depthWrite: false }),
  );
  lens.position.set(0, 0, sz - 0.024);
  lens.renderOrder = 1;
  // Depth-tested, so the sight's housing hides the dot whenever you aren't looking through the tube
  // (with depthTest off it was drawn on top of everything, floating over the sight at the hip)
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.0012, 16),
    new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false }),
  );
  dot.position.set(0, 0, sz - 0.0244);
  dot.renderOrder = 2;
  g.add(lens, dot);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, -0.058, -0.54);
  body.add(muzzle);
  const flash = new MuzzleFlash(0.4);
  muzzle.add(flash.group);

  // Reload: the gun turns in the right hand at the wrist. The left hand lets go and the wrist rolls
  // the gun, muzzle up and left, while the trigger finger presses the magazine release, then flicks
  // it to the right, throwing the old magazine out. The gun stays turned, muzzle up and the well
  // towards the hand, while the hand fetches a new magazine from the vest and pushes it up the well
  // until it seats. From empty the wrist then rolls the gun the other way, the back of the receiver
  // in view, and the hand reaches over to the charging handle, hooks its latch, pulls it all the way
  // back (picking up the locked-back bolt) and lets go, so the bolt slams forward and chambers a
  // round. The gun has weight: it overshoots and settles after each turn, and jolts as the magazine
  // seats and as the bolt slams home.
  const leftSk = left.geo.skeleton;
  const palm: V3 = [-leftSk.Z[0], -leftSk.Z[1], -leftSk.Z[2]], fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const MAG_GRIP: V3 = [0, -0.282, -0.095]; // palm under the magazine's base plate, which stays in view
  const gripRot = aimHand(palm, fore, [0, 0.95, 0.31], [-0.4, -0.5, 0.75]);
  const pouchRot = aimHand(palm, fore, [-0.3, 0.3, -0.9], [-0.3, -0.8, 0.5]);
  // Over the charging handle, fingers down in front of it and hooked back under it (aimHand turns
  // the fingers here, which point along +x at rest); the forearm runs down to the elbow
  const CHARGE: V3 = [0, 0.014, 0.152];
  const chargeRot = aimHand(palm, leftSk.Y, [0, 0, 1], [0, -1, 0]);
  const CHARGE_PULL = 0.065; // the charging handle's travel
  const restRot: V3 = [0, 0, 0];
  // The wrist: the gun turns about it (the right hand's wrist, in the gun's space)
  const pivot = new THREE.Vector3(...posedHand('rifleRight').geo.skeleton.at(0, 0, 0)).add(body.position);
  const magPose: Pose = { p: [0.01, 0.09, -0.12], r: [1.381, 0.647, -0.816] }; // muzzle up, the well turned to the left towards the hand
  const rackPose: Pose = { p: [-0.06, 0.15, -0.3], r: [0.35, 0.6, 0.5] }; // rolled the other way: the back of the receiver in view
  const chargeFore = fromView(rackPose, [-0.3, -0.85, 0.45]);
  const POUCH = fromViewPoint(turnedAbout(magPose, pivot), [-0.42, -0.42, 0.12], body.position.y); // on the vest, below the view
  const plan: ReloadPlan = {
    keys: [
      { t: 0, p: HAND, r: restRot },
      { t: 0.035, p: add3(HAND, [-0.03, -0.05, 0.02]), r: restRot }, // lets go
      { t: 0.13, p: [-0.18, -0.38, -0.05], r: pouchRot }, // down out of view
      { t: 0.25, p: POUCH, r: pouchRot },
      { t: 0.33, p: POUCH, r: pouchRot }, // a new magazine from the vest
      { t: 0.46, p: add3(MAG_GRIP, [-0.02, -0.18, 0.02]), r: gripRot },
      { t: 0.53, p: add3(MAG_GRIP, [0, -0.07, -0.008]), r: gripRot }, // lined up under the well
      { t: 0.585, p: add3(MAG_GRIP, [0, -0.03, -0.004]), r: gripRot },
      { t: 0.625, p: add3(MAG_GRIP, [0, 0.005, 0]), r: gripRot }, // pushed home
      { t: 0.645, p: MAG_GRIP, r: gripRot }, // seated
      { t: 0.69, p: MAG_GRIP, r: gripRot },
      { t: 0.755, p: add3(CHARGE, [-0.02, 0.03, -0.03]), r: chargeRot, f: chargeFore }, // over the top
      { t: 0.78, p: CHARGE, r: chargeRot, f: chargeFore }, // hooked
      { t: 0.835, p: add3(CHARGE, [0, 0, CHARGE_PULL]), r: chargeRot, f: chargeFore }, // pulled back
      { t: 0.86, p: add3(CHARGE, [-0.004, 0.006, CHARGE_PULL + 0.006]), r: chargeRot, f: chargeFore }, // let go
      { t: 0.9, p: add3(CHARGE, [-0.06, -0.04, 0.03]), r: chargeRot, f: chargeFore },
      { t: 0.95, p: add3(HAND, [-0.025, -0.01, 0.07]), r: restRot }, // along the handguard
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 9,
    seated: 0.69,
    oldMag: null,
    drop: 0.19,
    dropVel: [0, 0, 0],
    thrown: [-3, 0.6, 0.2],
    newMag: [0.33, 0.645],
    pull: { key: 12, span: [0.78, 0.86], max: CHARGE_PULL },
    gunKeys: [
      { t: 0, ...REST },
      { t: 0.08, p: [-0.02, 0, 0.01], r: [0.5, 0.55, -0.5] }, // muzzle up and left, its right side to you: the magazine release
      { t: 0.165, p: [-0.02, 0.01, 0.01], r: [0.57, 0.58, -0.58] },
      { t: 0.21, ...magPose }, // flicked right
      { t: 0.46, p: [-0.065, 0.115, -0.065], r: [0.9, 0.33, -0.95] },
      { t: 0.62, p: [-0.065, 0.115, -0.065], r: [0.88, 0.35, -0.9] },
      { t: 0.665, p: [-0.06, 0.112, -0.065], r: [0.86, 0.35, -0.88] },
      { t: 0.735, ...rackPose },
      { t: 0.86, ...rackPose },
      { t: 0.9, p: [-0.05, 0.13, -0.26], r: [0.3, 0.55, 0.45] },
      { t: 1, ...REST },
    ],
    slam: 0.875, // the bolt slams forward
    shapes: [[0.02, 0.2, 1], [0.86, 0.94, 1]], // open as it lets go
    heft: {
      freq: 3.2,
      damping: 0.55,
      hits: [
        { t: 0.645, p: [0.25, 0.08, 0], r: [0.6, 0, -0.8] }, // the magazine seats
        { t: 0.875, p: [0, -0.12, -0.1], r: [-0.8, 0, 0] }, // the bolt slams home
      ],
    },
  };

  return finish({
    id: 'rifle',
    group: g,
    body,
    // Held as close as the pistol, so the hands are the same size in both views
    hip: new THREE.Vector3(0.145, -0.116, -0.32),
    ads: new THREE.Vector3(0, 0, -0.26),
    mag,
    dropMag,
    dropRound: null,
    hand,
    handShapes: [handGrip, handOpen],
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller,
    bolt: { part: boltPart, front: -0.035, rear: 0.0205 },
    cycle: 0.07,
    action: null,
    lockBack: 0.032,
    eject,
    ejectDir: new THREE.Vector3(1, 0.3, -0.1).normalize(),
    muzzle,
    flash,
    reticle: dot,
    kick: 1,
    pivot,
    rightArm: null,
    plan,
  });
}

const PISTOL_LOCK = PISTOL_SLIDE.lock; // how far back the slide locks when the magazine is empty
const PISTOL_TRAVEL = PISTOL_SLIDE.travel; // the slide's full travel, as far as the hand pulls it
const PISTOL_REAR = PISTOL_SLIDE.rear; // the slide's back face
const PISTOL_NOSE = PISTOL_SLIDE.nose; // ... and its front
const BARREL_Y = -0.0195; // the bore's height

/** Hammer-fired pistol with iron sights, held in both hands. */
function buildPistol(mats: Materials): GunModel {
  const { metal, steel, dark } = mats;
  const g = new THREE.Group();
  const b = new PartBuilder();
  const rake = PISTOL_MAG.rake; // the grip leans back

  // Slide: square, with wide chamfers along its top, deep serrations at the back, the ejection port
  // cut through on the right and across the top (the barrel's hood shows in it), the extractor
  // behind it and the sights (top at y = -0.0075). The barrel's threaded tip sticks out of its
  // front, high in the slide, over the guide rod's hole. On its back face: the hammer's channel
  // and the firing pin. It moves back with every shot, locks back when empty and is racked on a
  // reload.
  const slide = new THREE.Group();
  const sl = new PartBuilder();
  const SW = PISTOL_SLIDE.halfWidth; // half its width
  const slideX: P2[] = [[-SW, -0.0335], [SW, -0.0335], [SW, -0.0155], [0.0072, -0.0075, 0.001], [-0.0072, -0.0075, 0.001], [-SW, -0.0155]];
  const PORT0 = -0.044, PORT1 = -0.008; // the ejection port's front and back
  // Its body in three square-ended lengths, the port's between the others; thin pieces at the
  // nose and the back face round the slide's own ends. The chamfers' edges stay crisp (they meet
  // the sides at 39°, so the default would smooth them, unevenly from one end of a length to the
  // other, and each length would shade differently).
  const crisp = 0.55;
  sl.add(along(slideX, PISTOL_NOSE, PISTOL_NOSE + 0.003, { bevel: 0.0012, crease: crisp }), metal, ORIGIN);
  sl.add(along(slideX, PISTOL_REAR - 0.003, PISTOL_REAR, { bevel: 0.0012, crease: crisp }), metal, ORIGIN);
  sl.add(along(slideX, PISTOL_NOSE + 0.0015, PORT0, { bevel: 0, crease: crisp }), metal, ORIGIN);
  sl.add(along(slideX, PORT1, PISTOL_REAR - 0.0015, { bevel: 0, crease: crisp }), metal, ORIGIN);
  // Along the port only its left wall, its floor and the bottom of its right wall are left, and
  // the top as far as the middle; dark inside, under the hood
  const portX: P2[] = [[-SW, -0.0335], [SW, -0.0335], [SW, -0.0235], [SW - 0.0025, -0.0235], [SW - 0.0025, -0.031], [-SW + 0.0025, -0.031], [-SW + 0.0025, -0.0155], [-0.0062, -0.0101], [0.0005, -0.0101], [0.0005, -0.0075], [-0.0072, -0.0075, 0.001], [-SW, -0.0155]];
  sl.add(along(portX, PORT0, PORT1, { bevel: 0, crease: crisp }), metal, ORIGIN);
  sl.add(box(2 * SW - 0.005, 0.0105, PORT1 - PORT0), dark, [0, -0.0258, (PORT0 + PORT1) / 2]);
  for (let i = 0; i < 8; i++) sl.add(rbox(2 * SW + 0.0008, 0.016, 0.0022, 0.0005), dark, [0, -0.0245, 0.0215 + i * 0.0045]);
  sl.add(rbox(0.0012, 0.0026, 0.016, 0.0005), steel, [SW + 0.0004, -0.0155, 0.0005]); // extractor
  sl.add(cylX(0.0007, 0.001, 8), dark, [SW + 0.0009, -0.0155, 0.0055]); // ... its pin
  sl.add(new THREE.CircleGeometry(0.0069, 20).rotateY(Math.PI), dark, [0, BARREL_Y, PISTOL_NOSE - 0.0001]); // round the barrel
  sl.add(new THREE.CircleGeometry(0.0031, 16).rotateY(Math.PI), dark, [0, -0.0293, PISTOL_NOSE - 0.0001]); // the guide rod's hole
  sl.add(rbox(0.0095, 0.0115, 0.0012, 0.0003), dark, [0, -0.0283, PISTOL_REAR]); // the hammer's channel
  sl.add(new THREE.CircleGeometry(0.0013, 12), dark, [0, BARREL_Y, PISTOL_REAR + 0.0001]); // firing pin
  sl.add(rbox(0.0045, 0.0035, 0.0015, 0.0005), dark, [-SW - 0.0001, -0.0315, -0.012]); // the slide stop's notch
  // Iron sights: the tops of the rear notch and the front post sit on the sight line (y = 0).
  // White dots either side of the notch frame the bright front post.
  sl.add(rbox(0.0085, 0.0085, 0.007, 0.001), metal, [-0.0072, -0.00425, 0.051]);
  sl.add(rbox(0.0085, 0.0085, 0.007, 0.001), metal, [0.0072, -0.00425, 0.051]);
  sl.add(rbox(0.024, 0.003, 0.022, 0.0008), metal, [0, -0.0075, 0.0445]); // its long base
  sl.add(new THREE.CircleGeometry(0.0011, 12), sightDotMat, [-0.0072, -0.0034, 0.0546]);
  sl.add(new THREE.CircleGeometry(0.0011, 12), sightDotMat, [0.0072, -0.0034, 0.0546]);
  sl.add(box(0.0035, 0.0085, 0.006), frontPostMat, [0, -0.00425, PISTOL_NOSE + 0.005]); // bright so it is easy to find
  sl.add(rbox(0.0062, 0.0018, 0.009, 0.0004), metal, [0, -0.0066, PISTOL_NOSE + 0.005]); // ... on its dovetail
  bake(sl, slide);
  g.add(slide);
  // The barrel: its hood shows in the ejection port, and its threaded tip, its crown chamfered,
  // sticks out of the slide.
  // It goes back with the slide for its first few millimetres, then tips its breech down to
  // unlock (it turns about the slide's front, where its own origin is).
  const barrel = new THREE.Group();
  barrel.position.set(0, BARREL_Y, PISTOL_NOSE);
  const bb = new PartBuilder();
  bb.add(rbox(0.0125, 0.012, 0.04, 0.001), steel, [0, 0.005, 0.0885]); // hood and chamber, flush under the slide's top
  bb.add(cylZ(0.0062, 0.1), steel, [0, 0, 0.05]);
  bb.add(lathe([[-0.0161, 0.0045], [-0.0161, 0.0057], [-0.0155, 0.0064], [0, 0.0064], [0, 0.0045], [-0.0161, 0.0045]], 20), steel, ORIGIN); // thread, crown and bore
  for (let i = 0; i < 5; i++) bb.add(cylZ(0.0065, 0.0006), dark, [0, 0, -0.0025 - i * 0.0026]);
  bb.add(new THREE.CircleGeometry(0.0046, 16).rotateY(Math.PI), dark, [0, 0, -0.004]); // deep in the bore
  bake(bb, barrel);
  g.add(barrel);
  // Frame: the dust cover with a groove along each side and cross slots under it, the guide rod
  // under the barrel, the trigger guard cut through with the magazine release's paddle at its
  // back, the grip with stippled sides, pyramid checkering down the back strap and a notch either
  // side of its foot showing the magazine, the trigger, the pins and the levers
  b.add(side(PISTOL_FRAME, 0.027, { bevel: 0.002, holes: [PISTOL_GUARD] }), dark, ORIGIN);
  b.add(rbox(0.0278, 0.0015, 0.052, 0.0005), mats.gripDark, [0, -0.0405, -0.086]); // side grooves
  for (let i = 0; i < 4; i++) b.add(rbox(0.0278, 0.0032, 0.0042, 0.0006), mats.gripDark, [0, -0.0458, -0.1047 + i * 0.0087]); // cross slots
  b.add(side(PISTOL_PANELS, PISTOL_PANELS_W, { bevel: 0.0015 }), mats.gripDark, ORIGIN);
  b.add(side([[0.0512, -0.068], [0.0533, -0.0812], [0.0606, -0.1058], [0.0658, -0.121], [0.06, -0.121], [0.048, -0.068]], 0.02, { bevel: 0.0008 }), mats.gripDark, ORIGIN); // back strap
  backStrapCheckering(b, dark);
  b.add(cylZ(0.0021, 0.06, 10), steel, [0, -0.0293, PISTOL_NOSE + 0.0292]); // guide rod (it shows when the slide is back)
  b.add(side([[-0.013, -0.0732], [0.0035, -0.0738], [0.0048, -0.0768, 0.0012], [-0.013, -0.0768, 0.0012]], 0.0296, { bevel: 0.0006 }), metal, ORIGIN); // magazine release
  for (const [z, y] of [[-0.017, -0.0445], [0, -0.0445], [0.0595, -0.0405], [-0.034, -0.0405]]) b.add(cylX(0.0016, 0.0277, 10), steel, [0, y, z]); // pins
  b.add(side([[0.0315, -0.1286], [0.0315, -0.1245, 0.004], [0.0455, -0.1245, 0.004], [0.0455, -0.1286]], 0.0276), steel, ORIGIN); // the notch: the magazine shows
  b.add(side([[-0.0215, -0.0485], [-0.0135, -0.0485], [-0.0145, -0.058, 0.004], [-0.0195, -0.069, 0.003], [-0.0238, -0.0713, 0.0012], [-0.0256, -0.0698, 0.001], [-0.0208, -0.0595, 0.006]], 0.006, { bevel: 0.0008 }), steel, ORIGIN); // trigger
  b.add(rbox(0.0025, 0.0045, 0.012, 0.001), steel, [-0.0144, -0.0415, -0.054]); // takedown lever
  b.add(rbox(0.003, 0.0055, 0.028, 0.0015), steel, [-0.0147, -0.0402, 0.038], [0.11, 0, 0]); // control lever at the back
  for (let i = 0; i < 3; i++) b.add(rbox(0.0006, 0.0048, 0.0008, 0.0002), dark, [-0.0163, -0.0402 - (0.044 + i * 0.003 - 0.038) * 0.11, 0.044 + i * 0.003], [0.11, 0, 0]); // ... ridged
  b.add(new THREE.CircleGeometry(0.001, 12).rotateY(-Math.PI / 2), indicatorMat, [-0.0136, -0.0362, 0.051]); // red: ready to fire
  // The hammer, behind the slide: the slide rocks it back as it recoils and passes over it
  const hammer = new THREE.Group();
  hammer.position.set(0, -0.037, 0.062);
  const hb = new PartBuilder();
  hb.add(rbox(0.0085, 0.024, 0.0065, 0.0015), steel, [0, 0.012, 0]);
  hb.add(cylX(0.0034, 0.0092, 12), steel, ORIGIN); // its pivot
  hb.add(rbox(0.0095, 0.005, 0.0075, 0.0018), steel, [0, 0.0215, 0.0015]); // spur
  for (let i = 0; i < 3; i++) hb.add(rbox(0.0096, 0.0006, 0.0006, 0.0002), dark, [0, 0.02 + i * 0.0015, 0.0053]); // ... grooved
  bake(hb, hammer);
  g.add(hammer);
  // The slide stop on the left: it turns about its pin at the front, so its thumb piece rises as
  // it catches the slide when the magazine runs empty
  const stop = new THREE.Group();
  stop.position.set(-0.0152, -0.0405, -0.034);
  const sb = new PartBuilder();
  sb.add(rbox(0.003, 0.0055, 0.03, 0.0012), steel, [0, 0, 0.015]);
  sb.add(rbox(0.0034, 0.0075, 0.009, 0.0015), steel, [-0.0002, -0.001, 0.026]); // thumb piece
  for (let i = 0; i < 3; i++) sb.add(rbox(0.0006, 0.0062, 0.0008, 0.0002), dark, [-0.002, -0.001, 0.0232 + i * 0.0028]); // ... ridged
  sb.add(cylX(0.0028, 0.0034), steel, [0, -0.0005, 0]); // pin
  bake(sb, stop);
  g.add(stop);

  // Two-handed grip: right hand round the grip, the index finger on the trigger; the left hand
  // wraps over its fingers, both thumbs forward along the left side of the frame
  // (its forearm is apart from the gun, so the reload turns the gun at the wrist)
  const rightWrist = gloveHand(b, mats, posedHand('pistolRight'));
  const rightElbow: V3 = [0.12, -0.33, 0.42];
  const rightArm = armMesh(mats);
  const rightFore = new THREE.Vector3(...rightElbow).sub(new THREE.Vector3(...rightWrist));
  rightArm.group.position.set(...rightWrist); // at rest; Weapon.placeRightArm lays it from here on
  rightArm.group.quaternion.setFromUnitVectors(Y_AXIS, rightFore.clone().normalize());
  rightArm.sleeve.scale.y = rightFore.length() - CUFF;
  g.add(rightArm.group);
  bake(b, g);

  // The left hand. It lets go to reload and changes its shape as it goes: open, holding the new
  // magazine by its foot, pushing it home with the palm, over the slide to rack it (handPoses.ts)
  const HAND: V3 = [-0.024, -0.114, 0.04];
  const elbow: V3 = [-0.16, -0.33, 0.42];
  const left = posedHand('pistolLeft');
  const lh = new PartBuilder();
  const wrist = gloveHand(lh, mats, left);
  const handGrip = handGroup(lh, HAND);
  handGrip.position.set(0, 0, 0);
  const SHAPES = ['pistolOpen', 'pistolMag', 'pistolSeat', 'pistolRack'] as const;
  const OPEN = 1, HOLD = 2, PUSH = 3, RACK = 4; // their places in handShapes
  const handShapes = [handGrip, ...SHAPES.map((id) => handShape(mats, id, left, HAND))];
  const hand = new THREE.Group();
  hand.position.set(...HAND);
  hand.add(...handShapes);
  const arm = armMesh(mats);
  g.add(hand, arm.group);

  const mag = new THREE.Group();
  mag.position.set(...PISTOL_MAG.at);
  mag.rotation.x = PISTOL_MAG.rake;
  const mb = new PartBuilder();
  // Steel, its foot cut level with the grip's; feed lips at the top holding the top round (brass
  // case, copper bullet, pointing forward), witness holes down its back; the base plate is the
  // bottom of the grip, a lip proud at the front
  mb.add(side(PISTOL_MAG.body, 2 * PISTOL_MAG.halfWidth, { bevel: 0.0015 }), steel, ORIGIN);
  mb.add(rbox(0.0285, 0.0034, 0.051, 0.0012), dark, [0, -0.0526, -0.0005], [-rake, 0, 0]);
  for (const x of [-0.0095, 0.0095]) mb.add(rbox(0.0025, 0.004, 0.024, 0.0008), steel, [x, 0.041, 0.003]); // feed lips
  for (let i = 0; i < 5; i++) mb.add(new THREE.CircleGeometry(0.0011, 10), dark, [0, 0.028 - i * 0.014, 0.0171]); // witness holes
  bake(mb, mag);
  const round = new THREE.Group();
  round.name = 'round';
  const rb = new PartBuilder();
  rb.add(lathe([[-0.0066, 0], [-0.0066, 0.0048], [0.0113, 0.0049], [0.0116, 0.0041], [0.0121, 0.0041], [0.0122, 0.0049], [0.0126, 0.0049], [0.0126, 0]], 14), mats.brass, [0.0025, 0.0435, 0]);
  rb.add(lathe([[-0.0165, 0], [-0.0163, 0.0014], [-0.0145, 0.0033], [-0.0115, 0.0043], [-0.0066, 0.0045], [-0.0066, 0]], 14, true), mats.copper, [0.0025, 0.0435, 0]);
  bake(rb, round);
  mag.add(round);
  const dropMag = mag.clone();
  const dropRound = dropMag.getObjectByName('round') ?? null;
  dropMag.visible = false;
  g.add(mag, dropMag);

  const eject = new THREE.Object3D();
  eject.position.set(0.0155, -0.018, -0.026);
  eject.rotation.x = -Math.PI / 2;
  g.add(eject);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, BARREL_Y, PISTOL_NOSE - 0.0165);
  g.add(muzzle);
  const flash = new MuzzleFlash(0.28);
  muzzle.add(flash.group);

  // Reload (as in a modern shooter's first-person reload): the gun turns in the right hand at the
  // wrist, muzzle up and a little right, its left side to you and the magazine well turned down
  // towards the left hand, and the thumb drops the magazine. The left hand lets go (open) and
  // drops out of view to the vest, comes back holding a new magazine by its foot, the index finger
  // up its front, lines it up under the well and pushes it in, then home with the heel of the
  // palm. From empty the wrist then rolls the gun the other way, muzzle up and left with the top of
  // the slide towards you, and the left hand comes over the top: the whole hand round the back of
  // the slide, palm on top, fingers round its right side. It drags the slide to the end of its
  // travel and lets go (opening), so the slide flies forward and chambers a round, and the hand
  // comes back to the grip. The gun has weight: it overshoots and settles after each turn, and
  // jolts as the magazine seats and as the slide slams home.
  const leftSk = left.geo.skeleton;
  const palm: V3 = [-leftSk.Z[0], -leftSk.Z[1], -leftSk.Z[2]], fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const at = (id: HandId, by?: V3) => heldAs(id, left, HAND, by);
  // Along the magazine (up into the grip), in the gun's space
  const up: V3 = [0, Math.cos(rake), Math.sin(rake)];
  const upMag = (d: number, more: V3 = [0, 0, 0]): V3 => [up[0] * d + more[0], up[1] * d + more[1], up[2] * d + more[2]];
  const PULL = PISTOL_TRAVEL - PISTOL_LOCK; // how far the hand drags the slide
  // The wrist: the gun turns about it (the right hand's wrist, in the gun's space)
  const pivot = new THREE.Vector3(...posedHand('pistolRight').geo.skeleton.at(0, 0, 0));
  // Tipped up and canted right, muzzle up and away, the top of the slide up and to the right: the
  // magazine well faces down and left, towards the left hand
  const dropPose: Pose = { p: [0.0, 0.05, -0.07], r: facing([0.15, 0.5, -0.85], [0.55, 0.7, 0.45]) };
  const magPose: Pose = { p: [-0.01, 0.065, -0.08], r: facing([0.15, 0.6, -0.78], [0.62, 0.6, 0.5]) };
  const seatPose: Pose = { p: [-0.005, 0.07, -0.08], r: facing([0.18, 0.62, -0.76], [0.6, 0.6, 0.5]) }; // pushed up by the magazine
  // Muzzle up and left, the top of the slide towards you, for the hand to come over it
  const rackPose: Pose = { p: [-0.04, 0.05, -0.09], r: facing([-0.45, 0.74, -0.5], [0.39, 0.66, 0.64]) };
  const backPose: Pose = { p: [-0.03, 0.03, -0.06], r: facing([-0.3, 0.55, -0.78], [0.3, 0.8, 0.5]) };
  const rackFore = fromView(rackPose, [-0.5, -0.8, 0.3]); // the left forearm, down to the elbow
  const insertFore = fromView(magPose, [-0.35, -0.85, 0.4]);
  const POUCH = fromViewPoint(turnedAbout(magPose, pivot), [-0.3, -0.42, 0.1], 0); // on the vest, below the view
  const awayRot = aimHand(palm, fore, [0.5, 0.6, -0.4], [-0.5, -0.7, 0.5]);
  const pouchRot = aimHand(palm, fore, [0.3, 0.6, -0.5], [-0.3, -0.8, 0.5]);
  const restRot: V3 = [0, 0, 0];
  const held = at('pistolMag'); // the new magazine seated, in the hand
  const lined = at('pistolMag', upMag(-0.04, [-0.004, 0, 0])); // lined up under the well, its top in it
  const rack = at('pistolRack'); // round the slide, locked back
  const withFore = (k: Pose & { t: number }, f: V3) => ({ ...k, f });
  const plan: ReloadPlan = {
    keys: [
      { t: 0, p: HAND, r: restRot },
      { t: 0.06, p: add3(HAND, [-0.025, -0.035, 0.02]), r: restRot }, // lets go
      { t: 0.16, p: [-0.1, -0.2, 0.1], r: awayRot },
      { t: 0.24, p: POUCH, r: pouchRot },
      { t: 0.3, p: POUCH, r: pouchRot }, // a new magazine from the vest
      withFore({ t: 0.4, p: add3(lined.p, upMag(-0.07, [-0.03, 0, 0.02])), r: lined.r }, insertFore), // coming up
      withFore({ ...lined, t: 0.46 }, insertFore),
      withFore({ ...at('pistolMag', upMag(-0.012)), t: 0.515 }, insertFore), // in
      withFore({ ...held, t: 0.56 }, insertFore), // home with the heel of the palm
      withFore({ t: 0.6, p: add3(held.p, upMag(-0.025, [-0.02, 0, 0.01])), r: held.r }, insertFore),
      withFore({ ...at('pistolRack', [-0.035, 0.045, 0.025]), t: 0.67 }, rackFore), // reaching over, open
      withFore({ ...rack, t: 0.72 }, rackFore), // the whole hand round it
      withFore({ ...at('pistolRack', [0, 0, PULL]), t: 0.8 }, rackFore), // at the end of its travel
      withFore({ ...at('pistolRack', [-0.006, 0.012, PULL + 0.012]), t: 0.825 }, rackFore), // lets go
      withFore({ ...at('pistolRack', [-0.05, 0.04, PULL + 0.05]), t: 0.87 }, rackFore), // off, back and up
      { t: 0.95, p: add3(HAND, [-0.02, -0.02, 0.03]), r: restRot },
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 8,
    seated: 0.56,
    oldMag: null,
    drop: 0.11,
    dropVel: [0, 0, 0],
    thrown: [-0.25, -0.6, 0.05], // it drops out of the grip, away from the turned well
    newMag: [0.3, 0.56],
    pull: { key: 11, span: [0.72, 0.8], max: PISTOL_TRAVEL },
    gunKeys: [
      { t: 0, ...REST },
      { t: 0.1, ...dropPose }, // the magazine dropped
      { t: 0.2, ...magPose },
      { t: 0.5, ...magPose },
      { t: 0.57, ...seatPose },
      { t: 0.68, ...rackPose }, // rolled over for the slide
      { t: 0.8, ...rackPose },
      { t: 0.87, ...backPose },
      { t: 1, ...REST },
    ],
    slam: 0.82, // the slide flies forward
    shapes: [
      [0.04, 0.2, OPEN], // lets go
      [0.2, 0.535, HOLD], // takes a magazine (out of view) and brings it
      [0.535, 0.62, PUSH], // pushes it home and lets go
      [0.62, 0.705, OPEN], // over the top
      [0.705, 0.81, RACK], // round the slide
      [0.81, 0.96, OPEN], // lets go, and back to the grip
    ],
    heft: {
      freq: 3.6,
      damping: 0.55,
      hits: [
        { t: 0.56, p: [0.12, 0.08, 0], r: [0.5, 0, 0.4] }, // the magazine seats
        { t: 0.82, p: [0, -0.08, -0.06], r: [-0.9, 0, 0] }, // the slide slams home
      ],
    },
  };

  return finish({
    id: 'pistol',
    group: g,
    body: g,
    hip: new THREE.Vector3(0.05, -0.05, -0.2),
    ads: new THREE.Vector3(0, 0, -0.22),
    mag,
    dropMag,
    dropRound,
    hand,
    handShapes,
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller: slide,
    bolt: null,
    cycle: PISTOL_TRAVEL,
    action: { time: 0.09, barrel, stop, hammer },
    lockBack: PISTOL_LOCK,
    eject,
    ejectDir: new THREE.Vector3(0.6, 1, 0.1).normalize(),
    muzzle,
    flash,
    reticle: null, // iron sights
    kick: 2,
    pivot,
    rightArm: {
      arm: rightArm,
      wrist: new THREE.Vector3(...rightWrist),
      fore: rightFore,
      follow: 0.3,
    },
    plan,
  });
}

const frontPostMat = new THREE.MeshBasicMaterial({ color: 0xff8a1a, toneMapped: false });
const sightDotMat = new THREE.MeshBasicMaterial({ color: 0xe6e6dc }); // the rear sight's white dots
const indicatorMat = new THREE.MeshBasicMaterial({ color: 0xc8231e }); // the pistol's red ready-to-fire dot

/**
 * The pistol's back strap: rows of small pyramids standing out of it, square to its surface, from
 * under the swell to near the foot.
 */
function backStrapCheckering(b: PartBuilder, mat: THREE.Material) {
  const strap: [number, number][] = [[0.0502, -0.0616], [0.0532, -0.0812], [0.0606, -0.1058], [0.0674, -0.1255]]; // its surface (z, y), on the strip
  const H = 0.0016; // each pyramid's height
  const pyramid = new THREE.ConeGeometry(0.0024, H, 4).rotateY(Math.PI / 4);
  for (let row = 0; row < 13; row++) {
    const y = -0.0705 - row * 0.0039;
    const k = strap.findIndex((p, i) => i > 0 && y >= p[1]);
    const [z0, y0] = strap[k - 1], [z1, y1] = strap[k];
    const z = z0 + ((y - y0) / (y1 - y0)) * (z1 - z0);
    const len = Math.hypot(z1 - z0, y1 - y0);
    const nz = (y0 - y1) / len, ny = (z1 - z0) / len; // out of the strap: back, and a little up
    const tilt = Math.atan2(nz, ny);
    for (let col = -2; col <= 2; col++) b.add(pyramid.clone(), mat, [col * 0.0038, y + ny * (H / 2 - 0.0003), z + nz * (H / 2 - 0.0003)], [tilt, 0, 0]);
  }
  pyramid.dispose();
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
/** How far back a cycling slide is (0..1) through a shot's cycle `c` (0..1): back fast, home a little slower. */
function slideCycle(c: number) {
  if (c >= 1) return 0;
  if (c < 0.3) return 1 - (1 - c / 0.3) ** 2;
  return 1 - smooth((c - 0.3) / 0.7);
}
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const bump = (x: number, at: number, width: number) => Math.max(0, 1 - Math.abs(x - at) / width);

const HEAVE_REST = 1e-6; // Heave: this close to its keys (m, rad) counts as there
const HEAVE_REST_V2 = 1e-10; // and this slow (its speed squared)
const near = (a: THREE.Vector3, b: THREE.Vector3) => Math.abs(a.x - b.x) < HEAVE_REST && Math.abs(a.y - b.y) < HEAVE_REST && Math.abs(a.z - b.z) < HEAVE_REST;

/** A gun's reload offset and turn carried on a damped spring (Heft), stepped finely enough to be the same at any frame rate. */
class Heave {
  readonly pos = new THREE.Vector3();
  readonly rot = new THREE.Vector3();
  private vp = new THREE.Vector3();
  private vr = new THREE.Vector3();
  private d = new THREE.Vector3();

  reset() {
    this.pos.set(0, 0, 0);
    this.rot.set(0, 0, 0);
    this.vp.set(0, 0, 0);
    this.vr.set(0, 0, 0);
  }

  step(dt: number, toPos: THREE.Vector3, toRot: THREE.Vector3, heft: Heft, hits: Heft['hits']) {
    for (const h of hits) {
      this.vp.add(this.d.set(...h.p));
      this.vr.add(this.d.set(...h.r));
    }
    // At rest on its keys and nothing kicking it: the steps would change nothing
    if (!hits.length && this.pos.equals(toPos) && this.rot.equals(toRot) && this.vp.lengthSq() === 0 && this.vr.lengthSq() === 0) return;
    const w = 2 * Math.PI * heft.freq;
    const n = Math.min(64, Math.max(1, Math.ceil(dt * 480)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.spring(this.pos, this.vp, toPos, w, heft.damping, h);
      this.spring(this.rot, this.vr, toRot, w, heft.damping, h);
    }
    // Settled to within a thousandth of a millimetre (and a millionth of a radian): put it on its
    // keys, so the frames after can skip the steps
    if (near(this.pos, toPos) && near(this.rot, toRot) && this.vp.lengthSq() < HEAVE_REST_V2 && this.vr.lengthSq() < HEAVE_REST_V2) {
      this.pos.copy(toPos);
      this.rot.copy(toRot);
      this.vp.set(0, 0, 0);
      this.vr.set(0, 0, 0);
    }
  }

  /** One step of h seconds: v += (w^2 (to - x) - 2 zeta w v) h, then x += v h. */
  private spring(x: THREE.Vector3, v: THREE.Vector3, to: THREE.Vector3, w: number, damping: number, h: number) {
    this.d.subVectors(to, x).multiplyScalar(w * w).addScaledVector(v, -2 * damping * w);
    v.addScaledVector(this.d, h);
    x.addScaledVector(v, h);
  }
}

/**
 * Draws `scene` once with every part showing but those in `hide`, clipped to nothing (a zero-size
 * scissor), so the screen doesn't change. three.js compiles a shader when it is first needed and
 * finishes setting it up (checks it, reads its settings) the first time it draws with it.
 */
function drawClipped(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, hide: THREE.Object3D[] = []) {
  const was = new Map<THREE.Object3D, boolean>();
  scene.traverse((o) => {
    was.set(o, o.visible);
    o.visible = !hide.includes(o);
  });
  const size = renderer.getSize(new THREE.Vector2());
  renderer.setScissorTest(true);
  renderer.setScissor(0, 0, 0, 0);
  renderer.render(scene, camera);
  renderer.setScissor(0, 0, size.x, size.y);
  renderer.setScissorTest(false);
  for (const [o, v] of was) o.visible = v;
}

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
  private nade: GrenadeView;
  private nadeOut = false; // the grenade is in hand instead of the gun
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
  private heldAt = new Heave(); // where a gun with heft is, following its reload's gun keys
  private flying: { gun: GunModel; pos: THREE.Vector3; quat: THREE.Quaternion; vel: THREE.Vector3; s: number } | null = null; // an old magazine flicked out
  private m3 = new THREE.Matrix4();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private shotT = Infinity; // seconds since the last shot
  private qArm = new THREE.Quaternion();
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
      brass: withSurface(std({ color: 0xc9a04a, roughness: 0.3, metalness: 0.85 }), 'steel', 0.15),
      copper: withSurface(std({ color: 0xb06a3c, roughness: 0.32, metalness: 0.8 }), 'steel', 0.15),
      glove: withSurface(std({ color: 0x3e352a, roughness: 0.92 }), 'fabric', 0.6),
      gloveGuard: withSurface(std({ color: 0x262421, roughness: 0.62 }), 'polymer', 0.35),
      gloveTrim: withSurface(std({ color: 0x4a3f31, roughness: 0.97 }), 'fabric', 0.9),
      sleeve: withSurface(std({ color: 0x555b3b, roughness: 0.95 }), 'fabric', 0.6),
    };
    this.guns = { rifle: buildRifle(materials), pistol: buildPistol(materials) };
    for (const g of Object.values(this.guns)) {
      g.group.visible = false;
      this.root.add(g.group);
      this.pose(g, null, false);
    }
    this.nade = new GrenadeView(materials);
    this.nade.group.visible = false;
    this.root.add(this.nade.group);
    this.gun = this.guns.rifle;
    this.gun.group.visible = true;
    this.gun.muzzle.add(this.flashLight);
    this.root.position.copy(this.gun.hip);
  }

  /**
   * Draws every part once while the match loads, clipped to nothing, in both lightings it's seen
   * in: a gun out, whose flash light shows, and a grenade out, with the guns and that light hidden.
   * Each shader is then compiled and set up before the first shot or grenade: only compiling them
   * (renderer.compile) still left your first shot ~9 ms of setting up the flame's.
   */
  warmUp(renderer: THREE.WebGLRenderer) {
    drawClipped(renderer, this.scene, this.camera);
    drawClipped(renderer, this.scene, this.camera, Object.values(this.guns).map((g) => g.group));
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
    this.shotT = Infinity;
    this.flashLightT = 0;
    this.lastReload = null;
    this.heldAt.reset();
    this.flying = null;
  }

  fire() {
    this.kick = 1;
    this.shotT = 0;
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
    if (this.nadeOut) {
      this.nade.probes().forEach((o, i) => this.viewToWorld(o.getWorldPosition(this.probes[i]), cam));
      return this.probes;
    }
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

  /** The grenade in the hand, in world space where it shows on screen (where a throw starts). */
  getGrenadeWorld(cam: THREE.PerspectiveCamera, out = new THREE.Vector3()) {
    this.scene.updateMatrixWorld();
    return this.viewToWorld(this.nade.grenade.getWorldPosition(out), cam);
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
    curve(keys, rl.keyPos, r, rl.plan.heft !== null, pos);
    quat.slerpQuaternions(rl.keyQuat[i], rl.keyQuat[i + 1], u);
    fore?.lerpVectors(rl.keyFore[i], rl.keyFore[i + 1], u).normalize();
  }

  /** Lays the right forearm from its wrist, taking only part of the reload's turn `rot` of the gun. */
  private placeRightArm(ra: RightArm, rot: THREE.Vector3) {
    const back = this.q.setFromEuler(this.e.set(rot.x, rot.y, rot.z)).invert();
    const turn = this.qArm.identity().slerp(back, 1 - ra.follow);
    const len = ra.fore.length();
    ra.arm.group.position.copy(ra.wrist);
    ra.arm.group.quaternion.setFromUnitVectors(Y_AXIS, this.v2.copy(ra.fore).divideScalar(len).applyQuaternion(turn));
    ra.arm.sleeve.scale.set(1, Math.max(0.01, len - CUFF), 1);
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
    // Its shape: gripping the gun, or open, holding a magazine, on the slide... (the shapes share
    // the wrist, so one is swapped for another in place)
    let shape = 0;
    if (r !== null) for (const [a, b, k] of plan.shapes) if (r >= a && r < b) shape = k;
    gun.handShapes.forEach((h, k) => (h.visible = k === shape));
    const start = this.v.copy(gun.wrist).applyQuaternion(hand.quaternion).add(hand.position);
    const len = gun.forearm.length();
    gun.arm.group.position.copy(start);
    gun.arm.group.quaternion.setFromUnitVectors(Y_AXIS, fore);
    gun.arm.sleeve.scale.set(1, Math.max(0.01, len - CUFF), 1);

    // The magazine in the gun or in the hand, and the old one falling away
    gun.magRest.decompose(mag.position, mag.quaternion, mag.scale);
    mag.visible = true;
    dropMag.visible = false;
    if (gun.dropRound) gun.dropRound.visible = rl !== gun; // from empty, the old magazine is empty
    if (r !== null) {
      this.m.compose(hand.position, hand.quaternion, this.one);
      const holding = (plan.oldMag && r >= plan.oldMag[0] && r < plan.drop) || (r >= plan.newMag[0] && r < plan.newMag[1]);
      if (holding) this.magInHand(gun, mag, this.m);
      else if (r >= plan.drop && r < plan.newMag[0]) mag.visible = false;
      if (r >= plan.drop && !plan.thrown) {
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
    const act = gun.action;
    const cycled = act ? (this.shotT < act.time ? gun.cycle * slideCycle(this.shotT / act.time) : 0) : gun.cycle * Math.min(1, this.kick * 1.3);
    const back = Math.max(cycled, locked, pulled);
    if (act) {
      // The barrel rides back locked to the slide for 3 mm, then its breech drops; the slide stop
      // is up while the slide is locked back
      act.barrel.position.z = PISTOL_NOSE + Math.min(back, 0.003);
      act.barrel.rotation.x = 0.035 * smooth((back - 0.003) / 0.006);
      act.stop.rotation.x = locked > 0 && back >= locked - 1e-4 ? -0.09 : 0;
      act.hammer.rotation.x = 1.4 * smooth(back / 0.018); // pushed back, then ridden over
    }
    if (gun.bolt) {
      gun.puller.position.z = pulled; // the charging handle stays home when the bolt cycles or locks
      const { part, front, rear } = gun.bolt;
      part.position.z = front + back;
      part.scale.z = Math.max(1e-4, (rear - part.position.z) / BOLT_LEN);
      part.visible = part.position.z < rear;
    } else gun.puller.position.z = back;

    // The whole gun: turned to show the magazine well, then the charging handle or slide (from
    // empty only). Without heft (the spring and its hits: see update), a small jolt
    // as the magazine seats and as the bolt or slide slams home.
    const pos = new THREE.Vector3();
    const rot = new THREE.Vector3();
    if (r !== null) {
      const flow = plan.heft !== null;
      curve(plan.gunKeys, rl.gunPos, r, flow, pos);
      curve(plan.gunKeys, rl.gunRot, r, flow, rot);
      if (!flow) {
        const jolt = bump(r, plan.newMag[1] - 0.03, 0.03) + (plan.slam === null ? 0 : bump(r, plan.slam, 0.025));
        pos.y -= 0.006 * jolt;
        rot.x -= 0.04 * jolt;
      }
    }
    return { pos, rot };
  }

  /**
   * The old magazine flicked out of the gun (ReloadPlan.thrown) flies free: it's followed in the
   * space the gun is held in, so the gun turning on doesn't carry it along. `reload`: how far the
   * reload moves and turns the gun this frame.
   */
  private throwMag(gun: GunModel, plan: ReloadPlan, dropped: boolean, dt: number, reload: { pos: THREE.Vector3; rot: THREE.Vector3 }) {
    const throwing = dropped && !!plan.thrown;
    if (!throwing && this.flying?.gun !== gun) return; // nothing in the air (most frames)
    gun.body.updateMatrix();
    // The gun's body in the held space: the reload's offset and turn, then the body in its gun
    const held = this.m3.compose(reload.pos, this.q.setFromEuler(this.e.set(reload.rot.x, reload.rot.y, reload.rot.z)), this.one).multiply(gun.body.matrix);
    if (throwing && plan.thrown) {
      const m = this.m.multiplyMatrices(held, gun.magRest);
      const pos = new THREE.Vector3(), quat = new THREE.Quaternion();
      m.decompose(pos, quat, this.v);
      this.flying = { gun, pos, quat, vel: new THREE.Vector3(...plan.thrown), s: 0 };
    }
    const fly = this.flying;
    if (!fly || fly.gun !== gun) return;
    fly.s += dt;
    if (fly.s > 0.6) {
      this.flying = null;
      return;
    }
    const s = fly.s;
    const at = this.v.copy(fly.pos).addScaledVector(fly.vel, s);
    at.y -= 6 * s * s; // falls (in view space: a short moment)
    const turn = this.q.copy(fly.quat).multiply(this.q2.setFromEuler(this.e.set(-5 * s, 0, 3 * s)));
    this.m2.compose(at, turn, this.one);
    this.m.copy(held).invert().multiply(this.m2).decompose(gun.dropMag.position, gun.dropMag.quaternion, gun.dropMag.scale);
    gun.dropMag.visible = true;
  }

  update(dt: number, f: WeaponFrame) {
    const gun = this.gun;
    // The grenade in hand, or the gun
    this.nadeOut = f.grenade !== null;
    gun.group.visible = !this.nadeOut;
    this.nade.group.visible = this.nadeOut;
    if (f.grenade) this.nade.pose(f.grenade);
    // A red dot is only seen when looking through the sight
    if (gun.reticle) gun.reticle.visible = f.ads > SIGHTS_UP;
    // Kick recovery
    this.kick *= Math.exp(-dt * 20);
    this.shotT += dt;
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

    // After a switch the gun comes up from below the screen, fast at first then settling
    const lower = Math.pow(1 - Math.min(1, Math.max(0, f.draw)), 3);

    if (f.grenade) {
      // The grenade hands carry their own poses; the whole view still bobs, sways, comes up and
      // cants with a lean (it is held close, so a wall in front doesn't push it back)
      this.root.position.set(
        GRENADE_HIP.x + bx + this.sway.x + this.sprintT * -0.05,
        GRENADE_HIP.y + by + this.sway.y - this.landDip * 0.03 - this.sprintT * 0.04 - lower * 0.25,
        GRENADE_HIP.z,
      );
      this.root.rotation.set(
        SPRINT_ROT.x * this.sprintT * 0.6 - lower * 0.6,
        SPRINT_ROT.y * this.sprintT * 0.4 + this.sway.x * 1.5,
        SPRINT_ROT.z * this.sprintT * 0.5 - f.lean * LEAN_CANT,
      );
      return;
    }

    // Reload
    const r = f.reload === null ? null : Math.min(1, Math.max(0, f.reload));
    const rl = f.reloadEmpty ? gun : gun.tactical;
    const drop = rl.plan.drop;
    const was = this.lastReload;
    const dropped = r !== null && was !== null && was < drop && r >= drop;
    if (dropped) this.droppedMag = gun.id;
    this.lastReload = r;
    const reload = this.pose(gun, r, f.empty, rl, f.reloadTime);
    if (gun.plan.heft) {
      // A gun with weight follows its keys on a spring, kicked as the magazine seats and the bolt
      // catch is hit
      const hits = r !== null && was !== null ? (rl.plan.heft?.hits ?? []).filter((h) => was < h.t && r >= h.t) : [];
      this.heldAt.step(dt, reload.pos, reload.rot, gun.plan.heft, hits);
      reload.pos.copy(this.heldAt.pos);
      reload.rot.copy(this.heldAt.rot);
    }
    // Turned at the wrist: moved so the wrist stays where the reload's keys put it
    if (gun.pivot) reload.pos.add(this.v.copy(gun.pivot).negate().applyEuler(this.e.set(reload.rot.x, reload.rot.y, reload.rot.z)).add(gun.pivot));
    if (gun.rightArm) this.placeRightArm(gun.rightArm, reload.rot);
    this.throwMag(gun, rl.plan, dropped, dt, reload);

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
