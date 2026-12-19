// First-person weapon viewmodels (rendered in their own scene so they never clip into walls).
import * as THREE from 'three';
import { GRENADE, shellStages, shellStepAt, type ShellStage, type ThrowStyle, type WeaponId } from '../../shared/constants';
import { MuzzleFlash } from './muzzleFlash';
import { BOLT, BOLT_LEN, buildRifleParts, RIFLE_EJECT, RIFLE_MUZZLE, RIFLE_SIGHT_Z, rifleMaterials } from './rifleModel';
import { dressRifle, dressWeapon, weaponLook } from './rifleLook';
import { PartBuilder, type V3 } from './parts';
import { along, lathe, rbox, side, withSurface, type P2 } from './gunParts';
import { withUniform } from './clothTextures';
import { penumbraScale } from './softShadows';
import { aimHand, bake, box, cylX, cylZ, gloveHand, handGroup, ORIGIN, ViewArm, type Materials } from './viewParts';
import { palmOf } from './armShape';
import { RIFLE_CHARGER, PISTOL_FRAME, PISTOL_FRAME_W, PISTOL_GUARD, PISTOL_MAG, PISTOL_PANELS, PISTOL_PANELS_W, PISTOL_SLIDE, PISTOL_TRIGGER, PISTOL_TRIGGER_W } from './gunShapes';
import { posedHand, type HandId, type PosedHand } from './handPoses';
import { GRENADE_HIP, GrenadeView, type GrenadeFrame } from './grenadeView';
import { rotationAt } from './rotationCurve';
import { handShapeAt, Recoil, type ViewMotion } from './viewMotion';
import { releaseScene } from './sceneResources';
import { markLayer, markUntoned } from './postFx';
import { buildSniperParts, SCOPE, SNIPER_EJECT, SNIPER_MUZZLE, sniperMaterials, type SniperMaterials } from './sniperModel';
import { BOLT_PHASES, boltAt, handOnBolt, RELOAD_BOLT } from './boltCycle';
import { SNIPER_BOLT, SNIPER_BORE, MP5_SIGHT } from './gunShapes';
import { buildMp5Parts, MP5_BODY_Y, MP5_BOLT, MP5_EJECT, MP5_MUZZLE } from './mp5Model';
import { buildShotgunParts, SG_BODY_Y, SG_EJECT, SG_MUZZLE, shellGeometries, shellMaterials } from './shotgunModel';
import { SG_FORE } from './gunShapes';
import { SG_LEFT_AT, SG_SHELL_HELD } from './handPoses';
import { ReloadLook, reloadDrift, settleInHolds } from './reloadLife';

export const SIGHTS_UP = 0.6;
const SPRINT_ROT = new THREE.Euler(-0.25, 0.75, 0.35);
/** Fully raised against a wall: moved back, down and right (m), muzzle up and in, a little canted (rad). */
const WALL_POSE: Pose = { p: [0.02, -0.06, 0.12], r: [0.7, 0.1, 0.18] };
/** How far the gun cants (rad) at a full lean, on top of the view's own tilt. */
const LEAN_CANT = 0.06;
/** A hand shape dissolves into the next over this long (s) during a reload */
const HAND_FADE = 0.06; // 0 turns the dissolve off (the shapes swap as before)
const KEY_INTENSITY = 2.2; // the sun's light on the gun and hands, in full sun
/**
 * The right shoulder in the camera's space (the left is its mirror): 30 cm out, 26 cm below the eye
 * and 12 cm behind it, off screen (a soldier's shoulders, in body armour). The arms' upper arms run
 * to the shoulders. With a long gun the right shoulder is there with the gun at the hip, and moves
 * as its butt moves (aiming, the reload's turn, the sprint carry, the bolt), as the butt stays in the
 * shoulder's pocket: outside and behind the butt, so the upper arm passes beside it, not through it.
 */
const SHOULDER_R: V3 = [0.3, -0.26, 0.12];

/**
 * The middle of a long gun's butt plate (in its group's space): the back of the gun, leaving out its
 * arms and gloves, averaged over its last 3 cm.
 */
function buttOf(group: THREE.Object3D, gloves: Set<THREE.Material>) {
  group.updateWorldMatrix(true, true);
  const toGun = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const pts: THREE.Vector3[] = [];
  const skip = (o: THREE.Object3D | null): boolean => !!o && o !== group && (!!o.userData.viewArm || skip(o.parent));
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || gloves.has(m.material as THREE.Material) || skip(m)) return;
    const pos = m.geometry.attributes.position, to = new THREE.Matrix4().multiplyMatrices(toGun, m.matrixWorld);
    for (let i = 0; i < pos.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(to));
  });
  let back = -Infinity;
  for (const p of pts) back = Math.max(back, p.z);
  const mid = new THREE.Vector3();
  let n = 0;
  for (const p of pts) if (p.z > back - 0.03) { mid.add(p); n++; }
  return mid.divideScalar(Math.max(1, n)).setZ(back);
}
const KEY_DISTANCE = 2.5; // how far back towards the sun the key light sits from the gun
const SKY_INTENSITY = 0.9; // sky and sand light on the gun (hemisphere)
const ENV_INTENSITY = 0.6; // sky reflections and image lighting on the gun (environment map)
// In shade the sky light dims too: whatever casts the shadow also hides part of the sky. This keeps
// the gun in shade about as dark as the world's own shaded surfaces.
const SHADE_FILL = 0.55;

export interface WeaponFrame {
  ads: number; // 0..1
  motion: ViewMotion;
  reload: number | null; // 0..1 while reloading
  reloadEmpty: boolean; // a reload from empty works the bolt or slide; a tactical one (rounds left) doesn't
  reloadTime: number; // how long this reload takes (seconds)
  empty: boolean; // the magazine is empty (a pistol's slide locks back)
  draw: number; // 0..1 while raising a weapon after a switch, 1 when it is ready
  grenade: GrenadeFrame | null; // a grenade is in hand instead of the gun (draw still raises it)
  wall: number; // 0..1: how far a wall in front pushes the gun back and up (1: fully raised)
  lean: number; // -1 (left) .. 1 (right): the gun cants a little with a lean
  bolt: number | null; // the sniper rifle's bolt being worked after a shot: how far through (0..1; boltCycle.ts)
  /** The shotgun's pump being worked after a shot: how far through (0..1; pumpAt), else null. */
  pump?: number | null;
  /**
   * A gun loaded a shell at a time (WeaponStats.shells), while it reloads: how long each part takes
   * (s) and how many shells this reload loads (`reload` then runs through them all; see shellStageAt).
   */
  shells?: { enter: number; each: number; exit: number; rack: number; count: number } | null;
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
  fall?: number; // ... falling this fast (m/s², in view space; 6 if not given)
  newMag: [number, number]; // the hand brings the new magazine, seated at the end
  pull: { key: number; span: [number, number]; max: number; fold?: [number, number, number, number] } | null; // the hand takes hold of the
  // slide at `key`, pulls it back up to `max` metres over `span`, then lets it fly forward (fold:
  // the charging handle's knob swings out over the first two times and folds back over the last two)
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
/** The gun caught by the left hand taking it again: it lifts a little as the weight is shared (a heft hit). */
const TACTICAL_CATCH = { p: [0, 0.06, 0.015] as V3, r: [0.2, 0, 0.04] as V3 };
/** ...and as the left hand lets go of it, it sags onto the right hand alone. */
const LET_GO_SAG = { p: [0, -0.09, 0] as V3, r: [-0.3, 0.04, 0.1] as V3 };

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
    // (and the gun is caught as the hand takes it again: TACTICAL_CATCH)
    heft: p.heft && { ...p.heft, hits: [...p.heft.hits.filter((h) => h.t <= p.seated).map((h) => ({ ...h, t: s(h.t) })), { t: TACTICAL_REGRIP, ...TACTICAL_CATCH }] },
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
interface BoltView {
  part: THREE.Object3D;
  front: number; // the carrier's front edge when it is home
  rear: number; // the port's rear edge
  plain?: boolean; // it only slides back, neither moved nor shortened to the port: the MP5's, which the receiver hides as it goes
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
  arm: ViewArm; // the left arm, laid from the wrist
  wrist: THREE.Vector3; // the wrist, in the hand's space
  forearm: THREE.Vector3; // from the wrist to the elbow at rest (off screen); it turns with the hand
  puller: THREE.Object3D; // what the hand pulls to chamber a round: the pistol's slide, the rifle's charging handle
  knob: THREE.Object3D | null; // the charging handle's folding knob (turned about y: RIFLE_CHARGER.folded folded, 0 out)
  bolt: BoltView | null; // the rifle's bolt carrier, seen through the ejection port (the pistol's moves with its slide)
  cycle: number; // how far the slide or bolt goes back with each shot
  action: SlideAction | null; // the pistol's slide action, timed; else the bolt follows the kick
  lockBack: number; // ... and how far it stays back while the magazine is empty
  eject: THREE.Object3D; // the ejection port; its +Y points the way the casing's bullet end faces
  ejectDir: THREE.Vector3; // which way casings fly (gun space)
  muzzle: THREE.Object3D;
  flash: MuzzleFlash;
  reticle: THREE.Object3D | null; // the red dot (rifle only); shown only while aiming down sights
  peep?: THREE.Material; // a peep sight's rear aperture (the MP5's drum): it fades as the gun comes up to the eye
  kick: number; // how much the gun flips up when it fires
  pivot: THREE.Vector3 | null; // the reload turns the gun about this point (the right wrist, gun space); else about the gun's origin
  rightArm: RightArm | null; // a right forearm the wrist turns the gun against; else it is part of the gun
  plan: ReloadPlan; // the reload from empty
  sniper?: SniperRig; // the sniper rifle's bolt, the right hand that works it, and the scope's lens
  pump?: PumpRig; // the shotgun's pump, and its reload a shell at a time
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

/**
 * The sniper rifle's moving parts: the bolt (turned about the bore and slid back), and the right
 * hand that works it, its own group off the grip with two shapes sharing the wrist (round the grip,
 * and on the knob), with its forearm. `knobPos`/`knobQuat`: the hand group on the knob with the bolt
 * closed (it then moves with the bolt). `lens`: the scope's rear lens (renderScope).
 */
interface SniperRig {
  bolt: THREE.Object3D;
  boltHome: THREE.Vector3;
  hand: THREE.Group;
  shapes: [THREE.Object3D, THREE.Object3D];
  arm: ViewArm;
  wrist: THREE.Vector3; // in the hand group's space
  wristRest: THREE.Vector3; // gun space, on the grip
  elbow: THREE.Vector3; // gun space, with the hand on the grip; it follows the wrist part of the way
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  knobPos: THREE.Vector3;
  knobQuat: THREE.Quaternion;
  lens: THREE.ShaderMaterial;
}

/** The parts of a shell-at-a-time reload: the gun brought up to load, each shell, and the gun lowered again (or, from empty, the pump worked). */

/**
 * The shotgun's slide (the fore-end on its action bars) and bolt, which the pump runs back `travel`
 * together, and its reload in stages (ShellStage), each a plan of its own over 0..1: `shell` loops,
 * once for each shell. The left hand holds a shell over `shellHeld` of the `shell` stage.
 */
interface PumpRig {
  slide: THREE.Object3D;
  bolt: THREE.Object3D;
  travel: number;
  stages: Record<ShellStage, Reload>;
  shellHeld: [number, number];
}

/** Where a shell-at-a-time reload is `t` seconds in (shellStages: from empty, a shell, the rack, then the rest): its stage, how far through it (0..1), and that stage's length (s). */
function shellStageAt(t: number, s: NonNullable<WeaponFrame['shells']>, empty: boolean): { stage: ShellStage; u: number; time: number } {
  const { step, u } = shellStepAt(shellStages(s, s.count, !empty), t);
  return { stage: step.stage, u, time: step.time };
}

/** How far back the pump is (0..1) through its working `u` (0..1): pulled back hard, a moment there, then pushed home. */
export function pumpAt(u: number) {
  if (u <= 0 || u >= 1) return 0;
  if (u < 0.38) return smooth(u / 0.38);
  if (u < 0.5) return 1;
  return 1 - smooth((u - 0.5) / 0.36);
}
/** The rack after the first shell of a reload from empty: the pump worked over this span of the `rack` stage. */
const RACK_PUMP: [number, number] = [0.44, 0.9];

/** Fills in the parts of a GunModel that are worked out from its reload plan. */
function finish(m: Omit<GunModel, 'keyPos' | 'keyQuat' | 'keyFore' | 'gunPos' | 'gunRot' | 'tactical' | 'magRest' | 'magHold'>): GunModel {
  // Its long holds become arcs: the gun sags as it is held up, and lifts again for the next move (reloadLife.ts)
  const plan: ReloadPlan = { ...m.plan, gunKeys: settleInHolds(m.plan.gunKeys) };
  const { keyPos, keyQuat, keyFore, gunPos, gunRot } = readyReload(plan, m.forearm);
  const magRest = new THREE.Matrix4().compose(m.mag.position, m.mag.quaternion, m.mag.scale);
  const hold = new THREE.Matrix4().compose(keyPos[m.plan.holdKey], keyQuat[m.plan.holdKey], new THREE.Vector3(1, 1, 1));
  const magHold = hold.invert().multiply(magRest);
  return { ...m, plan, keyPos, keyQuat, keyFore, gunPos, gunRot, tactical: readyReload(tacticalPlan(plan), m.forearm), magRest, magHold };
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
  arm: ViewArm;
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

/** The 7.62 mm battle rifle, with a holographic sight on its top cover's rail. */
function buildRifle(mats: Materials): GunModel {
  // The rifle (rifleModel.ts, the soldiers carry the same one), with the hands added here, in its
  // worn look from Blender if that has loaded (rifleLook.ts)
  const parts = buildRifleParts(mats, mats);
  const look = weaponLook('rifle');
  if (look) dressRifle(parts, mats, look);
  const { gun: g, body, bolt: boltPart, puller, knob, mag } = parts;
  const b = new PartBuilder();

  // Right hand round the grip, the index finger on the trigger and the thumb round the far side
  const right = posedHand('rifleRight');
  const rightStart = new THREE.Vector3(...gloveHand(b, mats, right));
  bake(b, body);
  const rightArm = new ViewArm(mats, 1, palmOf(right.geo.skeleton));
  body.add(rightArm.group);
  rightArm.lay(rightStart, new THREE.Vector3(0.148, -0.32, 0.524).sub(rightStart)); // it stays put on the gun

  // Left hand under the handguard, fingers round its right side and the thumb up its left. It
  // lets go to reload, and opens as it lets go.
  const HAND: V3 = [-0.014, -0.087, -0.3];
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
  const handCharge = handShape(mats, 'rifleCharge', left, HAND); // hooked over the charging handle's knob
  hand.add(handGrip, handOpen, handCharge);
  const arm = new ViewArm(mats, -1, palmOf(left.geo.skeleton));
  body.add(hand, arm.group);

  const dropMag = mag.clone();
  const dropRound = dropMag.getObjectByName('round') ?? null; // its rounds: none if it was dropped empty
  dropMag.visible = false;
  body.add(dropMag);

  const eject = new THREE.Object3D();
  eject.position.set(...RIFLE_EJECT);
  eject.rotation.x = -Math.PI / 2; // the case's bullet end faces forward
  body.add(eject);

  // The holographic sight's window glass, and its reticle: a ring with a dot in the middle
  const sz = RIFLE_SIGHT_Z;
  const lens = new THREE.Mesh(
    new THREE.PlaneGeometry(0.03, 0.023),
    markLayer(new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }), 0.03),
  );
  lens.position.set(0, 0, sz - 0.02);
  lens.renderOrder = 1;
  // Depth-tested, so the sight's hood hides the reticle whenever you aren't looking through the
  // window (with depthTest off it was drawn on top of everything, floating over the sight at the hip)
  const red = markUntoned(new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false })); // never tone mapped (postFx.ts)
  const dot = new THREE.Group();
  const centre = new THREE.Mesh(new THREE.CircleGeometry(0.0006, 12), red);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.0052, 0.0058, 40), red);
  dot.add(centre, ring);
  for (const m of [centre, ring]) m.renderOrder = 2;
  dot.position.set(0, 0, sz - 0.0204);
  g.add(lens, dot);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(...RIFLE_MUZZLE);
  body.add(muzzle);
  const flash = new MuzzleFlash();
  muzzle.add(flash.group);

  // Reload: the gun turns in the right hand at the wrist. The left hand lets go and the wrist rolls
  // the gun, muzzle up and left, while the trigger finger presses the magazine release, then flicks
  // it to the right, throwing the old magazine out. The gun stays turned, muzzle up and the well
  // towards the hand, while the hand fetches a new magazine from the vest and rocks it in: its front
  // into the well first, then swung back until it locks. From empty the wrist then turns the gun the other way, the receiver's left side
  // in view, and the hand comes up to the charging handle on that side, hooks its knob, pulls it all
  // the way back (picking up the locked-back bolt) and lets go, so the bolt slams forward and chambers a
  // round. The gun has weight: it overshoots and settles after each turn, and jolts as the magazine
  // seats and as the bolt slams home.
  const leftSk = left.geo.skeleton;
  const palm: V3 = [-leftSk.Z[0], -leftSk.Z[1], -leftSk.Z[2]], fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const MAG_GRIP: V3 = [0, -0.268, -0.099]; // palm under the magazine's floor plate, which stays in view
  const gripRot = aimHand(palm, fore, [0, 0.95, 0.31], [-0.4, -0.5, 0.75]);
  // The new magazine is rocked in: tipped nose up (its foot forward), its front goes into the well
  // first, then it swings back about the well's front bottom edge until it locks. `rocked`: the
  // hand, holding the magazine seated, tipped back `angle` about that edge and moved by `by`
  const seatedGrip: Pose = { p: MAG_GRIP, r: gripRot };
  const WELL_EDGE = new THREE.Vector3(0, -0.118, -0.117);
  const rocked = (angle: number, by: V3): Pose => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...seatedGrip.p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...seatedGrip.r)), new THREE.Vector3(1, 1, 1));
    const about = new THREE.Matrix4().makeTranslation(WELL_EDGE.x, WELL_EDGE.y, WELL_EDGE.z).multiply(new THREE.Matrix4().makeRotationX(angle)).multiply(new THREE.Matrix4().makeTranslation(-WELL_EDGE.x, -WELL_EDGE.y, -WELL_EDGE.z));
    m.premultiply(about).premultiply(new THREE.Matrix4().makeTranslation(...by));
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    m.decompose(p, q, new THREE.Vector3());
    const e = new THREE.Euler().setFromQuaternion(q);
    return { p: [p.x, p.y, p.z], r: [e.x, e.y, e.z] };
  };
  const pouchRot = aimHand(palm, fore, [-0.3, 0.3, -0.9], [-0.3, -0.8, 0.5]);
  // On the charging handle on the left of the receiver (handPoses' rifleCharge): behind its knob,
  // the index finger hooked over it; moved by `by`. The forearm runs down to the elbow
  const charge = (by?: V3) => heldAs('rifleCharge', left, HAND, by);
  const CHARGE_PULL = 0.065; // the charging handle's travel
  const restRot: V3 = [0, 0, 0];
  // The wrist: the gun turns about it (the right hand's wrist, in the gun's space)
  const pivot = new THREE.Vector3(...posedHand('rifleRight').geo.skeleton.at(0, 0, 0)).add(body.position);
  const magPose: Pose = { p: [0.01, 0.09, -0.12], r: [1.381, 0.647, -0.816] }; // muzzle up, the well turned to the left towards the hand
  const rackPose: Pose = { p: [0.02, 0.13, -0.06], r: [0.2, 0.45, -0.35] }; // turned the other way: the receiver's left side in view
  const chargeFore = fromView(rackPose, [-0.2, -0.96, 0.18]);
  const POUCH = fromViewPoint(turnedAbout(magPose, pivot), [-0.42, -0.42, 0.12], body.position.y); // on the vest, below the view
  const plan: ReloadPlan = {
    keys: [
      { t: 0, p: HAND, r: restRot },
      { t: 0.035, p: add3(HAND, [-0.03, -0.05, 0.02]), r: restRot }, // lets go
      { t: 0.13, p: [-0.18, -0.38, -0.05], r: pouchRot }, // down out of view
      { t: 0.25, p: POUCH, r: pouchRot },
      { t: 0.33, p: POUCH, r: pouchRot }, // a new magazine from the vest
      { t: 0.46, ...rocked(0.32, [-0.02, -0.17, 0]) },
      { t: 0.53, ...rocked(0.26, [0, -0.05, -0.006]) }, // under the well, tipped nose up
      { t: 0.585, ...rocked(0.22, [0, -0.004, 0]) }, // its front in
      { t: 0.625, ...rocked(0.04, [0, 0.003, 0]) }, // rocked back, pushed home
      { t: 0.645, ...seatedGrip }, // locked
      { t: 0.69, ...seatedGrip },
      { t: 0.755, ...charge([-0.03, -0.035, -0.02]), f: chargeFore }, // up from below, open
      { t: 0.78, ...charge(), f: chargeFore }, // hooked over the knob
      { t: 0.835, ...charge([0, 0, CHARGE_PULL]), f: chargeFore }, // pulled back
      { t: 0.86, ...charge([-0.008, -0.006, CHARGE_PULL + 0.004]), f: chargeFore }, // let go
      { t: 0.9, ...charge([-0.06, -0.07, 0.03]), f: chargeFore },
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
    pull: { key: 12, span: [0.78, 0.86], max: CHARGE_PULL, fold: [0.745, 0.775, 0.88, 0.93] },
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
      { t: 0.9, p: [0.01, 0.08, -0.04], r: [0.14, 0.32, -0.25] },
      { t: 1, ...REST },
    ],
    slam: 0.875, // the bolt slams forward
    // Open as it lets go of the magazine; then it shapes the hook on its way up to the knob (not
    // open flat beside the gun, its fingers fading through the top as it hooked on), keeps it
    // loosely as it lets go and drops away, and takes the handguard again
    shapes: [[0.02, 0.2, 1], [0.69, 0.715, 1], [0.715, 0.93, 2]],
    heft: {
      freq: 3.2,
      damping: 0.48,
      hits: [
        { t: 0.035, ...LET_GO_SAG }, // the left hand lets go: it sags onto the right
        { t: 0.645, p: [0.25, 0.08, 0], r: [0.6, 0, -0.8] }, // the magazine seats
        { t: 0.8, p: [0, 0, 0.12], r: [-0.25, -0.15, 0.3] }, // the charging handle drags it back
        { t: 0.875, p: [0, -0.12, -0.1], r: [-0.8, 0, 0] }, // the bolt slams home
        { t: 0.985, ...TACTICAL_CATCH }, // caught by the left hand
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
    dropRound,
    hand,
    handShapes: [handGrip, handOpen, handCharge],
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller,
    knob,
    bolt: { part: boltPart, front: BOLT.front, rear: BOLT.rear },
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
  const slideX: P2[] = [[-SW, -0.0335, 0.0006], [SW, -0.0335, 0.0006], [SW, -0.0155, 0.002], [0.0072, -0.0075, 0.0025], [-0.0072, -0.0075, 0.0025], [-SW, -0.0155, 0.002]];
  const PORT0 = -0.044, PORT1 = -0.008; // the ejection port's front and back
  // Its body in three square-ended lengths, the port's between the others; short pieces at the
  // nose and the back face round the slide's own ends. Its long edges are rounded (the corners of
  // its outline); between them the faces stay flat (edges sharper than `crisp` stay crisp, so
  // each length shades alike).
  const crisp = 0.55;
  const slideMetal = mats.pistolSlide;
  sl.add(along(slideX, PISTOL_NOSE, PISTOL_NOSE + 0.008, { bevel: 0.003, segments: 4, crease: crisp }), slideMetal, ORIGIN);
  sl.add(along(slideX, PISTOL_REAR - 0.006, PISTOL_REAR, { bevel: 0.0022, segments: 4, crease: crisp }), slideMetal, ORIGIN);
  sl.add(along(slideX, PISTOL_NOSE + 0.004, PORT0, { bevel: 0, crease: crisp }), slideMetal, ORIGIN);
  sl.add(along(slideX, PORT1, PISTOL_REAR - 0.003, { bevel: 0, crease: crisp }), slideMetal, ORIGIN);
  // Along the port only its left wall, its floor and the bottom of its right wall are left, and
  // the top as far as the middle; dark inside, under the hood
  const portX: P2[] = [[-SW, -0.0335, 0.0006], [SW, -0.0335, 0.0006], [SW, -0.0235], [SW - 0.0025, -0.0235], [SW - 0.0025, -0.031], [-SW + 0.0025, -0.031], [-SW + 0.0025, -0.0155], [-0.0062, -0.0101], [0.0005, -0.0101], [0.0005, -0.0075], [-0.0072, -0.0075, 0.0025], [-SW, -0.0155, 0.002]];
  sl.add(along(portX, PORT0, PORT1, { bevel: 0, crease: crisp }), slideMetal, ORIGIN);
  sl.add(box(2 * SW - 0.005, 0.0105, PORT1 - PORT0), dark, [0, -0.0258, (PORT0 + PORT1) / 2]);
  // The port's four corners are rounded: a filler in each (a square with a quarter circle taken out
  // of it) fills the square corner out to the round. Two in the right wall, at the bottom of the
  // port, front and back; two in the top, where the cut stops short of the middle
  const PORT_R = 0.004;
  const wallT = 0.0025, topY0 = -0.0101, topY1 = -0.0075; // the right wall's thickness; the top's underside and top
  const corner = (u0: number, du: number, v0: number, dv: number): P2[] => {
    const pts: P2[] = [[u0, v0]];
    for (let i = 0; i <= 6; i++) {
      const a = -Math.PI / 2 - (i / 6) * (Math.PI / 2); // round the circle about the far corner
      pts.push([u0 + du * PORT_R * (1 + Math.cos(a)), v0 + dv * PORT_R * (1 + Math.sin(a))]);
    }
    return pts;
  };
  for (const [z0, dz] of [[PORT0, 1], [PORT1, -1]]) {
    sl.add(side(corner(z0, dz, -0.0235, 1), wallT, { bevel: 0 }), slideMetal, [SW - wallT / 2, 0, 0]);
    const topT = topY1 - topY0; // drawn [x, z], then laid flat
    sl.add(along(corner(0.0005, 1, z0, dz), -topT / 2, topT / 2, { bevel: 0 }).rotateX(Math.PI / 2), slideMetal, [0, (topY0 + topY1) / 2, 0]);
  }
  for (let i = 0; i < 8; i++) sl.add(rbox(2 * SW + 0.0008, 0.016, 0.0022, 0.0005), dark, [0, -0.0245, 0.0215 + i * 0.0045]);
  sl.add(rbox(0.0012, 0.0026, 0.016, 0.0005), steel, [SW + 0.0004, -0.0155, 0.0005]); // extractor
  sl.add(cylX(0.0007, 0.001, 8), dark, [SW + 0.0009, -0.0155, 0.0055]); // ... its pin
  sl.add(new THREE.CircleGeometry(0.0069, 20).rotateY(Math.PI), dark, [0, BARREL_Y, PISTOL_NOSE - 0.0001]); // round the barrel
  sl.add(new THREE.CircleGeometry(0.0031, 16).rotateY(Math.PI), dark, [0, -0.0293, PISTOL_NOSE - 0.0001]); // the guide rod's hole
  sl.add(rbox(0.0095, 0.0115, 0.0012, 0.0003), dark, [0, -0.0283, PISTOL_REAR]); // the hammer's channel
  sl.add(new THREE.CircleGeometry(0.0013, 12), dark, [0, BARREL_Y, PISTOL_REAR + 0.0001]); // firing pin
  sl.add(rbox(0.0045, 0.0035, 0.0015, 0.0005), dark, [-SW - 0.0001, -0.0315, -0.012]); // the slide stop's notch
  // Iron sights: the tops of the rear notch and the front post sit on the sight line (y = 0).
  const sightDotMat = markUntoned(new THREE.MeshBasicMaterial({ color: 0x3dff6a, toneMapped: false })); // the sights' three green dots, bright in any light
  // Three green dots: one either side of the notch, and one on the back of the front post (black
  // like the frame), which sits in the notch between them when the sights line up.
  sl.add(rbox(0.0085, 0.0085, 0.007, 0.001), slideMetal, [-0.0072, -0.00425, 0.051]);
  sl.add(rbox(0.0085, 0.0085, 0.007, 0.001), slideMetal, [0.0072, -0.00425, 0.051]);
  sl.add(rbox(0.024, 0.003, 0.022, 0.0008), slideMetal, [0, -0.0075, 0.0445]); // its long base
  sl.add(new THREE.CircleGeometry(0.0011, 12), sightDotMat, [-0.0072, -0.0034, 0.0546]);
  sl.add(new THREE.CircleGeometry(0.0011, 12), sightDotMat, [0.0072, -0.0034, 0.0546]);
  sl.add(rbox(0.0035, 0.0085, 0.006, 0.0004), mats.pistolFrame, [0, -0.00425, PISTOL_NOSE + 0.005]);
  sl.add(new THREE.CircleGeometry(0.0011, 14), sightDotMat, [0, -0.003, PISTOL_NOSE + 0.0081]); // ... its dot, as high as the rear ones
  sl.add(rbox(0.0062, 0.0018, 0.009, 0.0004), slideMetal, [0, -0.0066, PISTOL_NOSE + 0.005]); // ... on its dovetail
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
  b.add(side(PISTOL_FRAME, PISTOL_FRAME_W, { bevel: 0.002, holes: [PISTOL_GUARD] }), mats.pistolFrame, ORIGIN);
  // The guard's hole winds the same way as the frame's outline, which three.js leaves as it is, so
  // the walls inside the guard face into the frame and weren't drawn: from the trigger (or from
  // below) you saw through the guard. Turned the right way round, the bevel pushes the hole out by
  // 2 mm at the faces, into the frame's outline at the guard's top (0.8 mm away), and the faces
  // fail to fill. So the frame is drawn from both sides instead, which shows those walls (three.js
  // turns a back face's normal round, so they are lit the right way)
  mats.pistolFrame.side = THREE.DoubleSide;
  b.add(rbox(0.0278, 0.0015, 0.052, 0.0005), mats.gripDark, [0, -0.0405, -0.086]); // side grooves
  for (let i = 0; i < 4; i++) b.add(rbox(0.0278, 0.0032, 0.0042, 0.0006), mats.gripDark, [0, -0.0458, -0.1047 + i * 0.0087]); // cross slots
  b.add(side(PISTOL_PANELS, PISTOL_PANELS_W, { bevel: 0.0025, segments: 4 }), mats.gripDark, ORIGIN);
  b.add(side([[0.0512, -0.068], [0.0533, -0.0812], [0.0606, -0.1058], [0.0658, -0.121], [0.06, -0.121], [0.048, -0.068]], 0.02, { bevel: 0.0015 }), mats.gripDark, ORIGIN); // back strap
  backStrapCheckering(b, dark);
  b.add(cylZ(0.0021, 0.06, 10), steel, [0, -0.0293, PISTOL_NOSE + 0.0292]); // guide rod (it shows when the slide is back)
  b.add(side([[-0.013, -0.0732], [0.0035, -0.0738], [0.0048, -0.0768, 0.0012], [-0.013, -0.0768, 0.0012]], 0.0296, { bevel: 0.0006 }), metal, ORIGIN); // magazine release
  for (const [z, y] of [[-0.017, -0.0445], [0, -0.0445], [0.0595, -0.0405], [-0.034, -0.0405]]) b.add(cylX(0.0016, 0.0277, 10), steel, [0, y, z]); // pins
  b.add(side([[0.0315, -0.1286], [0.0315, -0.1245, 0.004], [0.0455, -0.1245, 0.004], [0.0455, -0.1286]], 0.0276), steel, ORIGIN); // the notch: the magazine shows
  b.add(side(PISTOL_TRIGGER, PISTOL_TRIGGER_W, { bevel: 0.0008 }), steel, ORIGIN); // trigger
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
  const rightHand = posedHand('pistolRight');
  const rightWrist = gloveHand(b, mats, rightHand);
  const rightElbow: V3 = [0.09, -0.33, 0.43];
  const rightArm = new ViewArm(mats, 1, palmOf(rightHand.geo.skeleton));
  const rightFore = new THREE.Vector3(...rightElbow).sub(new THREE.Vector3(...rightWrist));
  g.add(rightArm.group);
  rightArm.lay(new THREE.Vector3(...rightWrist), rightFore); // at rest; Weapon.placeRightArm lays it from here on
  bake(b, g);

  // The left hand. It lets go to reload and changes its shape as it goes: open, holding the new
  // magazine by its foot, pushing it home with the palm, over the slide to rack it (handPoses.ts)
  const HAND: V3 = [-0.024, -0.114, 0.04];
  const elbow: V3 = [-0.075, -0.294, 0.467];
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
  const arm = new ViewArm(mats, -1, palmOf(left.geo.skeleton));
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
  dressWeapon({ gun: g, slide, barrel, hammer, stop, mag }, mats, weaponLook('pistol'));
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
  const flash = new MuzzleFlash();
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
  // (held up, so the old magazine is seen to slide out of the grip and fall)
  const dropPose: Pose = { p: [0.0, 0.085, -0.07], r: facing([0.15, 0.5, -0.85], [0.55, 0.7, 0.45]) };
  // Out of the well, down along the magazine as the gun is held then (view space)
  const outOfWell = new THREE.Vector3(...up).negate().applyEuler(new THREE.Euler(...dropPose.r));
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
  // Lined up under the well, its top just below it, then pushed straight up along it: off the
  // well's line only while it is below the grip, so it never cuts through the grip's sides
  const lined = at('pistolMag', upMag(-0.105));
  const rack = at('pistolRack'); // round the slide, locked back
  const withFore = (k: Pose & { t: number }, f: V3) => ({ ...k, f });
  const plan: ReloadPlan = {
    keys: [
      { t: 0, p: HAND, r: restRot },
      { t: 0.06, p: add3(HAND, [-0.025, -0.035, 0.02]), r: restRot }, // lets go
      { t: 0.16, p: [-0.1, -0.2, 0.1], r: awayRot },
      { t: 0.24, p: POUCH, r: pouchRot },
      { t: 0.3, p: POUCH, r: pouchRot }, // a new magazine from the vest
      withFore({ ...at('pistolMag', upMag(-0.14)), t: 0.4 }, insertFore), // coming up
      withFore({ ...lined, t: 0.45 }, insertFore),
      withFore({ ...at('pistolMag', upMag(-0.055)), t: 0.49 }, insertFore), // in
      withFore({ ...at('pistolMag', upMag(-0.015)), t: 0.525 }, insertFore),
      withFore({ ...held, t: 0.56 }, insertFore), // home with the heel of the palm
      withFore({ t: 0.6, p: add3(held.p, upMag(-0.03)), r: held.r }, insertFore), // straight off it
      withFore({ ...at('pistolRack', [-0.035, 0.045, 0.025]), t: 0.67 }, rackFore), // reaching over, open
      withFore({ ...rack, t: 0.72 }, rackFore), // the whole hand round it
      withFore({ ...at('pistolRack', [0, 0, PULL]), t: 0.8 }, rackFore), // at the end of its travel
      withFore({ ...at('pistolRack', [-0.006, 0.012, PULL + 0.012]), t: 0.825 }, rackFore), // lets go
      withFore({ ...at('pistolRack', [-0.05, 0.04, PULL + 0.05]), t: 0.87 }, rackFore), // off, back and up
      { t: 0.95, p: add3(HAND, [-0.02, -0.02, 0.03]), r: restRot },
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 9,
    seated: 0.56,
    oldMag: null,
    drop: 0.11,
    dropVel: [0, 0, 0],
    thrown: [outOfWell.x * 0.4 - 0.4, outOfWell.y * 0.4 + 0.1, outOfWell.z * 0.4 + 0.05], // out of the grip, tipped off to the left by the turn of the wrist
    fall: 2.5,
    newMag: [0.3, 0.56],
    pull: { key: 12, span: [0.72, 0.8], max: PISTOL_TRAVEL },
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
      damping: 0.48,
      hits: [
        { t: 0.06, p: [0, -0.07, 0], r: [-0.25, 0.03, 0.08] }, // the left hand lets go
        { t: 0.56, p: [0.12, 0.08, 0], r: [0.5, 0, 0.4] }, // the magazine seats
        { t: 0.74, p: [0, 0, 0.1], r: [-0.2, -0.1, 0.2] }, // the slide is dragged back
        { t: 0.82, p: [0, -0.08, -0.06], r: [-0.9, 0, 0] }, // the slide slams home
        { t: 0.985, p: [0, 0.05, 0.01], r: [0.16, 0, 0.03] }, // both hands on it again
      ],
    },
  };

  return finish({
    id: 'pistol',
    group: g,
    body: g,
    hip: new THREE.Vector3(0.072, -0.072, -0.288), // well out from the eye, in the same place on screen
    ads: new THREE.Vector3(0, 0, -0.29),
    mag,
    dropMag,
    dropRound,
    hand,
    handShapes,
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller: slide,
    knob: null,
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

/** How much of the sniper rifle's bolt lift the hand on its knob turns with (the rest it just follows the knob). */
const BOLT_HAND_ROLL = 0.15;

/** How far the eye sits behind the scope's rear lens when aiming (m): the scope's eye relief. */
const EYE_RELIEF = 0.075;

/**
 * The scope's rear lens: dark coated glass at the hip; looking through it, the magnified picture
 * (Weapon.renderScope draws the world into `map` from the eye along the view, at the zoom) with
 * the reticle over it. A duplex reticle: a fine cross with mil dots along it, thick posts from
 * the edge (left, right and bottom) and a small lit red dot in the middle. The picture darkens
 * towards the lens's rim, and more on one side when the eye is off the scope's axis (`uOff`, the
 * eye box), as when the gun bobs or kicks.
 */
function scopeLensMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, uOn: { value: 0 }, uOff: { value: new THREE.Vector2() } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform float uOn;
      uniform vec2 uOff;
      varying vec2 vUv;
      // 1 within half-width w of a line at distance d from it, smoothed over a pixel
      float stroke(float d, float w) {
        float f = max(fwidth(d), 1e-4); // smoothstep needs edge0 < edge1
        return 1.0 - smoothstep(w - f, w + f, d);
      }
      void main() {
        vec2 p = vUv * 2.0 - 1.0; // -1..1 across the lens
        float r = length(p);
        vec3 pic = uOn > 0.0 ? texture2D(map, vUv).rgb : vec3(0.0);
        float ax = abs(p.x), ay = abs(p.y);
        float ret = max(stroke(ax, 0.0035), stroke(ay, 0.0035));
        ret = max(ret, max(stroke(ax, 0.02) * step(0.45, -p.y), stroke(ay, 0.02) * step(0.45, ax)));
        for (int i = 1; i <= 4; i++) {
          float s = float(i) * 0.09;
          ret = max(ret, stroke(length(vec2(ax - s, p.y)), 0.009));
          ret = max(ret, stroke(length(vec2(p.x, ay - s)), 0.009));
        }
        pic *= 1.0 - ret;
        pic = mix(pic, vec3(4.0, 0.12, 0.06), stroke(r, 0.007));
        // The rim, and the eye box's shadow when the eye is off the axis
        // (1 - smoothstep(lo, hi, x) for a falling edge: smoothstep with edge0 >= edge1 is undefined
        // in GLSL, and some GPUs return 0 for it)
        pic *= (1.0 - smoothstep(0.8, 1.0, r)) * (1.0 - smoothstep(0.7, 1.05, length(p + uOff)));
        // Dark coated glass with a faint sheen, when not looking through it
        vec3 glass = vec3(0.01, 0.016, 0.024) + vec3(0.02, 0.03, 0.045) * (1.0 - smoothstep(0.0, 0.9, length(p - vec2(-0.35, 0.4))));
        gl_FragColor = vec4(mix(glass, pic, uOn), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The sniper rifle (sniperModel.ts) with the hands: the right round the thumbhole grip, the left
 * under the fore-end. The right hand works the bolt after every shot (SniperRig, boltCycle.ts); a
 * reload is the magazine pulled out and changed by the left hand, and from empty the bolt worked
 * to chamber a round. The scope's rear lens shows the magnified picture when aiming (renderScope).
 */
function buildSniper(mats: Materials, smats: SniperMaterials): GunModel {
  const g = new THREE.Group();
  const { gun: body, bolt, mag, eyepiece } = buildSniperParts(smats, mats);
  dressWeapon({ body, bolt, mag }, smats, weaponLook('sniper'));
  g.add(body);
  const lensMat = scopeLensMaterial();
  (eyepiece as THREE.Mesh).material = lensMat;

  // The right hand round the grip; it leaves it for the bolt knob (its own group, with both shapes
  // sharing the wrist) and its forearm follows it
  const RH: V3 = [0.03, SNIPER_BORE - 0.108, 0.2];
  const right = posedHand('sniperRight');
  const rb = new PartBuilder();
  const rWrist = gloveHand(rb, mats, right);
  const rGrip = handGroup(rb, RH);
  rGrip.position.set(0, 0, 0);
  const rBolt = handShape(mats, 'sniperBolt', right, RH);
  const rhand = new THREE.Group();
  rhand.position.set(...RH);
  rhand.add(rGrip, rBolt);
  const rArm = new ViewArm(mats, 1, palmOf(right.geo.skeleton));
  body.add(rhand, rArm.group);
  const knobKey = heldAs('sniperBolt', right, RH);
  const elbow = new THREE.Vector3(rWrist[0] + 0.125, rWrist[1] - 0.16, rWrist[2] + 0.365);

  // The left hand under the fore-end; it lets go to change the magazine
  const HAND: V3 = [-0.03, SNIPER_BORE - 0.063, -0.25];
  const left = posedHand('sniperLeft');
  const lh = new PartBuilder();
  const wrist = gloveHand(lh, mats, left);
  const handGrip = handGroup(lh, HAND);
  const lo = new PartBuilder();
  gloveHand(lo, mats, posedHand('sniperOpen'));
  const handOpen = handGroup(lo, HAND);
  const hand = new THREE.Group();
  hand.position.set(...HAND);
  handGrip.position.set(0, 0, 0);
  handOpen.position.set(0, 0, 0);
  handOpen.visible = false;
  const handMag = handShape(mats, 'sniperMag', left, HAND); // round the magazine's foot
  hand.add(handGrip, handOpen, handMag);
  const arm = new ViewArm(mats, -1, palmOf(left.geo.skeleton));
  body.add(hand, arm.group);

  const dropMag = mag.clone();
  const dropRound = dropMag.getObjectByName('round') ?? null;
  dropMag.visible = false;
  body.add(dropMag);

  const eject = new THREE.Object3D();
  eject.position.set(...SNIPER_EJECT);
  eject.rotation.x = -Math.PI / 2;
  body.add(eject);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(...SNIPER_MUZZLE);
  body.add(muzzle);
  const flash = new MuzzleFlash();
  muzzle.add(flash.group);

  // Reload: the gun rolls a little to the right, the well towards the left hand, which lets go of
  // the fore-end, takes the magazine by its foot and pulls it out, lets it fall, fetches a new one
  // from the vest and pushes it up into the well until it latches, then goes back under the
  // fore-end. From empty the right hand then works the bolt (RELOAD_BOLT), the gun rolled a
  // little the other way. The gun is heavy: it settles after each turn and jolts as the magazine seats.
  const leftSk = left.geo.skeleton;
  const palm: V3 = [-leftSk.Z[0], -leftSk.Z[1], -leftSk.Z[2]];
  const fore: V3 = [-0.42 - wrist[0], -0.42 - wrist[1], 0.05 - wrist[2]];
  const pivot = new THREE.Vector3(...right.geo.skeleton.at(0, 0, 0));
  const magKey = (by?: V3) => heldAs('sniperMag', left, HAND, by);
  const restRot: V3 = [0, 0, 0];
  const pouchRot = aimHand(palm, fore, [-0.3, 0.3, -0.9], [-0.3, -0.8, 0.5]);
  const magPose: Pose = { p: [-0.01, 0.02, 0.02], r: [0.14, 0.1, -0.36] }; // rolled right, muzzle up a little: the well towards the hand
  const POUCH = fromViewPoint(turnedAbout(magPose, pivot), [-0.4, -0.42, 0.1], 0); // on the vest, below the view
  const plan: ReloadPlan = {
    keys: [
      { t: 0, p: HAND, r: restRot },
      { t: 0.04, p: add3(HAND, [-0.02, -0.05, 0.03]), r: restRot }, // lets go
      { t: 0.1, ...magKey([0, -0.014, 0.004]) }, // to the magazine's foot
      { t: 0.13, ...magKey() }, // takes it
      { t: 0.2, ...magKey([0, -0.095, 0.012]) }, // pulls it out
      { t: 0.27, p: POUCH, r: pouchRot }, // down out of view
      { t: 0.35, p: POUCH, r: pouchRot }, // a new magazine from the vest
      { t: 0.44, ...magKey([0, -0.085, 0.01]) }, // under the well
      { t: 0.5, ...magKey([0, -0.005, 0]) }, // up into it
      { t: 0.52, ...magKey() }, // latched
      { t: 0.56, ...magKey() },
      { t: 0.62, p: add3(HAND, [-0.02, -0.04, 0.03]), r: restRot },
      { t: 0.68, p: HAND, r: restRot }, // back under the fore-end
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 9,
    seated: 0.56,
    oldMag: [0.13, 0.21],
    drop: 0.21,
    dropVel: [0, -0.4, 0.05],
    thrown: null,
    newMag: [0.35, 0.52],
    pull: null,
    gunKeys: [
      { t: 0, ...REST },
      { t: 0.08, ...magPose },
      { t: 0.5, p: [-0.01, 0.022, 0.02], r: [0.15, 0.11, -0.38] },
      { t: 0.56, p: [-0.01, 0.018, 0.02], r: [0.11, 0.07, -0.31] },
      { t: 0.63, p: [0, 0.01, 0.01], r: [0.04, 0.02, -0.12] }, // the bolt worked (from empty)
      { t: 0.95, p: [0, 0.01, 0.01], r: [0.04, 0.02, -0.12] },
      { t: 1, ...REST },
    ],
    slam: null,
    // Open as it reaches for the magazine, round its foot while it holds one, open on its way back
    shapes: [[0.03, 0.1, 1], [0.1, 0.56, 2], [0.56, 0.66, 1]],
    heft: {
      freq: 2.7, // a heavy rifle: slower than the others
      damping: 0.52,
      hits: [
        { t: 0.04, ...LET_GO_SAG }, // the left hand lets go
        { t: 0.52, p: [0.15, 0.06, 0], r: [0.45, 0, -0.3] }, // the magazine seats
        { t: 0.68, ...TACTICAL_CATCH }, // back under the fore-end
      ],
    },
  };

  return finish({
    id: 'sniper',
    group: g,
    body,
    hip: new THREE.Vector3(0.15, -0.1, -0.33),
    ads: new THREE.Vector3(0, 0, -(SCOPE.eyeZ + EYE_RELIEF)), // the eye behind the scope
    mag,
    dropMag,
    dropRound,
    hand,
    handShapes: [handGrip, handOpen, handMag],
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller: new THREE.Object3D(), // the bolt is worked by the right hand instead (SniperRig)
    knob: null,
    bolt: null,
    cycle: 0,
    action: null,
    lockBack: 0,
    eject,
    ejectDir: new THREE.Vector3(1, 0.45, 0.15).normalize(),
    muzzle,
    flash,
    reticle: null,
    kick: 2.2, // a magnum round: it flips the gun hard
    pivot,
    rightArm: null,
    plan,
    sniper: {
      bolt,
      boltHome: bolt.position.clone(),
      hand: rhand,
      shapes: [rGrip, rBolt],
      arm: rArm,
      wrist: new THREE.Vector3(...rWrist).sub(new THREE.Vector3(...RH)),
      wristRest: new THREE.Vector3(...rWrist),
      elbow,
      restPos: new THREE.Vector3(...RH),
      restQuat: new THREE.Quaternion(),
      knobPos: new THREE.Vector3(...knobKey.p),
      knobQuat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...knobKey.r)),
      lens: lensMat,
    },
  });
}

/**
 * The MP5A3 (mp5Model.ts: the Blender model as it is), with the hands added: the right round the
 * walnut grip, the left under the slim handguard. Aimed through the rear drum's aperture at the
 * hooded front post (iron sights: no reticle).
 */
function buildMp5(mats: Materials): GunModel {
  const g = new THREE.Group();
  const { gun: body, bolt: boltPart, puller, mag } = buildMp5Parts();
  body.position.y = MP5_BODY_Y; // its origin on the sight line
  g.add(body);
  const b = new PartBuilder();

  // Right hand round the grip, the index finger on the trigger and the thumb round the far side; it
  // stays on the grip, its forearm running back and down to the elbow
  const right = posedHand('mp5Right');
  const rightStart = new THREE.Vector3(...gloveHand(b, mats, right));
  bake(b, body);
  const rightArm = new ViewArm(mats, 1, palmOf(right.geo.skeleton));
  body.add(rightArm.group);
  rightArm.lay(rightStart, new THREE.Vector3(0.148, -0.265, 0.383).sub(rightStart));

  // Left hand under the handguard. It lets go to change the magazine (and, from empty, to pull the
  // cocking handle), and opens as it lets go.
  const HAND: V3 = [-0.02, -0.045, -0.29];
  const elbow: V3 = [-0.4, -0.4, 0.1];
  const left = posedHand('mp5Left');
  const lh = new PartBuilder();
  const wrist = gloveHand(lh, mats, left);
  const handGrip = handGroup(lh, HAND);
  const lo = new PartBuilder();
  gloveHand(lo, mats, posedHand('mp5Open'));
  const handOpen = handGroup(lo, HAND);
  const hand = new THREE.Group();
  hand.position.set(...HAND);
  handGrip.position.set(0, 0, 0);
  handOpen.position.set(0, 0, 0);
  handOpen.visible = false;
  const handMag = handShape(mats, 'mp5Mag', left, HAND); // round the magazine's foot
  const handCharge = handShape(mats, 'mp5Charge', left, HAND); // hooked over the cocking handle
  hand.add(handGrip, handOpen, handMag, handCharge);
  const arm = new ViewArm(mats, -1, palmOf(left.geo.skeleton));
  body.add(hand, arm.group);

  const dropMag = mag.clone();
  const dropRound = dropMag.getObjectByName('round') ?? null;
  dropMag.visible = false;
  body.add(dropMag);

  // The rear sight's drum, which fades aiming (its own material: the soldiers' and the stand-in's stay solid)
  const rear = body.getObjectByName('rear_sight') as THREE.Mesh | undefined;
  let peep: THREE.Material | undefined;
  if (rear) {
    peep = (rear.material as THREE.Material).clone();
    peep.transparent = true;
    rear.material = peep;
    rear.renderOrder = 1;
  }

  const eject = new THREE.Object3D();
  eject.position.set(...MP5_EJECT);
  eject.rotation.x = -Math.PI / 2; // the case's bullet end faces forward
  body.add(eject);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(...MP5_MUZZLE);
  body.add(muzzle);
  const flash = new MuzzleFlash();
  muzzle.add(flash.group);

  // Reload: the gun rolls a little to the right, the well towards the left hand, which lets go of
  // the handguard, takes the curved magazine by its foot and pulls it out down its rake, lets it
  // fall, fetches a new one from the vest and pushes it up into the well until it latches. From
  // empty the gun then turns its left side up and the hand goes forward to the cocking handle,
  // hooks it, pulls it all the way back and lets it fly (the bolt slams home), then takes the
  // handguard again. The gun is light: it settles quickly after each turn and jolts as the magazine
  // seats and as the bolt slams home.
  const leftSk = left.geo.skeleton;
  const palm: V3 = [-leftSk.Z[0], -leftSk.Z[1], -leftSk.Z[2]];
  const fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const pivot = new THREE.Vector3(...right.geo.skeleton.at(0, 0, 0)).add(body.position);
  const magKey = (along = 0, by: V3 = [0, 0, 0]) => heldAs('mp5Mag', left, HAND, add3([0, -0.87 * along, -0.49 * along], by)); // `along`: down the magazine's rake
  const charge = (by?: V3) => heldAs('mp5Charge', left, HAND, by);
  const PULL = 0.1; // the cocking handle pulled all the way back
  const restRot: V3 = [0, 0, 0];
  const pouchRot = aimHand(palm, fore, [-0.3, 0.3, -0.9], [-0.3, -0.8, 0.5]);
  const magPose: Pose = { p: [-0.01, 0.025, 0.02], r: [0.16, 0.1, -0.4] }; // rolled right, muzzle up a little: the well towards the hand
  const rackPose: Pose = { p: [0.005, 0.04, -0.01], r: [0.16, 0.42, -0.2] }; // turned the other way: its left side, and the cocking handle, in view
  const chargeFore = fromView(rackPose, [-0.2, -0.96, 0.18]);
  const POUCH = fromViewPoint(turnedAbout(magPose, pivot), [-0.4, -0.42, 0.1], MP5_BODY_Y); // on the vest, below the view
  const plan: ReloadPlan = {
    keys: [
      { t: 0, p: HAND, r: restRot },
      { t: 0.03, p: add3(HAND, [-0.02, -0.05, 0.03]), r: restRot }, // lets go
      { t: 0.09, ...magKey(0.012, [-0.004, 0, 0]) }, // to the magazine's foot
      { t: 0.12, ...magKey() }, // takes it (and presses the paddle)
      { t: 0.19, ...magKey(0.1) }, // pulls it out
      { t: 0.27, p: POUCH, r: pouchRot }, // down out of view
      { t: 0.35, p: POUCH, r: pouchRot }, // a new magazine from the vest
      { t: 0.45, ...magKey(0.09) }, // under the well
      { t: 0.5, ...magKey(0.005) }, // up into it
      { t: 0.53, ...magKey() }, // latched
      { t: 0.56, ...magKey() },
      { t: 0.62, ...charge([-0.02, -0.03, -0.02]), f: chargeFore }, // up to the cocking handle, open
      { t: 0.66, ...charge(), f: chargeFore }, // hooked over it
      { t: 0.74, ...charge([0, 0, PULL]), f: chargeFore }, // pulled all the way back
      { t: 0.78, ...charge([-0.01, -0.01, PULL + 0.004]), f: chargeFore }, // let go: it flies home
      { t: 0.84, ...charge([-0.05, -0.06, 0.03]), f: chargeFore },
      { t: 0.92, p: add3(HAND, [-0.02, -0.02, 0.05]), r: restRot }, // back under the handguard
      { t: 1, p: HAND, r: restRot },
    ],
    holdKey: 9,
    seated: 0.56,
    oldMag: [0.12, 0.2],
    drop: 0.2,
    dropVel: [0, -0.5, -0.12],
    thrown: null,
    newMag: [0.35, 0.53],
    pull: { key: 12, span: [0.66, 0.78], max: PULL },
    gunKeys: [
      { t: 0, ...REST },
      { t: 0.08, ...magPose },
      { t: 0.5, p: [-0.01, 0.027, 0.02], r: [0.17, 0.11, -0.42] },
      { t: 0.56, p: [-0.01, 0.022, 0.02], r: [0.13, 0.08, -0.34] },
      { t: 0.63, ...rackPose },
      { t: 0.78, ...rackPose },
      { t: 0.86, p: [0.005, 0.02, -0.005], r: [0.08, 0.2, -0.1] },
      { t: 1, ...REST },
    ],
    slam: 0.785, // the bolt slams forward
    // Open as it reaches for the magazine, round its foot while it holds one, open on the way up,
    // hooked on the cocking handle, open again as it lets go and goes back
    shapes: [[0.03, 0.09, 1], [0.09, 0.56, 2], [0.56, 0.62, 1], [0.62, 0.8, 3], [0.8, 0.9, 1]],
    heft: {
      freq: 3.4,
      damping: 0.5,
      hits: [
        { t: 0.03, ...LET_GO_SAG }, // the left hand lets go
        { t: 0.53, p: [0.15, 0.06, 0], r: [0.45, 0, -0.3] }, // the magazine seats
        { t: 0.69, p: [0, 0, 0.1], r: [-0.2, -0.12, 0.25] }, // the cocking handle drags it back
        { t: 0.785, p: [0, -0.1, -0.08], r: [-0.6, 0, 0] }, // the bolt slams home
        { t: 0.985, ...TACTICAL_CATCH }, // caught by the left hand
      ],
    },
  };

  return finish({
    id: 'mp5',
    group: g,
    body,
    // From the hip a little higher than the rifle's grip, so its top shows; aimed, a cheek on the stock
    hip: new THREE.Vector3(0.13, -0.135, -0.2),
    ads: new THREE.Vector3(0, 0, -MP5_EYE - MP5_SIGHT.rear),
    mag,
    dropMag,
    dropRound,
    hand,
    handShapes: [handGrip, handOpen, handMag, handCharge],
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller,
    knob: null,
    bolt: { part: boltPart, front: MP5_BOLT.front, rear: 0, plain: true },
    cycle: 0.06,
    action: null,
    lockBack: 0, // no hold-open: the bolt closes on an empty magazine
    eject,
    ejectDir: new THREE.Vector3(1, 0.3, -0.2).normalize(),
    muzzle,
    flash,
    reticle: null,
    peep,
    kick: 0.6, // a 9 mm round from a roller-delayed gun: it barely moves
    pivot,
    rightArm: null,
    plan,
  });
}
/** How far behind the rear sight's aperture the eye sits, aiming (m): a cheek on the stock. */
const MP5_EYE = 0.06;
/** How much of the rear drum fades away aiming: a faint ring of it is left round the front sight. */
const PEEP_FADE = 0.93;

/**
 * The Remington 870 (shotgunModel.ts: the Blender model as it is), with the hands added: the right
 * round the stock's pistol grip, the left under the fore-end, which it pulls back and pushes home
 * after every shot (the pump: PumpRig). Aimed down the vent rib at the beads (no rear sight: the
 * eye on the stock is the rear sight). Reloaded a shell at a time through the loading port under
 * the receiver (the stages of PumpRig).
 */
function buildShotgun(mats: Materials): GunModel {
  const g = new THREE.Group();
  const { gun: body, slide, bolt } = buildShotgunParts();
  body.position.y = SG_BODY_Y; // its origin on the sight line
  g.add(body);
  const b = new PartBuilder();

  // Right hand round the grip, the index finger on the trigger and the thumb over the wrist; its
  // forearm runs back and down to the elbow
  const right = posedHand('shotgunRight');
  const rightStart = new THREE.Vector3(...gloveHand(b, mats, right));
  bake(b, body);
  const rightArm = new ViewArm(mats, 1, palmOf(right.geo.skeleton));
  body.add(rightArm.group);
  rightArm.lay(rightStart, new THREE.Vector3(0.15, -0.27, 0.42).sub(rightStart));

  // Left hand under the fore-end. It works the pump with it; it lets go to load a shell, and opens as it does.
  const HAND: V3 = SG_LEFT_AT;
  const elbow: V3 = [-0.4, -0.42, 0];
  const left = posedHand('shotgunLeft');
  const lh = new PartBuilder();
  const wrist = gloveHand(lh, mats, left);
  const handGrip = handGroup(lh, HAND);
  const lo = new PartBuilder();
  gloveHand(lo, mats, posedHand('shotgunOpen'));
  const handOpen = handGroup(lo, HAND);
  const hand = new THREE.Group();
  hand.position.set(...HAND);
  handGrip.position.set(0, 0, 0);
  handOpen.position.set(0, 0, 0);
  handOpen.visible = false;
  const handShell = handShape(mats, 'shotgunShell', left, HAND); // a shell between the thumb and fingers
  hand.add(handGrip, handOpen, handShell);
  const arm = new ViewArm(mats, -1, palmOf(left.geo.skeleton));
  body.add(hand, arm.group);

  // The shell the hand brings (the reload's "magazine"): seen only while held (see update)
  const shell = new THREE.Group();
  const [hullGeo, headGeo] = shellGeometries();
  const [hullMat, brassMat] = shellMaterials();
  shell.add(new THREE.Mesh(hullGeo, hullMat), new THREE.Mesh(headGeo, brassMat));
  shell.position.set(...SG_SHELL_HELD);
  shell.visible = false;
  body.add(shell);
  const noMag = new THREE.Object3D(); // nothing falls out of it
  body.add(noMag);

  const eject = new THREE.Object3D();
  eject.position.set(...SG_EJECT);
  eject.rotation.y = Math.PI / 2; // the hull flies out sideways, its brass head first
  body.add(eject);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(...SG_MUZZLE);
  body.add(muzzle);
  const flash = new MuzzleFlash();
  muzzle.add(flash.group);

  // Reload, a shell at a time: the gun comes up and rolls to the right, the loading port under the
  // receiver towards the left hand, which lets go of the fore-end and goes down to the belt. For
  // each shell it takes one there, brings it up under the port, pushes it up through it and forward
  // into the magazine tube with the thumb, and goes back for the next. Then the hand comes back to
  // the fore-end and the gun down to where it is held. From empty, after the first shell the hand
  // goes back to the fore-end and pumps the action, chambering it, then the gun comes up again for
  // the rest (shellStages). The gun is heavy: it settles slowly.
  const leftSk = left.geo.skeleton;
  const palm: V3 = [-leftSk.Z[0], -leftSk.Z[1], -leftSk.Z[2]];
  const fore: V3 = [elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]];
  const pivot = new THREE.Vector3(...right.geo.skeleton.at(0, 0, 0)).add(body.position);
  const restRot: V3 = [0, 0, 0];
  const loadPose: Pose = { p: [-0.012, 0.03, 0.035], r: [0.16, 0.12, -0.7] }; // up, muzzle up a little, rolled right: the port towards the hand
  const pouchRot = aimHand(palm, fore, [-0.3, 0.3, -0.9], [-0.3, -0.8, 0.5]);
  const POUCH = fromViewPoint(turnedAbout(loadPose, pivot), [-0.3, -0.42, 0.05], SG_BODY_Y); // on the belt, below the view
  const shellKey = (by?: V3) => heldAs('shotgunShell', left, HAND, by);
  const heft = (hits: Heft['hits']): Heft => ({ freq: 2.8, damping: 0.55, hits });
  const stage = (keys: ReloadPlan['keys'], gunKeys: ReloadPlan['gunKeys'], shapes: ReloadPlan['shapes'], hits: Heft['hits'] = [], holdKey = 0): ReloadPlan => ({
    keys,
    holdKey,
    seated: 1,
    oldMag: null,
    drop: 2, // (nothing drops)
    dropVel: [0, 0, 0],
    thrown: null,
    newMag: [2, 2], // (the shell is shown by update, not here)
    pull: null,
    gunKeys,
    slam: null,
    shapes,
    heft: heft(hits),
  });
  const enter = stage(
    [
      { t: 0, p: HAND, r: restRot },
      { t: 0.18, p: add3(HAND, [-0.02, -0.045, 0.03]), r: restRot }, // lets go of the fore-end
      { t: 1, p: POUCH, r: pouchRot }, // down to the shells on the belt
    ],
    [{ t: 0, ...REST }, { t: 0.75, ...loadPose }, { t: 1, ...loadPose }],
    [[0.12, 1.01, 1]],
    [{ t: 0.18, ...LET_GO_SAG }], // it sags onto the right hand as the left lets go
  );
  const SHELL_HELD: [number, number] = [0.16, 0.74];
  const shellPlan = stage(
    [
      { t: 0, p: POUCH, r: pouchRot },
      { t: 0.16, p: POUCH, r: pouchRot }, // takes a shell
      { t: 0.48, ...shellKey([-0.012, -0.06, 0.05]) }, // up, under the port
      { t: 0.6, ...shellKey() }, // the shell's nose into the port
      { t: 0.74, ...shellKey([0, 0.02, -0.04]) }, // the thumb pushes it up and forward into the tube: it clicks past the latch
      { t: 0.82, ...shellKey([-0.008, -0.012, -0.03]) }, // lets go
      { t: 1, p: POUCH, r: pouchRot }, // back down for the next
    ],
    // rolled a little further, the port offered to the shell coming up, then back as it clicks home
    [{ t: 0, ...loadPose }, { t: 0.5, p: add3(loadPose.p, [0.002, -0.006, 0]), r: add3(loadPose.r, [0.03, 0.02, -0.07]) }, { t: 0.8, p: add3(loadPose.p, [0, 0.002, 0]), r: add3(loadPose.r, [0.01, 0, -0.015]) }, { t: 1, ...loadPose }],
    [[0, 0.14, 1], [0.14, 0.78, 2], [0.78, 1.01, 1]],
    [{ t: 0.74, p: [0, 0.05, -0.04], r: [0.25, 0, 0] }], // the shell clicks home
    3,
  );
  const exit = stage(
    [
      { t: 0, p: POUCH, r: pouchRot },
      { t: 0.72, p: add3(HAND, [-0.02, -0.04, 0.035]), r: restRot }, // back up to the fore-end
      { t: 1, p: HAND, r: restRot }, // and takes it
    ],
    settleInHolds([{ t: 0, ...loadPose }, { t: 0.3, ...loadPose }, { t: 1, ...REST }]),
    [[0, 0.86, 1]],
    [{ t: 0.9, ...TACTICAL_CATCH }], // caught by the left hand
  );
  const rack = stage(
    [
      { t: 0, p: POUCH, r: pouchRot },
      { t: 0.36, p: add3(HAND, [-0.02, -0.04, 0.035]), r: restRot }, // up to the fore-end
      { t: RACK_PUMP[0], p: HAND, r: restRot }, // takes it, and pumps (update adds the pump's travel)
      { t: 1, p: HAND, r: restRot },
    ],
    settleInHolds([{ t: 0, ...loadPose }, { t: 0.38, p: [-0.004, 0.012, 0.012], r: [0.08, 0.04, -0.2] }, { t: 1, ...REST }]),
    [[0, 0.42, 1]],
    [
      { t: RACK_PUMP[0], ...TACTICAL_CATCH }, // the left hand takes the fore-end
      { t: RACK_PUMP[0] + 0.85 * (RACK_PUMP[1] - RACK_PUMP[0]), p: [0, -0.04, -0.1], r: [-0.45, 0, 0] }, // the slide slams home
    ],
  );
  const model = finish({
    id: 'shotgun',
    group: g,
    body,
    // From the hip low and to the right, the long barrel reaching into the view; aimed, the eye on
    // the stock behind the receiver, a little above the rib (SG_EYE_HIGH)
    hip: new THREE.Vector3(0.12, -0.13, -0.2),
    ads: new THREE.Vector3(0, -SG_EYE_HIGH, -SG_EYE),
    mag: shell,
    dropMag: noMag,
    dropRound: null,
    hand,
    handShapes: [handGrip, handOpen, handShell],
    arm,
    wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...HAND)),
    forearm: new THREE.Vector3(...fore),
    puller: new THREE.Object3D(),
    knob: null,
    bolt: null,
    cycle: 0, // the pump works the action, not the shot
    action: null,
    lockBack: 0,
    eject,
    ejectDir: new THREE.Vector3(1, 0.45, 0.15).normalize(),
    muzzle,
    flash,
    reticle: null,
    kick: 1.5, // a 12 gauge load: the muzzle flips up hard
    pivot,
    rightArm: null,
    plan: enter,
  });
  const stages = { enter: model.tactical, shell: readyReload(shellPlan, model.forearm), exit: readyReload(exit, model.forearm), rack: readyReload(rack, model.forearm) };
  stages.enter = readyReload(model.plan, model.forearm); // (with its holds settled by finish)
  // The shell in the hand: placed by the `shell` stage's hold key, not the main plan's
  const held = stages.shell;
  const hold = new THREE.Matrix4().compose(held.keyPos[shellPlan.holdKey], held.keyQuat[shellPlan.holdKey], new THREE.Vector3(1, 1, 1));
  model.magHold = hold.invert().multiply(model.magRest);
  model.pump = { slide, bolt, travel: SG_FORE.travel, stages, shellHeld: SHELL_HELD };
  return model;
}
/** How far behind the receiver's back the eye sits, aiming (m): the cheek on the comb, looking down the rib. */
const SG_EYE = 0.22;
/**
 * ...and how far above the rib's line (m): a shotgun is pointed, not aimed, with the eye a little
 * above the rib, the front bead seen just over the mid bead (and the pattern centred a touch over
 * the front bead, as a field gun's is). It also shows the receiver over the hand on the wrist.
 */
const SG_EYE_HIGH = 0.007;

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
const bump = (x: number, at: number, width: number) => smooth(1 - Math.abs(x - at) / width);
const HOLSTER_END = 0.32; // first part of the existing switch time, before the next weapon rises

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
  private recoil = new Recoil();
  private lowering = false;
  private fromPosition = new THREE.Vector3();
  private fromRotation = new THREE.Euler();
  private flashLight = new THREE.PointLight(0xffb878, 0, 1.2, 2); // the flash lighting the gun and hands
  // The sun on the gun and hands: follows the real sun's direction and dims in shade (setSunlight)
  private key = new THREE.DirectionalLight(0xfff0d8, KEY_INTENSITY);
  private sky = new THREE.HemisphereLight(0xe8eeff, 0x6b5a40, SKY_INTENSITY); // sky above, sand below
  private probes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private lastReload: number | null = null;
  private droppedMag: WeaponId | null = null;
  private heldAt = new Heave(); // where a gun with heft is, following its reload's gun keys
  private reloadLook = new ReloadLook(); // the head following the reload's work (reloadLife.ts)
  private lookHits: Heft['hits'] = []; // ...jolted by the gun's hits this frame
  private lookRoll = 0; // ...and the gun's roll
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
  private knobRest = new THREE.Vector3();
  private knobNow = new THREE.Vector3();
  private m4 = new THREE.Matrix4();
  /** The sniper scope's picture (renderScope): the world drawn from your eye at the scope's zoom. Made by warmUp (scopePicture). */
  private scopeTarget: THREE.WebGLRenderTarget | null = null;
  private scopeCam = new THREE.PerspectiveCamera(5, 1, 0.1, 1200);
  private scopeOn = 0; // how far the lens shows the picture (0: dark glass)
  private shoulders = [new THREE.Object3D(), new THREE.Object3D()]; // right, left (camera space)
  private arms = new Map<THREE.Object3D, ViewArm[]>(); // each gun's arms, and the grenade's
  private butts = new Map<THREE.Object3D, THREE.Vector3>(); // the long guns' butts (the middle of the butt plate, gun space)
  private buttShoulder = new THREE.Object3D(); // a long gun's right shoulder (camera space): SHOULDER_R, moved as the butt moves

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
      ...rifleMaterials(),
      gripDark: withSurface(std({ color: 0x232426, roughness: 0.9 }), 'dots', 0.9),
      pistolSlide: withSurface(std({ color: 0x3c3f44, roughness: 0.46, metalness: 0.5 }), 'nitride', 0.18),
      pistolFrame: withSurface(std({ color: 0x1d1e20, roughness: 0.66 }), 'polymer', 0.5),
      brass: withSurface(std({ color: 0xc9a04a, roughness: 0.3, metalness: 0.85 }), 'steel', 0.15),
      copper: withSurface(std({ color: 0xb06a3c, roughness: 0.32, metalness: 0.8 }), 'steel', 0.15),
      glove: withSurface(std({ color: 0x3e352a, roughness: 0.92 }), 'fabric', 0.6),
      gloveGuard: withSurface(std({ color: 0x262421, roughness: 0.62 }), 'polymer', 0.35),
      gloveTrim: withSurface(std({ color: 0x4a3f31, roughness: 0.97 }), 'fabric', 0.9),
      sleeve: withUniform(std({ color: 0xffffff, roughness: 0.92 }), 0, 0.9), // the uniform's desert camo, as on your own body (Soldier.ts)
    };
    this.guns = {
      rifle: buildRifle(materials),
      pistol: buildPistol(materials),
      sniper: buildSniper(materials, sniperMaterials()),
      mp5: buildMp5(materials),
      shotgun: buildShotgun(materials),
    };
    for (const g of Object.values(this.guns)) {
      // Each hand shape gets its own materials, dithered (alphaHash), so one can dissolve into the
      // next (see pose). They are dithered from the start, so warmUp compiles them as they'll be drawn.
      for (const shape of [...g.handShapes, ...(g.sniper?.shapes ?? [])])
        shape.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const m = (o.material as THREE.Material).clone();
          m.alphaHash = true;
          o.material = m;
        });
      g.group.visible = false;
      this.root.add(g.group);
      this.pose(g, null, false);
    }
    this.nade = new GrenadeView(materials);
    this.nade.group.visible = false;
    this.root.add(this.nade.group);
    // The shoulders, beside and below the camera: every arm's upper arm runs to its own
    this.shoulders[0].position.set(...SHOULDER_R);
    this.shoulders[1].position.set(-SHOULDER_R[0], SHOULDER_R[1], SHOULDER_R[2]);
    this.camera.add(...this.shoulders);
    this.camera.add(this.buttShoulder);
    const gloves = new Set([materials.glove, materials.gloveGuard, materials.gloveTrim]);
    for (const g of [...Object.values(this.guns), this.nade]) {
      const long = 'id' in g && g.id !== 'pistol';
      if (long) this.butts.set(g.group, buttOf(g.group, gloves));
      const arms: ViewArm[] = [];
      g.group.traverse((o) => {
        const arm = o.userData.viewArm as ViewArm | undefined;
        if (!arm) return;
        arm.shoulder = arm.side < 0 ? this.shoulders[1] : long ? this.buttShoulder : this.shoulders[0];
        arms.push(arm);
      });
      this.arms.set(g.group, arms);
    }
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
    // The scope's picture, made now (and cleared once, so the card sets it up) instead of at the first look through it
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.scopePicture());
    renderer.clear();
    renderer.setRenderTarget(before);
  }

  dispose() {
    this.scopeTarget?.dispose();
    this.scopeTarget = null;
    releaseScene(this.scene);
  }

  /** The sniper scope's picture (scopeTarget), made the first time it's wanted and shown on the rear lens. */
  private scopePicture(): THREE.WebGLRenderTarget {
    if (!this.scopeTarget) {
      // The scope renders the whole world a second time; 512 px and 2× MSAA retain a clear reticle
      // view while substantially reducing the extra scoped render's pixel and resolve cost.
      this.scopeTarget = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, samples: 2 });
      this.guns.sniper.sniper!.lens.uniforms.map.value = this.scopeTarget.texture;
    }
    return this.scopeTarget;
  }

  /** Sky lighting for the guns (the level's environment map), so metal reflects the sky. */
  setEnvironment(env: THREE.Texture) {
    this.scene.environment = env;
    this.scene.environmentIntensity = ENV_INTENSITY;
  }

  set visible(v: boolean) {
    this.root.visible = v;
  }

  /**
   * How far the scope's picture shows (0..1): looking through the sniper rifle's scope. The engine
   * draws the picture (renderScope) only while it does.
   */
  get scoped(): number {
    return this.gun.sniper ? this.scopeOn : 0;
  }

  /**
   * How the head is turned by a reload: pitch (x), yaw (y) and roll (z) in rad, added to the view.
   * The view only: shots still go where you aim.
   */
  get look(): THREE.Vector3 {
    return this.reloadLook.rot;
  }

  /**
   * Draws the sniper scope's picture: `scene` from `cam` (the world camera: the eye), magnified
   * `zoom` times over the hip view (vertical FOV `baseFov`, degrees). The rear lens shows the part
   * of the world that it covers on screen at that zoom: its half-height on screen (the lens's size
   * over the eye relief, through this view's FOV) is that much narrower in the world.
   */
  renderScope(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, baseFov: number, zoom: number) {
    const s = this.gun.sniper;
    if (!s) return;
    const picture = this.scopePicture();
    const rad = THREE.MathUtils.degToRad;
    const onScreen = SCOPE.lensR / EYE_RELIEF / Math.tan(rad(this.camera.fov) / 2); // the lens's half-height, a share of the screen's
    const sc = this.scopeCam;
    sc.fov = THREE.MathUtils.radToDeg(2 * Math.atan((onScreen * Math.tan(rad(baseFov) / 2)) / zoom));
    sc.near = cam.near;
    sc.far = cam.far;
    sc.layers.mask = cam.layers.mask;
    sc.updateProjectionMatrix();
    cam.updateMatrixWorld();
    cam.matrixWorld.decompose(sc.position, sc.quaternion, sc.scale);
    sc.updateMatrixWorld();
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(picture);
    renderer.clear();
    renderer.render(scene, sc);
    renderer.setRenderTarget(before);
  }

  /**
   * Poses the sniper rifle's bolt and the right hand for bolt cycle progress `u` (null: closed, the
   * hand on the grip; boltCycle.ts). On the knob the hand moves with the bolt; on its way there and
   * back it lifts a little over the stock, and one shape dissolves into the other. Returns how far
   * the hand is towards the knob (0..1), which rolls the gun a little.
   */
  private poseSniper(s: SniperRig, u: number | null): number {
    const { lift, back } = u === null ? { lift: 0, back: 0 } : boltAt(u);
    s.bolt.position.set(s.boltHome.x, s.boltHome.y, s.boltHome.z + back * SNIPER_BOLT.travel);
    s.bolt.rotation.set(0, 0, lift * SNIPER_BOLT.lift);
    const k = u === null ? 0 : handOnBolt(u);
    // The hand on the knob: its key with the bolt closed, carried with the knob as the bolt turns
    // and slides. It turns only a share of the bolt's lift (BOLT_HAND_ROLL) about the knob: turned
    // all the way about the bore with it, the hand's upper part swung into the receiver and rail
    const turn = this.m.makeTranslation(s.boltHome.x, s.boltHome.y, s.boltHome.z + back * SNIPER_BOLT.travel);
    turn.multiply(this.m2.makeRotationZ(lift * SNIPER_BOLT.lift)).multiply(this.m3.makeTranslation(-s.boltHome.x, -s.boltHome.y, -s.boltHome.z));
    const rest = this.knobRest.set(...SNIPER_BOLT.handle.knob).add(s.boltHome);
    const now = this.knobNow.copy(rest).applyMatrix4(turn);
    const follow = this.m4.makeTranslation(now.x, now.y, now.z);
    follow.multiply(this.m2.makeRotationZ(BOLT_HAND_ROLL * lift * SNIPER_BOLT.lift)).multiply(this.m3.makeTranslation(-rest.x, -rest.y, -rest.z));
    const onKnob = this.m3.compose(s.knobPos, s.knobQuat, this.one).premultiply(follow);
    onKnob.decompose(this.v, this.q, this.v2);
    s.hand.position.lerpVectors(s.restPos, this.v, k);
    s.hand.position.y += 0.025 * Math.sin(Math.PI * k);
    s.hand.quaternion.slerpQuaternions(s.restQuat, this.q, k);
    // Round the grip, or on the knob: the one showing stays whole, the other dissolves in over it
    const w = smooth((k - 0.35) / 0.3);
    const [grip, knob] = s.shapes;
    const show = (o: THREE.Object3D, opacity: number) => {
      o.visible = opacity > 0.01;
      if (o.visible) o.traverse((c) => { if (c instanceof THREE.Mesh) (c.material as THREE.Material).opacity = opacity; });
    };
    show(grip, w < 0.5 ? 1 : 2 * (1 - w));
    show(knob, w < 0.5 ? 2 * w : 1);
    // The forearm, from the wrist to an elbow that follows the wrist most of the way
    const wristAt = this.v.copy(s.wrist).applyQuaternion(s.hand.quaternion).add(s.hand.position);
    const elbow = this.v2.copy(wristAt).sub(s.wristRest).multiplyScalar(0.7).add(s.elbow);
    s.arm.lay(wristAt, elbow.sub(wristAt), s.hand.quaternion);
    return k;
  }

  /** Put the outgoing weapon away from its actual pose, even midway through a reload or draw. */
  holster() {
    this.fromPosition.copy(this.root.position);
    this.fromRotation.copy(this.root.rotation);
    this.lowering = true;
    this.recoil.reset();
    this.shotT = Infinity;
    this.scopeOn = 0;
    if (this.gun.sniper) this.gun.sniper.lens.uniforms.uOn.value = 0;
    this.gun.flash.hide();
    if (this.gun.reticle) this.gun.reticle.visible = false;
    this.flashLight.intensity = 0;
    this.lastReload = null;
    this.heldAt.reset();
    this.flying = null;
  }

  /** Change the visible gun below the frame, before the engine can fire it. */
  prepareDraw(id: WeaponId, progress: number) {
    if (this.lowering && progress >= HOLSTER_END) this.setGun(id);
  }

  /** Show another gun. The caller animates the switch through WeaponFrame.draw. */
  setGun(id: WeaponId) {
    this.lowering = false;
    const next = this.guns[id];
    if (next === this.gun) return;
    this.gun.group.visible = false;
    this.gun.flash.hide();
    this.pose(this.gun, null, false); // in case it was put away mid-reload
    this.gun = next;
    this.gun.group.visible = true;
    this.gun.muzzle.add(this.flashLight);
    this.recoil.reset();
    this.shotT = Infinity;
    this.flashLight.intensity = 0;
    this.lastReload = null;
    this.heldAt.reset();
    this.flying = null;
  }

  fire() {
    this.recoil.fire();
    this.shotT = 0;
    return this.gun.flash.fire(this.gun.id);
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

  /** Sample release exactly, even if it falls between frames. Carry the hand's
   * orientation into flight so the grenade doesn't jump to a random rotation. */
  grenadeRelease(cam: THREE.PerspectiveCamera, style: ThrowStyle) {
    this.nade.pose({ stage: 'throw', style, t: GRENADE.releaseAt });
    this.scene.updateMatrixWorld();
    const grenade = this.nade.grenade;
    const pos = this.viewToWorld(grenade.getWorldPosition(new THREE.Vector3()), cam);
    const quat = cam.getWorldQuaternion(new THREE.Quaternion()).multiply(grenade.getWorldQuaternion(this.q));
    return { pos, quat };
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
    const u = THREE.MathUtils.clamp((r - keys[i].t) / (keys[i + 1].t - keys[i].t), 0, 1);
    const flow = rl.plan.heft !== null;
    curve(keys, rl.keyPos, r, flow, pos);
    if (flow) rotationAt(keys, rl.keyQuat, i, u, quat);
    else quat.slerpQuaternions(rl.keyQuat[i], rl.keyQuat[i + 1], smooth(u));
    if (fore) curve(keys, rl.keyFore, r, flow, fore).normalize();
  }

  /** Lays the right forearm from its wrist, taking only part of the reload's turn `rot` of the gun. */
  private placeRightArm(ra: RightArm, rot: THREE.Vector3) {
    const back = this.q.setFromEuler(this.e.set(rot.x, rot.y, rot.z)).invert();
    const turn = this.qArm.identity().slerp(back, 1 - ra.follow);
    ra.arm.lay(ra.wrist, this.v2.copy(ra.fore).applyQuaternion(turn));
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
  private pose(gun: GunModel, r: number | null, empty: boolean, rl: Reload = gun, reloadTime = 1, pumped = 0) {
    const plan = rl.plan;
    const { hand, mag, dropMag } = gun;
    // The left hand, and the forearm from its wrist to the elbow (on a pump it goes back with it: `pumped`, m)
    const fore = this.v2;
    if (r === null) {
      hand.position.copy(gun.keyPos[0]);
      hand.quaternion.copy(gun.keyQuat[0]);
      fore.copy(gun.keyFore[0]);
    } else this.handAt(rl, r, hand.position, hand.quaternion, fore);
    hand.position.z += pumped;
    // Its shape: gripping the gun, or open, holding a magazine, on the slide... (the shapes share
    // the wrist, so one is swapped for another in place)
    // The shape that was showing dissolves into the new one over HAND_FADE seconds, on top of it
    const { shape, from, w } = handShapeAt(plan.shapes, r, HAND_FADE / reloadTime);
    gun.handShapes.forEach((h, k) => {
      h.visible = k === shape || (k === from && w > 0);
      const opacity = k === shape ? 1 : smooth(w);
      if (h.visible) h.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).opacity = opacity; });
    });
    const start = this.v.copy(gun.wrist).applyQuaternion(hand.quaternion).add(hand.position);
    gun.arm.lay(start, fore, hand.quaternion);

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
    const cycled = act ? (this.shotT < act.time ? gun.cycle * slideCycle(this.shotT / act.time) : 0) : gun.cycle * Math.min(1, this.recoil.kick * 1.3);
    const back = Math.max(cycled, locked, pulled);
    if (act) {
      // The barrel rides back locked to the slide for 3 mm, then its breech drops; the slide stop
      // is up while the slide is locked back
      act.barrel.position.z = PISTOL_NOSE + Math.min(back, 0.003);
      act.barrel.rotation.x = 0.035 * smooth((back - 0.003) / 0.006);
      act.stop.rotation.x = locked > 0 && back >= locked - 1e-4 ? -0.09 : 0;
      act.hammer.rotation.x = 1.4 * smooth(back / 0.018); // pushed back, then ridden over
    }
    if (gun.knob) {
      // the knob swings out as the hand reaches it, and folds back once it has let go
      const f = pull?.fold;
      const out = f && r !== null ? smooth((r - f[0]) / (f[1] - f[0])) * (1 - smooth((r - f[2]) / (f[3] - f[2]))) : 0;
      gun.knob.rotation.y = RIFLE_CHARGER.folded * (1 - out);
    }
    if (gun.bolt) {
      gun.puller.position.z = pulled; // the charging handle stays home when the bolt cycles or locks
      const { part, front, rear, plain } = gun.bolt;
      if (plain) part.position.z = back;
      else {
        part.position.z = front + back;
        part.scale.z = Math.max(1e-4, (rear - part.position.z) / BOLT_LEN);
        part.visible = part.position.z < rear;
      }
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
    at.y -= (plan.fall ?? 6) * s * s; // falls (in view space: a short moment)
    const turn = this.q.copy(fly.quat).multiply(this.q2.setFromEuler(this.e.set(-5 * s, 0, 3 * s)));
    this.m2.compose(at, turn, this.one);
    this.m.copy(held).invert().multiply(this.m2).decompose(gun.dropMag.position, gun.dropMag.quaternion, gun.dropMag.scale);
    gun.dropMag.visible = true;
  }

  /**
   * Once the gun is placed: a long gun's right shoulder moves as its butt has moved from where it is
   * at the hip, and every arm shown follows its shoulder (the arms that stay put on the gun only
   * move this way; the others were laid as they were posed).
   */
  private relayArms() {
    const group = this.nadeOut ? this.nade.group : this.gun.group;
    const butt = this.butts.get(group);
    if (butt) {
      this.root.updateMatrix();
      this.buttShoulder.position.set(...SHOULDER_R).add(this.v.copy(butt).applyMatrix4(this.root.matrix)).sub(butt).sub(this.gun.hip);
    }
    for (const arm of this.arms.get(group) ?? []) arm.relay();
  }

  update(dt: number, f: WeaponFrame) {
    const gun = this.gun;
    // The head follows the left hand doing the reload (where it was drawn last frame), rolls a
    // little with the gun and is jolted by its hits
    const working = f.reload !== null && !f.grenade && !this.lowering;
    this.reloadLook.step(dt, working ? this.camera.worldToLocal(this.v.setFromMatrixPosition(gun.hand.matrixWorld)) : null, this.lookRoll, this.lookHits);
    this.lookHits = [];
    if (this.lowering) {
      const t = smooth(f.draw / HOLSTER_END);
      this.root.position.copy(this.fromPosition);
      this.root.position.y -= 0.34 * t;
      this.root.rotation.copy(this.fromRotation);
      this.root.rotation.x -= 0.72 * t;
      this.root.rotation.z -= 0.18 * t;
      this.relayArms();
      return;
    }
    // The grenade in hand, or the gun
    this.nadeOut = f.grenade !== null;
    gun.group.visible = !this.nadeOut;
    this.nade.group.visible = this.nadeOut;
    if (f.grenade) this.nade.pose(f.grenade);
    // A red dot is only seen when looking through the sight
    if (gun.reticle) gun.reticle.visible = f.ads > SIGHTS_UP;
    // A peep sight blurs away as it comes up to the eye, which looks through it at the front post
    if (gun.peep) {
      gun.peep.opacity = 1 - PEEP_FADE * smooth((f.ads - SIGHTS_UP) / (1 - SIGHTS_UP));
      gun.peep.depthWrite = gun.peep.opacity > 0.99;
    }
    // Kick recovery
    this.recoil.update(dt);
    this.shotT += dt;
    this.flashLight.intensity = 0.16 * gun.flash.update(dt);

    // Bob, sway behind the mouse (which also rolls the gun into the turn), landing dip and sprint
    // carry: springs, so each eases in and out (viewMotion.ts)
    const m = f.motion;
    const { bx, by, sprint: sprintT, dip: landDip, roll } = m;
    const sway = { x: m.swayX, y: m.swayY };

    // Lift on an arc, uncanting the wrist as the sights settle.
    const draw = smooth((f.draw - HOLSTER_END) / (1 - HOLSTER_END));
    const lower = 1 - draw;
    const arc = 4 * draw * lower;
    const lift = by + 0.0025 * m.breath - landDip * 0.03 - lower * 0.31;
    const cant = roll - 0.16 * lower - 0.06 * arc;

    if (f.grenade) {
      // The grenade hands carry their own poses; the whole view still bobs, sways, comes up and
      // cants with a lean (it is held close, so a wall in front doesn't push it back)
      this.root.position.set(
        GRENADE_HIP.x + bx + sway.x - 0.025 * arc - sprintT * 0.05,
        GRENADE_HIP.y + lift + sway.y - sprintT * 0.04,
        GRENADE_HIP.z,
      );
      this.root.rotation.set(
        SPRINT_ROT.x * sprintT * 0.6 - lower * 0.6,
        SPRINT_ROT.y * sprintT * 0.4 + sway.x * 1.5,
        SPRINT_ROT.z * sprintT * 0.5 - f.lean * LEAN_CANT + cant,
      );
      this.relayArms();
      return;
    }

    // Reload (a shell-at-a-time one: the stage it is in, and how far through that)
    let r = f.reload === null ? null : Math.min(1, Math.max(0, f.reload));
    let rl = f.reloadEmpty ? gun : gun.tactical;
    let reloadTime = f.reloadTime;
    let stage: ShellStage | null = null;
    if (gun.pump && r !== null && f.shells) {
      const at = shellStageAt(r * f.reloadTime, f.shells, f.reloadEmpty);
      stage = at.stage;
      rl = gun.pump.stages[at.stage];
      r = at.u;
      reloadTime = at.time;
    }
    const drop = rl.plan.drop;
    const was = this.lastReload;
    const dropped = r !== null && was !== null && was < drop && r >= drop;
    if (dropped) this.droppedMag = gun.id;
    this.lastReload = r;
    // The pump: worked after a shot, or at the end of a reload from empty
    const pumpU = stage === 'rack' && r !== null ? (r - RACK_PUMP[0]) / (RACK_PUMP[1] - RACK_PUMP[0]) : stage === null ? (f.pump ?? null) : null;
    const pumped = gun.pump && pumpU !== null ? gun.pump.travel * pumpAt(pumpU) : 0;
    const reload = this.pose(gun, r, f.empty, rl, reloadTime, pumped);
    if (gun.pump) {
      gun.pump.slide.position.z = pumped;
      gun.pump.bolt.position.z = pumped;
      // the shell shows only while the hand holds it (it is pushed up into the receiver after)
      gun.mag.visible = stage === 'shell' && r !== null && r >= gun.pump.shellHeld[0] && r < gun.pump.shellHeld[1];
      if (gun.mag.visible) {
        this.m.compose(gun.hand.position, gun.hand.quaternion, this.one);
        this.magInHand(gun, gun.mag, this.m);
      }
      // working the pump rocks the gun back a little as the slide comes back, and jolts it as it slams home
      if (pumpU !== null && stage === null) {
        reload.pos.z += 0.012 * pumpAt(pumpU);
        reload.rot.x += 0.03 * pumpAt(pumpU) - 0.02 * bump(pumpU, 0.86, 0.08);
        reload.rot.z -= 0.05 * Math.sin(Math.PI * smooth(pumpU));
      }
    }
    // Never dead still: breath and the hand's tremor sway it through the whole reload
    if (f.reload !== null) reloadDrift(f.reload * f.reloadTime, f.reloadTime, reload.pos, reload.rot);
    if (gun.plan.heft) {
      // A gun with weight follows its keys on a spring, kicked as the magazine seats and the bolt
      // catch is hit
      const hits = r !== null && was !== null ? (rl.plan.heft?.hits ?? []).filter((h) => was < h.t && r >= h.t) : [];
      this.lookHits = hits;
      this.heldAt.step(dt, reload.pos, reload.rot, gun.plan.heft, hits);
      reload.pos.copy(this.heldAt.pos);
      reload.rot.copy(this.heldAt.rot);
    }
    // Turned at the wrist: moved so the wrist stays where the reload's keys put it
    this.lookRoll = reload.rot.z;
    if (gun.pivot) reload.pos.add(this.v.copy(gun.pivot).negate().applyEuler(this.e.set(reload.rot.x, reload.rot.y, reload.rot.z)).add(gun.pivot));
    if (gun.rightArm) this.placeRightArm(gun.rightArm, reload.rot);
    this.throwMag(gun, rl.plan, dropped, dt, reload);

    // The sniper rifle: the bolt worked after a shot, or at the end of a reload from empty; the gun
    // turns its right side to the eye while the hand is on it. Looking through the scope, its lens shows
    // the picture, darker on one side when the eye is off the scope's axis
    let boltRoll = 0;
    if (gun.sniper) {
      const span = RELOAD_BOLT[1] - RELOAD_BOLT[0];
      const fromReload = r !== null && f.reloadEmpty && r >= RELOAD_BOLT[0] && r <= RELOAD_BOLT[1] ? (r - RELOAD_BOLT[0]) / span : null;
      const u = f.bolt ?? fromReload;
      const k = this.poseSniper(gun.sniper, u);
      if (f.bolt !== null) boltRoll = k;
      // a jolt as the bolt is pushed home
      if (u !== null) boltRoll += 0.25 * bump(u, BOLT_PHASES.forward[1], 0.05);
      this.scopeOn = smooth((f.ads - 0.75) / 0.22) * (1 - Math.min(1, this.recoil.kick * 1.5));
      gun.sniper.lens.uniforms.uOn.value = this.scopeOn;
    }

    // Against a wall the gun comes back towards the chest with the muzzle up and in, so the barrel
    // never pokes into it (eased in and out: smoothstep on the engine's 0..1)
    const w = f.wall * f.wall * (3 - 2 * f.wall);
    const pos = new THREE.Vector3().lerpVectors(gun.hip, gun.ads, f.ads).add(reload.pos);
    pos.x += bx + sway.x - 0.025 * arc - sprintT * 0.05 + WALL_POSE.p[0] * w;
    pos.y += lift + sway.y - sprintT * 0.04 + WALL_POSE.p[1] * w;
    pos.z += this.recoil.kick * (0.045 - f.ads * 0.02) + WALL_POSE.p[2] * w;
    // working the bolt, the gun comes in towards the middle and turns its right side (the bolt
    // handle's) to the eye: the muzzle a little right, the right side rolled up
    pos.x -= 0.03 * boltRoll;
    pos.y += 0.01 * boltRoll;
    this.root.position.copy(pos);
    if (gun.sniper) {
      // The eye box: how far the scope is off the eye, in lens radii (each way)
      const off = gun.sniper.lens.uniforms.uOff.value as THREE.Vector2;
      off.set((pos.x - gun.ads.x) / SCOPE.lensR, (pos.y - gun.ads.y) / SCOPE.lensR).multiplyScalar(0.35);
    }

    this.root.rotation.set(
      this.recoil.kick * gun.kick * 0.07 * (1 - f.ads * 0.6) + 0.003 * m.breath + reload.rot.x + SPRINT_ROT.x * sprintT - lower * 0.6 + WALL_POSE.r[0] * w,
      this.recoil.yaw * 0.015 + reload.rot.y + SPRINT_ROT.y * sprintT + sway.x * 1.5 + WALL_POSE.r[1] * w - 0.07 * boltRoll,
      reload.rot.z + SPRINT_ROT.z * sprintT + WALL_POSE.r[2] * w - f.lean * LEAN_CANT + cant * (1 - f.ads * 0.7) + 0.35 * boltRoll,
    );
    this.relayArms();
  }

  setFov(fov: number, aspect: number) {
    this.camera.fov = fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
