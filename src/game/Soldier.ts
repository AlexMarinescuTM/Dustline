// Third-person soldier model for other players (and bots): smoothing, procedural gait and a
// ragdoll when killed.
//
// The body is built from rounded parts (capsules, spheres, boxes) merged per body part and
// material, so a soldier costs about thirty draw calls. The legs are driven by two-bone IK
// towards foot targets from a gait cycle: planted feet slide back at the speed the body moves,
// so they don't skate, and the cycle follows the direction of travel (forwards, backwards,
// strafing). The upper body keeps aiming where the player looks. On death the body parts are
// handed to a ragdoll (`ragdoll.ts`), pushed the way the killing shot travelled.
//
// The same model is the player's own body in first person (`firstPerson`, driven by `follow`):
// you see your torso, legs and boots when you look down, and the whole body casts your shadow.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PlayerSnapshot } from '../../shared/protocol';
import { LEAN_ROLL, hingeHips, rightOf, type PrimaryId } from '../../shared/constants';
import { MAP_BOXES } from '../../shared/map';
import { angleDiff, dirFromYawPitch, type Vec3 } from '../../shared/math';
import { raycastWorld } from '../../shared/physics';
import { nameTagTexture } from './textures';
import { withCloth, withUniform } from './clothTextures';
import { clothMaterial, withSoldierCloth, type ClothLook } from './soldierLook';
import { soldierRifle } from './rifleLook';
import { MP5_EJECT, MP5_MUZZLE, soldierMp5 } from './mp5Model';
import { SG_EJECT, SG_MUZZLE, soldierShotgun } from './shotgunModel';
import { MP5_SIGHT, SG_SIGHT } from './gunShapes';
import { rbox, withSurface } from './gunParts';
import { emptyPose, PoseTrack } from './interp';
import { MuzzleFlash } from './muzzleFlash';
import { PartBuilder, type V3 } from './parts';
import { J, JOINT_COUNT, Ragdoll, type RagdollPart } from './ragdoll';
import { addHead, eyeCentres, headLook } from './soldierHead';
import { eyeTexture, faceTextures, hairAt, SKIN_STRANDS, withFur, withSkin } from './faceTextures';
import { bootGeometry } from './boot';
import { ease, smoothLimb, soft, softBand } from './softShapes';
import { Recoil } from './viewMotion';
import { Footwork, spring, type FootOut, type FootXZ } from './footwork';
import { posedHand, SOLDIER_RIFLE } from './handPoses';
import {
  ArmLoft, ArmRig, bandRadius, CUFF_BAND, cuffRadius, FORE, palmOf, SHOULDER_TOP, SLEEVE_END, sleeveRadius, UPPER, type ArmJoints, type RadiusFn,
} from './armShape';
import { RIFLE_BODY_Y, RIFLE_EJECT, RIFLE_MUZZLE, RIFLE_SIGHT_Z, rifleGeometry, rifleMaterials } from './rifleModel';
import { SCOPE, SNIPER_EJECT, SNIPER_MUZZLE, sniperGeometry, sniperMaterials } from './sniperModel';
import { markBright } from './postFx';
import { SoldierDetail } from './soldierDetail';
import { SHADOW_ONLY_LAYER } from './World';

// Proportions (metres). The head centre stays at 1.6 m standing and 1.1 m crouched, where the
// server's hitboxes are (HEAD_CENTER_Y / CROUCH_HEAD_CENTER_Y).
const HIP_Y = 0.9; // hip joints above the soles, standing still
const HIP_X = 0.1; // hip joints left/right of the middle
const THIGH = 0.42;
const SHIN = 0.43;
const ANKLE_Y = 0.08; // ankle joint above the sole
const SHOT_RAISE = 0.5; // s after a shot that the rifle stays up, out of the sprint carry
const AIM_HOLD = 1.5; // s after a shot that he keeps aiming down the sights
const REACH = (THIGH + SHIN) * 0.999;
const CROUCH_DROP = 0.5; // how far the hips and upper body sink when crouching
const SHOULDER_Y = 0.5; // shoulder pivot above the hips
const HEAD_Y = 0.2; // head centre above the shoulder pivot (0.9 + 0.5 + 0.2 = 1.6)
/** A point in the rifle's body space (rifleModel.ts), where the soldier holds it aiming. */
const onRifle = (p: V3): V3 => [p[0] + SOLDIER_RIFLE[0], p[1] + SOLDIER_RIFLE[1], p[2] + SOLDIER_RIFLE[2]];
// The arms hang from their sockets in the shoulders (relative to the shoulder pivot) and reach the
// hands on the rifle with a real man's arms (armShape.ts: upper arm 31 cm, forearm 26 cm). The elbows
// are found every frame (two-bone IK, poseArms), so the hands stay on the rifle wherever it goes.
const R_SHOULDER: V3 = [0.215, -0.03, 0.01], L_SHOULDER: V3 = [-0.215, -0.03, 0.01];
/** Which way each elbow points from its shoulder: the right out and down, the left down and a little in. */
const R_POLE: V3 = [1, -0.8, 0.15], L_POLE: V3 = [0.15, -1, 0.1];
/**
 * How he holds the rifle (as rifle drills teach it):
 * - Aiming (when he fires, and while he looks through a scope): the butt in the pocket in front of
 *   his right shoulder (`pocket`: the butt pad's middle, just in front of the plate carrier's strap),
 *   the head tipped forward and over onto the stock (`head`: pitch, roll, and how far it comes
 *   forward, down and right) until the right eye is on the sight line. The rifle's height and
 *   side-to-side place come from that eye (aimPlace), so the sight is lined up for every face. The
 *   torso is turned side-on (`blade`: the left shoulder forward, so the left hand reaches the
 *   handguard) and the shoulders rolled forward (`protract`, m: right, left) and up (`shrug`).
 * - Ready (low ready): the butt stays in the pocket, the head comes up, and the muzzle drops
 *   (`pitch`) about the butt's toe (about anything higher, the butt's bottom would swing back into
 *   his chest), so the rifle points at the ground a few metres ahead.
 */
export const AIM = {
  blade: -0.6, protract: [0.02, 0.08], shrug: 0.015,
  pocket: [0.13, -0.01, -0.165] as V3,
  head: { pitch: -0.3, roll: -0.4, at: [0.02, -0.03, -0.06] as V3 },
} as const;
/**
 * The head aiming each gun. The MP5's iron sights sit low over its bore (40 mm), and its stock in
 * line with it, so its sight line is 6.4 cm closer to the butt than the BR-7's or the AWM's: with
 * the head as they have it, the butt rode that much high, on top of the shoulder. As a shooter does
 * with it, the head comes further forward and down onto the stock instead (9° more, 4.4 cm lower),
 * and the butt sits in the pocket just where the BR-7's does, so it pivots there the same way aiming
 * up or down (tests/soldier-hold.test.ts).
 */
export const AIM_HEAD = {
  rifle: AIM.head,
  sniper: AIM.head,
  mp5: { pitch: -0.45, roll: -0.4, at: [0.02, -0.0735, -0.06] as V3 },
  // The 870's stock drops below its rib (1.5 in at the comb), but less than the BR-7's sits below
  // its sight: its sight line is 1.7 cm closer to the butt, so the head comes that much lower
  shotgun: { pitch: -0.34, roll: -0.4, at: [0.02, -0.047, -0.06] as V3 },
} as const;
/**
 * Where a rifle's group sits aiming, in the shoulders' space, for a head whose right eye is at `eye`
 * (head space): the sight line through that eye, with the head where aiming puts it (AIM_HEAD), and
 * the butt pad's back at the pocket's depth.
 */
export function rifleAimAt(eye: THREE.Vector3, gun: keyof typeof GUN, out: THREE.Vector3) {
  const hd = AIM_HEAD[gun], g = GUN[gun];
  const e = _ae.copy(eye).applyEuler(_e.set(hd.pitch, 0, hd.roll)).add(_ab.set(...hd.at));
  return out.set(e.x - g.sight[0], e.y - g.sight[1], AIM.pocket[2] - g.butt[2]);
}
const _ae = new THREE.Vector3(), _ab = new THREE.Vector3(), _e = new THREE.Euler();
/** How far a shoulder reaches out of its socket after a hand on the rifle the arm can't reach. */
const REACH_MORE = 0.07;
/** Half the butt pad's height. */
const BUTT_HALF = 0.065;
export const READY = { blade: -0.6, protract: [0.02, 0.08], shrug: 0, pitch: -0.5 } as const;
/**
 * Each rifle (its group's space, as built: the hands posed on the battle rifle at SOLDIER_RIFLE): the
 * sight line's height and side (`sight`: the holographic sight's window, the scope's axis), and the
 * butt pad (`butt`: its middle, at the back; `toe`: the bottom of its back edge).
 */
export const GUN = {
  rifle: { sight: [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - RIFLE_BODY_Y] as const, butt: [SOLDIER_RIFLE[0], 0.098, -0.113] as V3, toe: 0.034 },
  sniper: { sight: [SOLDIER_RIFLE[0], 0.229] as const, butt: [SOLDIER_RIFLE[0], 0.091, -0.128] as V3, toe: 0.017 },
  // (SOLDIER_MP5 written out: GUN is read before it is declared)
  mp5: { sight: [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - 0.055 + MP5_SIGHT.y] as const, butt: [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - 0.055 - 0.0345, SOLDIER_RIFLE[2] + 0.1437 + 0.2116] as V3, toe: SOLDIER_RIFLE[1] - 0.055 - 0.1 },
  // (SOLDIER_SHOTGUN written out: the recoil pad's back is 0.341 m behind the receiver, from its heel 47 mm to its toe 159 mm below the bore)
  shotgun: { sight: [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - 0.064 + SG_SIGHT.y] as const, butt: [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - 0.064 - 0.103, SOLDIER_RIFLE[2] + 0.0535 + 0.3409] as V3, toe: SOLDIER_RIFLE[1] - 0.064 - 0.159 },
};
/**
 * The sniper rifle (sniperModel.ts, gun space) where the soldier holds it: in the same hands, posed
 * for the battle rifle, its grip moved to where the rifle's grip is (10 cm back and 1.5 cm up from
 * the rifle's place), so the left hand is under the back of its fore-end.
 */
const SOLDIER_SNIPER: V3 = [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] + 0.023, SOLDIER_RIFLE[2] - 0.1];
const onSniper = (p: V3): V3 => [p[0] + SOLDIER_SNIPER[0], p[1] + SOLDIER_SNIPER[1], p[2] + SOLDIER_SNIPER[2]];
/**
 * The MP5 (mp5Model.ts, its space) where the soldier holds it: its grip where the rifle's is (14 cm
 * further forward on the MP5, and 5.5 cm higher), so the right hand holds it as posed. Its handguard
 * then sits just in front of where the left hand holds the rifle's: that hand moves to it (LEFT_ON_MP5).
 */
const SOLDIER_MP5: V3 = [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - 0.055, SOLDIER_RIFLE[2] + 0.1437];
const onMp5 = (p: V3): V3 => [p[0] + SOLDIER_MP5[0], p[1] + SOLDIER_MP5[1], p[2] + SOLDIER_MP5[2]];
/** How far the left hand moves from the rifle's handguard to the MP5's (the rifle's group space). */
const LEFT_ON_MP5 = new THREE.Vector3(0.0065, 0.0155, 0.0207);
/**
 * The 870 (shotgunModel.ts, its space) where the soldier holds it: its trigger where the rifle's is
 * (the right hand holds its grip as it does the rifle's; the 870's grip slopes more, which a few
 * metres off doesn't show). Its fore-end is well in front of where the left hand holds the rifle's
 * handguard: that hand moves forward and down to the fore-end's back (LEFT_ON_SHOTGUN).
 */
const SOLDIER_SHOTGUN: V3 = [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - 0.064, SOLDIER_RIFLE[2] + 0.0535];
const onShotgun = (p: V3): V3 => [p[0] + SOLDIER_SHOTGUN[0], p[1] + SOLDIER_SHOTGUN[1], p[2] + SOLDIER_SHOTGUN[2]];
const LEFT_ON_SHOTGUN = new THREE.Vector3(0.004, -0.034, -0.11);
/** How far each gun's left hand moves from where it is posed on the rifle's handguard. */
const LEFT_ON: Partial<Record<PrimaryId, THREE.Vector3>> = { mp5: LEFT_ON_MP5, shotgun: LEFT_ON_SHOTGUN };
/**
 * A scope's glint: how wide it shows (a share of the screen's height) at its brightest, and the
 * range (m) over which it fades in. Up close you see the soldier and his rifle anyway, and a glint
 * there would read as a flash in front of him, so it is a tell for long range only.
 */
const GLINT_SIZE = 0.035;
const GLINT_RANGE: [number, number] = [15, 30];

let glintTexture: THREE.Texture | null = null;
/** The glint's picture: a hot white core, a soft glow and four thin rays. Made once and shared. */
function glintMap(): THREE.Texture {
  if (glintTexture) return glintTexture;
  const n = 128;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const glow = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.08, 'rgba(255,250,235,0.95)');
  glow.addColorStop(0.25, 'rgba(255,230,190,0.35)');
  glow.addColorStop(1, 'rgba(255,220,170,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, n, n);
  for (const [w, h] of [[n, 3], [3, n]]) {
    const ray = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    ray.addColorStop(0, 'rgba(255,255,255,0.9)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = ray;
    g.fillRect((n - w) / 2, (n - h) / 2, w, h);
  }
  glintTexture = new THREE.CanvasTexture(c);
  glintTexture.colorSpace = THREE.SRGBColorSpace;
  return glintTexture;
}
/** A soldier's gloved hand round his rifle. */
function soldierHand(id: 'soldierRight' | 'soldierLeft') {
  return posedHand(id).geo.glove;
}

/** How much bulkier the soldiers' sleeves are than the first-person ones (their build is bigger all over). */
const SOLDIER_GIRTH = 1.1;
/** ...and their arms' bones longer (a tall man's: 32.5 and 27 cm), so the hands reach the handguard with the rifle up. */
const ARM_UPPER = UPPER * 1.05, ARM_FORE = FORE * 1.05;
/** Where the armband sits down the upper arm (m from the shoulder joint): a 4.5 cm hook-and-loop ID band. */
const ARMBAND = [0.115, 0.16] as const;
/**
 * Two-bone IK: where the elbow goes for a shoulder at `s` and a wrist at `w`, with bones `a` (upper
 * arm) and `b` (forearm) long, bent towards `pole` (a direction). Returns how far the wrist is out of
 * the arm's reach (m; 0 when it reaches), in which case the arm points at it, straight.
 */
export function elbowAt(s: THREE.Vector3, w: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, out: THREE.Vector3): number {
  const axis = _ikAxis.subVectors(w, s);
  const d = axis.length();
  const reach = a + b - 1e-4;
  const dd = THREE.MathUtils.clamp(d, Math.abs(a - b) + 1e-4, reach);
  axis.divideScalar(Math.max(d, 1e-6));
  const along = (a * a - b * b + dd * dd) / (2 * dd); // from the shoulder, along the axis
  const up = Math.sqrt(Math.max(0, a * a - along * along)); // and out from it, towards the pole
  const side = _ikSide.copy(pole).addScaledVector(axis, -pole.dot(axis));
  if (side.lengthSq() < 1e-10) side.set(0, -1, 0).addScaledVector(axis, axis.y).normalize();
  else side.normalize();
  out.copy(s).addScaledVector(axis, along).addScaledVector(side, up);
  return Math.max(0, d - reach);
}
const _ikAxis = new THREE.Vector3();
const _ikSide = new THREE.Vector3();

/**
 * A frame for an arm's bone: x along `axis`, y towards `ref` (made square to it; `fallback` if
 * `ref` runs along the bone). Comparing a bone's frame now with the one it was built in turns it.
 */
function boneFrame(axis: THREE.Vector3, ref: THREE.Vector3, fallback: THREE.Vector3, out: THREE.Quaternion) {
  const x = _fx.copy(axis).normalize();
  const y = _fy.copy(ref).addScaledVector(x, -ref.dot(x));
  if (y.lengthSq() < 1e-8) y.copy(fallback).addScaledVector(x, -fallback.dot(x));
  y.normalize();
  const z = _fz.crossVectors(x, y);
  return out.setFromRotationMatrix(_fm.makeBasis(x, y, z));
}
const _fx = new THREE.Vector3();
const _fy = new THREE.Vector3();
const _fz = new THREE.Vector3();
const _fm = new THREE.Matrix4();

/**
 * One arm as it was built (aiming, the rifle where the hands were posed: shoulder-pivot space): its
 * joints and its bones' frames, which poseArms moves it from.
 */
interface ArmBase {
  shoulder: V3; // its socket, as AIM puts it
  socket: V3; // ...and where it is with the torso square on
  pole: THREE.Vector3;
  s: THREE.Vector3;
  e: THREE.Vector3;
  w: THREE.Vector3;
  palm: THREE.Vector3;
  upperFrame: THREE.Quaternion; // inverted: from the built bone's frame
  foreFrame: THREE.Quaternion;
  hand: THREE.Vector3; // the hand's middle, for the ragdoll
}
/** Where a socket is (shoulder-pivot space) with the torso turned `blade`, rolled forward `protract` and up `shrug`. */
function socketAt(socket: V3, blade: number, protract: number, shrug: number, out: THREE.Vector3) {
  return out.set(...socket).applyAxisAngle(UP, blade).add(_sock.set(0, shrug, -protract));
}
const _sock = new THREE.Vector3();

/** The arms' sleeves, the same for every soldier (shoulder-pivot space): made once, copied into each. */
let soldierSleeves: (Record<'upperR' | 'foreR' | 'bandR' | 'upperL' | 'foreL' | 'bandL', THREE.BufferGeometry> & { right: ArmBase; left: ArmBase }) | null = null;
/**
 * The soldiers' arms, shaped like real arms (armShape.ts) and posed round the rifle as he aims it:
 * each upper arm and forearm its own piece (poseArms turns them as the rifle moves, and a ragdoll
 * moves them apart), overlapping at the elbow, the forearm's sleeve closed round the glove's cuff,
 * and the armband round the upper arm.
 */
function sleeves() {
  if (soldierSleeves) return soldierSleeves;
  const loft = (j: ArmJoints, s0: number, s1: number, radius: RadiusFn, cap0 = false) => {
    const l = new ArmLoft(s0, s1, 0.02, 14, radius, { cap0, girth: SOLDIER_GIRTH });
    const rig = new ArmRig();
    rig.set(j);
    l.update(rig);
    l.geo.userData.ownUVs = true; // its own, round the arm: a box projection streaks on a tube
    return l.geo;
  };
  const base = (id: 'soldierRight' | 'soldierLeft', socket: V3, pole: V3, side: 0 | 1): ArmBase => {
    const sk = posedHand(id).geo.skeleton;
    const s = socketAt(socket, AIM.blade, AIM.protract[side], AIM.shrug, new THREE.Vector3());
    const w = new THREE.Vector3(...sk.at(0, 0, 0));
    const p = new THREE.Vector3(...pole).normalize();
    const e = new THREE.Vector3();
    elbowAt(s, w, ARM_UPPER, ARM_FORE, p, e);
    const palm = palmOf(sk);
    const upperFrame = boneFrame(e.clone().sub(s), w.clone().sub(e), p, new THREE.Quaternion()).invert();
    const foreFrame = boneFrame(w.clone().sub(e), palm, p, new THREE.Quaternion()).invert();
    const hand = new THREE.Vector3(...sk.at(0, 0.06, 0)); // the hand's middle, past the wrist
    return { shoulder: s.toArray() as V3, socket, pole: p, s, e, w, palm, upperFrame, foreFrame, hand };
  };
  const right = base('soldierRight', R_SHOULDER, R_POLE, 0), left = base('soldierLeft', L_SHOULDER, L_POLE, 1);
  const joints = (b: ArmBase, side: 1 | -1): ArmJoints => ({ shoulder: b.s, elbow: b.e, wrist: b.w, palm: b.palm, side });
  const r = joints(right, 1), l = joints(left, -1);
  const fore = (j: ArmJoints) => {
    const geo = mergeGeometries([loft(j, UPPER - 0.03, SLEEVE_END, sleeveRadius), loft(j, CUFF_BAND[0], CUFF_BAND[1], cuffRadius)]);
    if (!geo) throw new Error('soldier sleeves: the forearm parts do not merge');
    geo.userData.ownUVs = true;
    return geo;
  };
  soldierSleeves = {
    upperR: loft(r, SHOULDER_TOP, UPPER + 0.03, sleeveRadius, true),
    foreR: fore(r),
    bandR: loft(r, ARMBAND[0], ARMBAND[1], bandRadius(5)),
    upperL: loft(l, SHOULDER_TOP, UPPER + 0.03, sleeveRadius, true),
    foreL: fore(l),
    bandL: loft(l, ARMBAND[0], ARMBAND[1], bandRadius(5)),
    right,
    left,
  };
  return soldierSleeves;
}

const UP = new THREE.Vector3(0, 1, 0);
// Scratch for the per-frame pose (no allocations each frame)
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _x = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** Skin tones; each soldier gets one from its name, so it looks the same to everyone. */
const SKIN_TONES = [0xe2b896, 0xc99c76, 0xb08159, 0x8d5f3d, 0x6c472d];
const nameHash = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
/** A soldier's skin tone and look (glasses, facial hair, headset, hair), from his name: the same to everyone. */
export function lookOf(name: string) {
  return headLook(nameHash(name), nameHash(name) % SKIN_TONES.length);
}

/**
 * A few names whose soldiers, between them, wear every look: with and without glasses, a scarf and a
 * headset, and each kind of facial hair. Each look draws some parts with materials of their own (the
 * scarf's two-sided cloth, the glasses' see-through lenses, the beard's fur), so the first soldier to
 * show one compiled its shaders mid-match (up to about 0.2 s). Engine.warmUpSoldiers compiles these
 * while the match loads instead.
 */
export function sampleLooks(): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (let i = 0; i < 2000 && seen.size < 10; i++) {
    const name = `look ${i}`;
    const l = lookOf(name);
    const marks = [`glasses ${l.glasses}`, `scarf ${l.scarf}`, `headset ${l.headset}`, `hair ${l.facialHair}`];
    if (marks.every((m) => seen.has(m))) continue;
    for (const m of marks) seen.add(m);
    names.push(name);
  }
  return names;
}
const smoothstep = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * One part of a hit reaction: a damped spring that a hit kicks (gives it speed) and that swings
 * back to rest, with a little overshoot, in about half a second. `max` keeps a burst of hits from
 * bending the body too far.
 */
class Spring {
  x = 0;
  v = 0;
  constructor(private max: number) {}
  update(dt: number) {
    const n = Math.ceil(dt * 120); // small steps, so it stays steady at any frame rate
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-REACT_STIFFNESS * this.x - REACT_DAMPING * this.v) * h;
      this.x += this.v * h;
      if (Math.abs(this.x) > this.max) {
        this.x = Math.sign(this.x) * this.max;
        if (this.v * this.x > 0) this.v = 0;
      }
    }
  }
  reset() {
    this.x = this.v = 0;
  }
}
const REACT_STIFFNESS = 110; // 1/s²: swings back in about a third of a second
const REACT_DAMPING = 12; // 1/s: settles after one small overshoot
const UPPER_STEADY = 0.65; // share of a hit's pitch and roll of the torso that the shoulders and head take back
const OWN_LEAN = 0.35; // how far your own body (firstPerson) leans into a run or a crouch, of the full lean
// Leaning sideways (the player's lean, -1 left .. 1 right): the hips shift LEAN_HIPS (m) that way
// with the feet planted, the torso tips LEAN_TRUNK (rad) from them, and the shoulders and head
// take most of that back, so they stay tilted as much as the player's view (LEAN_ROLL). The head
// then ends up where the server's leaning head sphere is (leanShift: 0.34 m out at a full lean).
const LEAN_HIPS = 0.08;
const LEAN_TRUNK = 0.48;
// The rifle comes up when a wall is close in front (the anti-clipping the player's own gun does):
// from WALL_REACH (m from the shoulders along the aim) to fully raised at WALL_RAISED
const WALL_REACH = 0.95;
const WALL_RAISED = 0.4;

interface Leg {
  side: number; // -1 left, +1 right
  hip: THREE.Group; // thigh: rolls sideways, then swings forwards/backwards
  knee: THREE.Group; // shin
  ankle: THREE.Group; // boot, kept level with the ground
}

export class Soldier {
  readonly root = new THREE.Group();
  readonly position: Vec3 = [0, 0, 0];
  alive = false;

  private detail = new SoldierDetail();
  private body = new THREE.Group(); // tips over on death (pivots at the feet)
  private pelvis = new THREE.Group(); // hips and legs; bobs and turns with the stride
  private trunk = new THREE.Group(); // torso; leans, and turns against the hips
  private upper = new THREE.Group(); // head, arms and rifle; pitches with aim
  private head = new THREE.Group();
  private fitHead: (name: string, color: number) => void;
  private arms: THREE.Group[] = []; // right upper arm, right forearm, left upper arm, left forearm
  private hands: THREE.Group[] = []; // right, left: each in its forearm, kept on the rifle (poseArms)
  private rifle = new THREE.Group(); // turned from where the hands were posed (SOLDIER_RIFLE) to how he holds it now
  private hold = new THREE.Group(); // arms and rifle: lowers the rifle while sprinting
  private legs: Leg[] = [];
  private muzzle = new THREE.Object3D();
  private eject = new THREE.Object3D(); // the rifle's ejection port; +Y is the casing's bullet end
  private muzzleFlash: MuzzleFlash;
  private shield: THREE.Mesh;
  private tag: THREE.Sprite;
  private mats: THREE.MeshStandardMaterial[] = [];

  private target = new THREE.Vector3();
  private targetYaw = 0;
  private targetPitch = 0;
  private yaw = 0;
  private pitch = 0;
  private initialized = false;
  /** Snapshots with the server's time on them, drawn at `renderTime` (see interp.ts) */
  private track = new PoseTrack();
  private pose = emptyPose();
  /** The server time to draw this soldier at this frame (set by the engine); null: chase the newest */
  renderTime: number | null = null;
  private last = new THREE.Vector3();
  private vel = new THREE.Vector3(); // smoothed world velocity of the rendered body
  private local = new THREE.Vector3(); // the same, in body space (forward is -z)
  private phase = 0; // gait cycle, 0..1
  get stridePhase() { return this.phase; }
  footfall: 'walk' | 'sprint' | 'crouch' | null = null;
  private recoil = new Recoil();
  private landing = { x: 0, v: 0 };
  private fallingSpeed = 0;
  private grounded = true;
  private levelTime = 0;
  private gait = 0; // 0 standing .. 1 moving, smoothed
  private air = 0; // 0 grounded .. 1 clearly airborne, smoothed
  private crouch = 0; // 0 standing .. 1 crouched, smoothed
  // Springs (see footwork.ts) for the crouch, the gait and the run and sprint blends, so each
  // change eases in as well as out
  private crouchS = { x: 0, v: 0 };
  private gaitS = { x: 0, v: 0 };
  private runS = { x: 0, v: 0 };
  private sprintS = { x: 0, v: 0 };
  private shotAt = -Infinity; // this.time of the last shot: a soldier who fires raises the rifle out of a sprint
  private aimS = { x: 0, v: 0 }; // 0 ready .. 1 aiming down the sights (spring)
  // The arms' joints as posed this frame (the hold's space), for the ragdoll: right, left
  private joint = { s: [new THREE.Vector3(), new THREE.Vector3()], e: [new THREE.Vector3(), new THREE.Vector3()], w: [new THREE.Vector3(), new THREE.Vector3()], h: [new THREE.Vector3(), new THREE.Vector3()] };
  /** How far each wrist (right, left) was out of its arm's reach this frame (m; 0 when it reaches). */
  readonly reachGap = [0, 0];
  /** The right eye in the head's space, and where each rifle sits aiming (aimPlace). */
  private eye = new THREE.Vector3();
  private aimAt = { rifle: new THREE.Vector3(), sniper: new THREE.Vector3(), mp5: new THREE.Vector3(), shotgun: new THREE.Vector3() };
  // Feet planted while standing: turning on the spot, the body turns over them and they step to catch up
  private footwork = new Footwork();
  private anchorFeet = false;
  private gaitFeet: FootXZ[] = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
  private restFeet: FootXZ[] = [{ x: -(HIP_X + 0.015), z: 0.02 }, { x: HIP_X + 0.015, z: 0.02 }];
  private planted: FootOut[] = [{ x: 0, z: 0, lift: 0, twist: 0 }, { x: 0, z: 0, lift: 0, twist: 0 }];
  private footY = [0, 0];
  private footToe = [0, 0];
  private targetCrouch = 0;
  private lean = 0; // -1 (left) .. 1 (right), smoothed
  private targetLean = 0;
  private wallRaise = 0; // 0 .. 1: the rifle raised against a wall in front
  private time = Math.random() * 10;
  private hitT = 0;
  private tmp = new THREE.Vector3();

  // Hit reactions (see hit): the torso shoved back or forwards, tipped sideways and twisted, the
  // head snapped, the knees giving, and the whole body staggered (body space, metres)
  private react = {
    pitch: new Spring(0.5),
    roll: new Spring(0.35),
    twist: new Spring(0.6),
    headPitch: new Spring(0.45),
    headRoll: new Spring(0.3),
    dip: new Spring(0.14),
    shoveX: new Spring(0.1),
    shoveZ: new Spring(0.1),
  };

  // Ragdoll: the body parts it moves (and where they normally hang), the last hit, and whether
  // the body was already lying there when first seen
  private ragdoll: Ragdoll | null = null;
  /** The primary weapon he carries (the snapshot's), and each one's meshes: only that one shows. */
  private gunKind: PrimaryId = 'rifle';
  /** ...the one shown: the BR-7 in place of an MP5 or an 870 that hasn't loaded (mp5Model.ts, shotgunModel.ts) */
  private shown: PrimaryId = 'rifle';
  private br7 = new THREE.Group();
  private awm = new THREE.Group();
  private mp5 = new THREE.Group();
  private shotgun = new THREE.Group();
  /** The sniper scope's lens catching the sun towards whoever it points at, while he looks through it. */
  private glint: THREE.Sprite;
  private scoped = false;
  /** Where the camera is, set by the engine each frame: a scope glints only towards it. */
  viewer: THREE.Vector3 | null = null;
  private ragdollParts = new THREE.Group(); // the parts' parent while the ragdoll moves them
  private home: { obj: THREE.Object3D; parent: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion }[] = [];
  // The last hit: `dir` the bullet's way (from the shooter's eyes to where it struck), `at` where it
  // struck relative to where the server had the body (the drawn body trails that by up to half a
  // metre on the run, so measuring from it would mistake the side that was hit)
  private lastHit: { dir: THREE.Vector3; at: THREE.Vector3; head: boolean; impact: number; time: number } | null = null;
  private settleRagdoll = false;
  /** Each cloth material's dirt uniform (withSoldierCloth): its x is the ground's height, at his feet. */
  private grounds: THREE.Vector4[] = [];

  /**
   * `firstPerson`: the player's own body. The first-person gun and hands stand in for the head, arms
   * and rifle, so those only cast the body's shadow; there is no name tag or spawn bubble.
   */
  constructor(
    name: string,
    color: number,
    private readonly firstPerson = false,
  ) {
    const mat =(c: number, rough = 0.85, metal = 0) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
      this.mats.push(m);
      return m;
    };
    // Cloth, as made in Blender (soldierLook.ts): a sheen and little shine, its maps laid on from
    // three sides (they'd smear on the soft shapes' rounded edges), the trousers, pads and boots
    // dirty from the ground up. Woven surfaces and wear from clothTextures.ts.
    const worn = <M extends THREE.MeshStandardMaterial>(m: M, look: ClothLook = {}) => {
      this.grounds.push(withSoldierCloth(m, look).ground);
      this.mats.push(m);
      return m;
    };
    const cloth = (c: number, weave = 0.7, rough = 0.92, look: ClothLook = {}) => worn(withSurface(clothMaterial(c, rough), 'fabric', weave), look);
    const top = worn(withUniform(clothMaterial(0xffffff, 0.92), 0, 0.9)); // combat shirt: dark five-colour camo ripstop, worn
    const pants = worn(withUniform(clothMaterial(0xffffff, 0.94), 1, 1), { dirtUp: 0.55, dirt: 0.5 }); // the same, dustier, earth up from the boots
    const molle = worn(withCloth(clothMaterial(0x625544, 0.86, 0.15), 'molle', 1.2)); // plate carrier, dark coyote, rows of webbing (the team colour is on the bands and patch)
    const carrier = worn(withCloth(clothMaterial(0x625544, 0.85, 0.15), 'cordura', 1.1)); // its straps and flaps
    const gear = worn(withCloth(clothMaterial(0x52493c, 0.88, 0.15), 'cordura', 1.1), { dirtUp: 0.5, dirt: 0.3 }); // pouches, belt, pack, pads, holster
    const scarf = cloth(0x9b8f76, 0.9); // shemagh round the neck
    const helmet = worn(withUniform(clothMaterial(0xffffff, 0.9), 0, 0.8)); // helmet cover, the uniform's camo
    const faceScarf = cloth(0x9b8f76, 0.9); // the shemagh pulled up over the nose and mouth
    faceScarf.side = THREE.DoubleSide;
    const headset = mat(0x3a3c33, 0.7); // comms headset, olive drab
    const shades = mat(0x1d2a31, 0.08, 0.85); // shooting glasses: a dark mirror tint you can just see through
    shades.transparent = true;
    shades.opacity = 0.86;
    const boots = worn(clothMaterial(0x5b4e3e, 0.95, 0.3), { triplanar: false, dirtUp: 0.22, dirt: 0.45 }); // suede boots, dark coyote, scuffed with earth
    const sole = mat(0x3a3026, 0.85); // their rubber soles
    const dark = mat(0x1e1c19, 0.6); // soles, rails, mounts, frames
    const glove = cloth(0x423f36, 1.2, 0.9);
    const band = mat(color, 0.55); // armbands, helmet band, chest patch: who this is
    const lens = mat(0x0b0f12, 0.12, 0.7);
    // Which parts cast shadows. Every soldier is drawn into the sun's shadow map every frame (it
    // covers the whole arena), so only the big shapes that make the silhouette cast one: cloth,
    // plate carrier, pack, boots, helmet, skin and the rifle's body. The face, glasses, patches,
    // pads, gloves, soles and the like are a few centimetres, about one texel of that map.
    const only = (...keep: THREE.Material[]) => (m: THREE.Material) => keep.includes(m);

    // Hips: a padded war belt with a buckle, pouches round it, a dump pouch at the back
    const hips = new PartBuilder(true);
    hips.add(new THREE.CapsuleGeometry(0.13, 0.18, 6, 24), pants, [0, 0.03, 0], [0, 0, Math.PI / 2], [1, 1, 0.9]);
    hips.add(softBand(0.43, 0.29, 0.065, 0.035), gear, [0, 0.12, 0]); // belt, padded, round the waist
    hips.add(rbox(0.06, 0.044, 0.012, 0.004), dark, [0, 0.12, -0.15]); // buckle
    for (const x of [-0.2, 0.2]) {
      hips.add(soft(0.08, 0.11, 0.08, 0.016), gear, [x, 0.06, 0.055]); // pouches at the sides
      hips.add(soft(0.086, 0.03, 0.086, 0.008), gear, [x, 0.12, 0.055]); // their lids
    }
    hips.add(soft(0.06, 0.09, 0.05, 0.014), gear, [-0.13, 0.07, -0.135]); // a small pouch in front, left
    hips.add(soft(0.18, 0.11, 0.07, 0.022), gear, [0, 0.06, 0.17]); // dump pouch
    hips.build(this.pelvis, only(pants, gear));
    this.detail.body('hips', this.pelvis);
    this.detail.nearShadow(this.pelvis, gear); // belt pouches

    // Legs: thigh (hip joint), shin (knee joint), boot (ankle joint)
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * HIP_X, 0, 0);
      hip.rotation.order = 'YZX'; // roll applied after the forward/backward swing, and a twist (planted feet) after both
      const thigh = new PartBuilder(true);
      // full at the top, narrowing smoothly to the knee (one smooth shape, not two capsules)
      thigh.add(smoothLimb(THIGH, (s) => THREE.MathUtils.lerp(0.1, 0.083, ease(0.3, 0.85, s))), pants, [0, 0, 0]);
      thigh.add(soft(0.055, 0.14, 0.12, 0.014), pants, [side * 0.097, -0.21, -0.005]); // cargo pocket
      thigh.add(soft(0.062, 0.032, 0.126, 0.009), pants, [side * 0.1, -0.145, -0.005]); // its flap
      if (side > 0) {
        // A drop-leg holster on the right thigh: its plate, the pistol's shape in it, two leg straps
        thigh.add(soft(0.035, 0.17, 0.1, 0.012), gear, [0.122, -0.15, 0.01]);
        thigh.add(soft(0.045, 0.06, 0.06, 0.014), gear, [0.135, -0.08, 0.005]); // the hood over the grip
        thigh.add(soft(0.01, 0.2, 0.03, 0.004), gear, [0.112, -0.05, 0.02], [0, 0, 0.12]); // hanger from the belt
        for (const y of [-0.12, -0.23]) thigh.add(new THREE.CylinderGeometry(0.104, 0.104, 0.022, 16, 1, true), gear, [0, y, 0]); // leg straps
      }
      thigh.build(hip, only(pants));
      this.detail.body('thigh' + side, hip);

      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      hip.add(knee);
      const shin = new PartBuilder(true);
      // Narrowing down the calf, the trousers bloused over the boot's top, then in, inside the boot
      const blouse = (s: number) => Math.max(0, 1 - ((s - 0.82) / 0.08) ** 2) ** 2;
      shin.add(smoothLimb(SHIN, (s) => 0.08 - 0.011 * ease(0.4, 0.75, s) + 0.01 * blouse(s) - 0.019 * ease(0.88, 1, s)), pants, [0, 0, 0]);
      shin.add(soft(0.125, 0.13, 0.055, 0.024), gear, [0, -0.03, -0.075], [0.1, 0, 0]); // knee pad
      shin.add(new THREE.CylinderGeometry(0.083, 0.083, 0.016, 14, 1, true), dark, [0, -0.07, 0]); // its strap, round the back of the knee
      shin.build(knee, only(pants));
      this.detail.body('shin', knee);

      const ankle = new THREE.Group();
      ankle.position.y = -SHIN;
      knee.add(ankle);
      const boot = new PartBuilder(true);
      const shape = bootGeometry(); // suede upper, rubber sole, laces (boot.ts)
      boot.add(shape.upper.clone(), boots, [0, 0, 0]);
      boot.add(shape.sole.clone(), sole, [0, 0, 0]);
      boot.add(shape.laces.clone(), dark, [0, 0, 0]);
      boot.build(ankle, only(boots, sole));
      this.detail.body('boot', ankle);
      this.detail.nearShadow(ankle, sole); // the upper still casts at a distance

      this.pelvis.add(hip);
      this.legs.push({ side, hip, knee, ankle });
    }

    // Torso: chest over a narrower waist, a plate carrier with MOLLE webbing, pouches and a radio,
    // an assault pack
    const torso = new PartBuilder(true);
    torso.add(new THREE.CapsuleGeometry(0.135, 0.1, 8, 28), top, [0, 0.2, 0], [0, 0, 0], [1.18, 1, 0.9]); // waist
    torso.add(new THREE.CapsuleGeometry(0.15, 0.14, 8, 28), top, [0, 0.37, 0], [0, 0, 0], [1.32, 1, 0.92]); // chest
    torso.add(soft(0.35, 0.33, 0.058, 0.03, 0.22), molle, [0, 0.36, -0.133]); // front plate, in its padded carrier
    torso.add(soft(0.35, 0.35, 0.058, 0.03, 0.22), molle, [0, 0.37, 0.128]); // back plate
    for (const x of [-0.2, 0.2]) torso.add(soft(0.055, 0.17, 0.25, 0.018), molle, [x, 0.28, 0]); // cummerbund
    for (const x of [-0.125, 0.125]) {
      torso.add(soft(0.075, 0.034, 0.3, 0.012), carrier, [x, 0.545, 0], [0, 0, x > 0 ? -0.14 : 0.14]); // shoulder straps
      torso.add(soft(0.08, 0.05, 0.04, 0.014), carrier, [x * 1.04, 0.51, -0.155], [0.5, 0, 0]); // their pads over the collarbones
    }
    for (const x of [-0.105, 0, 0.105]) {
      torso.add(soft(0.078, 0.125, 0.05, 0.013), gear, [x, 0.285, -0.186]); // magazine pouches
      torso.add(soft(0.084, 0.036, 0.054, 0.009), carrier, [x, 0.355, -0.189]); // and their flaps
      torso.add(rbox(0.024, 0.02, 0.004, 0.002), dark, [x, 0.33, -0.214]); // the flaps' tabs
    }
    torso.add(soft(0.16, 0.085, 0.03, 0.01), gear, [0, 0.445, -0.177]); // admin pouch above them
    torso.add(rbox(0.07, 0.045, 0.006, 0.003), band, [0.06, 0.46, -0.193]); // team patch on it
    torso.add(soft(0.07, 0.13, 0.055, 0.013), gear, [-0.235, 0.33, -0.035]); // radio pouch
    torso.add(new THREE.CylinderGeometry(0.004, 0.006, 0.24, 6), dark, [-0.18, 0.56, 0.17], [0.45, 0, 0.12]); // its antenna, back over the shoulder
    torso.add(soft(0.06, 0.1, 0.05, 0.014), gear, [0.235, 0.31, 0.02]); // grenade pouch, right
    torso.add(new THREE.CylinderGeometry(0.03, 0.03, 0.11, 18), gear, [0.232, 0.3, 0.085]); // a second, round one behind it
    torso.add(soft(0.13, 0.1, 0.06, 0.02), gear, [0, 0.21, 0.19]); // first-aid pouch under the pack
    torso.add(soft(0.3, 0.31, 0.13, 0.04), gear, [0, 0.39, 0.222]); // assault pack
    torso.add(soft(0.28, 0.065, 0.14, 0.022), gear, [0, 0.55, 0.218]); // its top flap
    for (const x of [-0.1, 0.1]) torso.add(soft(0.025, 0.26, 0.012, 0.004), carrier, [x, 0.38, 0.29]); // its compression straps
    torso.add(new THREE.TorusGeometry(0.03, 0.007, 6, 12, Math.PI), carrier, [0, 0.555, 0.16]); // drag handle
    torso.add(new THREE.SphereGeometry(0.085, 24, 16), top, [-0.215, SHOULDER_Y - 0.02, 0.01]); // shoulders
    torso.add(new THREE.SphereGeometry(0.085, 24, 16), top, [0.215, SHOULDER_Y - 0.02, 0.01]);
    torso.build(this.trunk, only(top, molle, gear));
    this.detail.body('torso', this.trunk);

    // Upper body: head, arms and rifle pivot at the shoulders and follow the aim. Each is a
    // separate part (in the shoulder pivot's space) so that a ragdoll can move it on its own.
    // The arms and rifle hang from `hold`, which lowers the rifle while sprinting.
    this.upper.position.y = SHOULDER_Y;
    this.upper.rotation.order = 'YXZ'; // undoes the torso's turn first, then pitches with the aim
    this.trunk.add(this.upper);
    // Arms: upper arms and forearms (with elbow pads and gloved hands)
    const arm = (build: (b: PartBuilder) => void) => {
      const g = new THREE.Group();
      const b = new PartBuilder(true);
      build(b);
      b.build(g, only(top)); // the sleeves; the armband, elbow pad and glove are too small
      this.arms.push(g);
      return g;
    };
    const sl = sleeves();
    // A gloved hand, in its own group inside the forearm: poseArms keeps it on the rifle
    const hand = (id: 'soldierRight' | 'soldierLeft', fore: THREE.Group) => {
      const g = new THREE.Group();
      const b = new PartBuilder(true);
      b.add(soldierHand(id).clone(), glove, [0, 0, 0]);
      b.build(g, () => false); // too small to cast a shadow worth its cost
      this.detail.body(id, g);
      fore.add(g);
      this.hands.push(g);
    };
    arm((b) => {
      b.add(sl.upperR.clone(), top, [0, 0, 0]);
      b.add(sl.bandR.clone(), band, [0, 0, 0]); // armband
    });
    hand('soldierRight', arm((b) => {
      b.add(sl.foreR.clone(), top, [0, 0, 0]);
      b.add(new THREE.SphereGeometry(0.056, 16, 12), gear, sl.right.e.toArray() as V3, [0, 0, 0], [1, 1.1, 0.85]); // elbow pad
    })); // round the grip
    arm((b) => {
      b.add(sl.upperL.clone(), top, [0, 0, 0]);
      b.add(sl.bandL.clone(), band, [0, 0, 0]);
    });
    hand('soldierLeft', arm((b) => {
      b.add(sl.foreL.clone(), top, [0, 0, 0]);
      b.add(new THREE.SphereGeometry(0.056, 16, 12), gear, sl.left.e.toArray() as V3, [0, 0, 0], [1, 1.1, 0.85]);
    })); // under the handguard
    // Each soldier gets his own material for hit flashes. The baked mesh and maps are shared.
    const addBaked = (group: THREE.Group, at: V3, look: NonNullable<ReturnType<typeof soldierRifle>>) => {
      const m = (look.material as THREE.MeshStandardMaterial).clone();
      this.mats.push(m);
      const mesh = new THREE.Mesh(look.shape, m);
      mesh.position.set(...at);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.shared = true;
      this.detail.weapon(mesh);
      group.add(mesh);
    };
    const looked = soldierRifle();
    if (looked) {
      addBaked(this.br7, SOLDIER_RIFLE, looked);
    } else {
      const rifleMats = rifleMaterials();
      this.mats.push(...Object.values(rifleMats));
      for (const [k, geo] of rifleGeometry()) {
        const mesh = new THREE.Mesh(geo, rifleMats[k]);
        mesh.position.set(...SOLDIER_RIFLE);
        mesh.castShadow = k === 'metal' || k === 'polymer' || k === 'dark';
        mesh.receiveShadow = true;
        mesh.userData.shared = true; // dispose() leaves the shapes alone
        this.br7.add(mesh);
      }
    }
    const rb = new PartBuilder(true);
    rb.add(new THREE.BoxGeometry(0.03, 0.023, 0.002), lens, onRifle([0, -RIFLE_BODY_Y, RIFLE_SIGHT_Z - 0.02])); // the holographic sight's window
    rb.build(this.br7, false);
    // The sniper rifle, for a soldier whose loadout has it (hidden until a snapshot says so)
    const awm = soldierRifle('sniper');
    if (awm) addBaked(this.awm, SOLDIER_SNIPER, awm);
    const sniperMats = sniperMaterials();
    this.mats.push(...(awm ? [sniperMats.glass] : Object.values(sniperMats)));
    for (const [k, geo] of sniperGeometry()) {
      if (awm && k !== 'glass') continue; // both lenses are separate from the baked finish
      const mesh = new THREE.Mesh(geo, sniperMats[k]);
      mesh.position.set(...SOLDIER_SNIPER);
      mesh.castShadow = k === 'metal' || k === 'polymer' || k === 'dark';
      mesh.receiveShadow = true;
      mesh.userData.shared = true;
      this.awm.add(mesh);
    }
    this.glint = new THREE.Sprite(
      // a light source, drawn as the muzzle flash is: added onto the picture (its dark corners add
      // nothing), its hot core brighter with the post effects on (markBright)
      markBright(new THREE.SpriteMaterial({ map: glintMap(), color: new THREE.Color(1.5, 1.42, 1.28), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false })),
    );
    this.glint.position.set(...onSniper([0, 0, SCOPE.objectiveZ - 0.004]));
    this.glint.visible = false;
    this.glint.renderOrder = 3;
    this.glint.userData.sharedMap = true; // every soldier's glint uses the one picture
    this.awm.add(this.glint);
    this.awm.visible = false;
    // The MP5, once it has loaded: one shape, as the BR-7's look
    const mp5 = soldierMp5();
    if (mp5) addBaked(this.mp5, SOLDIER_MP5, mp5);
    this.mp5.visible = false;
    // ...and the 870
    const sg = soldierShotgun();
    if (sg) addBaked(this.shotgun, SOLDIER_SHOTGUN, sg);
    this.shotgun.visible = false;
    this.rifle.add(this.br7, this.awm, this.mp5, this.shotgun);
    this.rifle.add(this.muzzle);
    this.eject.rotation.x = -Math.PI / 2;
    this.rifle.add(this.eject);
    this.carry('rifle');
    this.hold.add(...this.arms, this.rifle);
    this.upper.add(this.head, this.hold);

    this.body.add(this.pelvis, this.trunk);

    // Muzzle flash
    this.muzzleFlash = new MuzzleFlash(0.6);
    this.muzzle.add(this.muzzleFlash.group);

    // Spawn-protection bubble
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 20, 14),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false }),
    );
    this.shield.scale.y = 1.15;
    this.shield.position.y = 0.95;
    this.shield.visible = false;

    // Name tag
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTagTexture(name, color), depthWrite: false }));
    this.tag.scale.set(1.4, 0.35, 1);
    this.tag.position.y = 2.15;

    if (firstPerson) {
      this.upper.traverse((o) => o.layers.set(SHADOW_ONLY_LAYER));
      this.root.add(this.body);
    } else this.root.add(this.body, this.ragdollParts, this.shield, this.tag);
    this.root.rotation.order = 'YXZ';

    // The name changes only the head. All body geometry, clothing, weapons and
    // animation joints survive a slot change. Keep the face materials last in mats.
    const bodyMaterials = this.mats.length;
    this.fitHead = (name, color) => {
      for (const mesh of this.head.children) if (mesh instanceof THREE.Mesh) mesh.geometry.dispose();
      this.head.clear();
      for (const material of this.mats.splice(bodyMaterials)) material.dispose();
      band.color.setHex(color);
      // Skin and face: the tone and the look (glasses, facial hair, headset, hair) come from the name
      const look = lookOf(name);
      const tone = look.tone;
      this.eye.set(...(eyeCentres(look)[0] as V3)).add(_v.set(0, HEAD_Y, 0.005));
      this.aimPlace();
      // The face: MakeHuman's head shaped per soldier (soldierHead.ts), its skin painted on its own
      // layout and shaded as skin, its hair as shells (faceTextures.ts)
      const tex = faceTextures();
      const hairTex = tex.hair[look.facialHair];
      const face = withSkin(mat(SKIN_TONES[tone], 1), 0.9, { texture: hairTex, colour: new THREE.Color(look.hair), strands: tex.strands, brows: tex.brows });
      face.map = tex.tint; // shared by every soldier (marked shared: dispose leaves it alone)
      face.roughnessMap = tex.surface;
      face.bumpMap = tex.pores;
      face.bumpScale = 0.35;
      const eye = () => {
        const m = mat(0xffffff, 0.06); // wet: it catches the sky
        m.map = eyeTexture(look.iris);
        return m;
      };
      const lash = mat(0xffffff, 0.8);
      lash.map = tex.lashes;
      lash.alphaTest = 0.35;
      lash.side = THREE.DoubleSide;
      const fur = withFur(mat(look.hair, 0.6), hairTex, tex.strands, SKIN_STRANDS); // (hair has a sheen) // short hair, eyebrows, beards
      const hd = new PartBuilder(true);
      hd.add(new THREE.TorusGeometry(0.068, 0.034, 12, 28), scarf, [0, 0.055, 0.005], [Math.PI / 2, 0, 0], [1, 1.12, 1]); // shemagh
      hd.add(new THREE.SphereGeometry(0.055, 16, 12), scarf, [0.01, 0.045, -0.07], [0, 0, 0], [1.2, 0.8, 0.8]); // its knot
      // The head and neck: a face with eyes and lashes, hair and facial hair, and the helmet (soldierHead.ts)
      addHead(hd, { face, eyeR: eye(), eyeL: eye(), lash, fur, scarf: faceScarf, helmet, gear, dark, band, lens: shades, headset }, look, [0, HEAD_Y, 0.005], hairAt(hairTex));
      hd.build(this.head, only(face, faceScarf, helmet));
    };
    this.fitHead(name, color);
    if (firstPerson) this.head.traverse((o) => o.layers.set(SHADOW_ONLY_LAYER));

    // Every part the ragdoll moves, and where it hangs while alive
    const parts: THREE.Object3D[] = [this.pelvis, this.trunk, this.head, ...this.arms, this.rifle];
    for (const leg of this.legs) parts.push(leg.hip, leg.knee, leg.ankle);
    this.home = parts.map((obj) => ({ obj, parent: obj.parent!, pos: obj.position.clone(), quat: obj.quaternion.clone() }));
  }

  /** Reassign a remote rig. The first snapshot must snap to its new position even
   * if the previous occupant died nearby or was still falling. */
  reuse(name: string, color: number) {
    this.endRagdoll();
    this.track.clear();
    this.renderTime = null;
    this.viewer = null;
    this.lastHit = null;
    this.initialized = this.alive = this.settleRagdoll = this.scoped = false;
    this.pitch = this.lean = this.crouch = this.wallRaise = this.hitT = 0;
    this.muzzleFlash.hide();
    this.glint.visible = false;
    this.tag.material.map?.dispose();
    this.tag.material.map = nameTagTexture(name, color);
    (this.shield.material as THREE.MeshBasicMaterial).color.setHex(color);
    this.fitHead(name, color);
    for (const m of this.mats) m.emissiveIntensity = 0;
  }

  viewFrom(camera: THREE.Vector3, magnification: number) {
    this.viewer = camera;
    this.detail.update(camera.distanceToSquared(this.root.position), magnification);
  }

  private resetMotion() {
    this.phase = this.air = this.gait = this.fallingSpeed = this.levelTime = 0;
    this.grounded = true;
    this.anchorFeet = false;
    this.shotAt = -Infinity;
    this.recoil.reset();
    this.footwork = new Footwork();
    for (const s of Object.values(this.react)) s.reset();
    for (const s of [this.gaitS, this.runS, this.sprintS, this.crouchS, this.aimS, this.landing]) s.x = s.v = 0;
  }

  /** A snapshot of this soldier; `serverTime`: the server's clock when it was taken. */
  setState(p: PlayerSnapshot, serverTime?: number) {
    const wasAlive = this.alive;
    const jumped = this.target.distanceToSquared(this.tmp.set(p.pos[0], p.pos[1], p.pos[2])) > 16;
    this.target.set(p.pos[0], p.pos[1], p.pos[2]);
    this.targetYaw = p.yaw;
    this.targetPitch = p.pitch;
    const respawned = p.alive && !wasAlive;
    if (serverTime !== undefined) {
      if (respawned || jumped) this.track.clear(); // don't glide from where it was
      this.track.push({ t: serverTime, pos: [...p.pos] as Vec3, yaw: p.yaw, pitch: p.pitch, lean: p.alive ? (p.lean ?? 0) : 0, crouching: p.alive && p.crouching });
    }
    if (!this.initialized || respawned || this.target.distanceTo(this.root.position) > 4) {
      // Appear in place (first sight, respawn or teleport) without a burst of speed
      this.root.position.copy(this.target);
      this.last.copy(this.target);
      this.vel.set(0, 0, 0);
      this.resetMotion();
      this.pitch = this.targetPitch;
      this.lean = p.lean ?? 0;
      this.crouchS.x = p.crouching ? 1 : 0;
      this.yaw = this.targetYaw;
      if (!this.initialized && !p.alive) this.settleRagdoll = true; // already lying there
      this.initialized = true;
    }
    if (respawned) this.endRagdoll();
    this.alive = p.alive;
    this.targetCrouch = p.alive && p.crouching ? 1 : 0;
    this.targetLean = p.alive ? (p.lean ?? 0) : 0;
    this.shield.visible = p.alive && p.shielded;
    this.carry(p.primary ?? 'rifle');
    this.scoped = p.alive && !!p.scoped;
  }

  /** Shows the primary weapon he carries, and moves the muzzle and ejection port to it. */
  private carry(kind: PrimaryId) {
    if (kind === this.gunKind && this.muzzle.position.lengthSq() > 0) return;
    this.gunKind = kind;
    const missing = (kind === 'mp5' && this.mp5.children.length === 0) || (kind === 'shotgun' && this.shotgun.children.length === 0);
    const shown = (this.shown = missing ? 'rifle' : kind);
    this.br7.visible = shown === 'rifle';
    this.awm.visible = shown === 'sniper';
    this.mp5.visible = shown === 'mp5';
    this.shotgun.visible = shown === 'shotgun';
    const [muzzle, eject] =
      shown === 'sniper' ? [onSniper(SNIPER_MUZZLE), onSniper(SNIPER_EJECT)]
      : shown === 'mp5' ? [onMp5(MP5_MUZZLE), onMp5(MP5_EJECT)]
      : shown === 'shotgun' ? [onShotgun(SG_MUZZLE), onShotgun(SG_EJECT)]
      : [onRifle(RIFLE_MUZZLE), onRifle(RIFLE_EJECT)];
    this.muzzle.position.set(...muzzle);
    this.eject.position.set(...eject);
  }

  /**
   * The scope's glint: while he looks through it, its lens catches the light towards the camera when
   * it points nearly at it (brightest dead on, gone past about 10° off), the same small size on
   * screen however far; it fades in from 15 m and is full from 30 m (GLINT_RANGE).
   */
  private updateGlint() {
    const g = this.glint;
    const viewer = this.viewer;
    if (!this.scoped || !this.alive || this.gunKind !== 'sniper' || !viewer) {
      g.visible = false;
      return;
    }
    this.rifle.updateWorldMatrix(true, false);
    const at = g.getWorldPosition(this.tmp);
    const fwd = new THREE.Vector3(0, 0, -1).transformDirection(this.rifle.matrixWorld);
    const to = viewer.clone().sub(at);
    const d = to.length();
    const facing = fwd.dot(to.divideScalar(Math.max(d, 1e-6)));
    const k = THREE.MathUtils.smoothstep(facing, 0.985, 0.999) * THREE.MathUtils.smoothstep(d, GLINT_RANGE[0], GLINT_RANGE[1]);
    g.visible = k > 0.02;
    if (!g.visible) return;
    g.material.opacity = k;
    g.scale.setScalar(GLINT_SIZE * (0.5 + 0.5 * k) * (0.95 + 0.05 * Math.sin(this.time * 9)));
  }

  /**
   * The player's own body (`firstPerson`) this frame: where the player is, with no smoothing since
   * the camera is there too, then animated. Hidden while dead, as the death cam drops to where the
   * body stood; it appears standing again at the next spawn.
   */
  follow(dt: number, alive: boolean, pos: Vec3, yaw: number, pitch: number, crouching: boolean, lean = 0, grounded = true) {
    this.root.visible = alive;
    if (!alive) {
      this.alive = false;
      return;
    }
    this.target.set(pos[0], pos[1], pos[2]);
    this.targetYaw = this.yaw = yaw;
    this.targetPitch = this.pitch = pitch;
    this.targetCrouch = crouching ? 1 : 0;
    this.targetLean = this.lean = lean;
    if (!this.alive || this.target.distanceTo(this.root.position) > 4) {
      // Just spawned: no burst of speed from the jump, and the crouch as it is
      this.last.copy(this.target);
      this.vel.set(0, 0, 0);
      this.resetMotion();
      this.crouch = this.crouchS.x = this.targetCrouch;
      this.crouchS.v = 0;
      this.alive = true;
    }
    this.grounded = grounded;
    this.root.position.copy(this.target);
    this.update(dt);
  }

  flash() {
    this.muzzleFlash.fire();
    this.recoil.fire(this.shown === 'mp5' ? 0.6 : this.shown === 'rifle' ? 1 : 1.5);
    this.shotAt = this.time;
  }

  /**
   * A hit: a red flash, and a shove that depends on which way the bullet was going (`from` the
   * shooter's eyes to `at`, where it struck) and how hard its round hits (`impact`, 1 = a 5.56 mm
   * round). A hit from the front tips the torso back, one from the side tips it over, one off the
   * middle twists it; a headshot snaps the head back; a hit in the legs makes the knees give; the
   * whole body staggers a little. If the hit kills, it also aims the ragdoll's fall.
   */
  hit(from: THREE.Vector3, at: THREE.Vector3, head = false, impact = 1) {
    this.hitT = 0.15;
    const rel = at.clone().sub(this.target); // from where the server had the body (see lastHit)
    this.lastHit = { dir: at.clone().sub(from), at: rel.clone(), head, impact, time: this.time };
    if (!this.alive || this.ragdoll) return;
    // The bullet's way and where it struck, in body space (x right, y up from the feet, z back)
    const d = new THREE.Vector3().subVectors(at, from).setY(0);
    if (d.lengthSq() < 1e-8) return;
    d.normalize().applyAxisAngle(UP, -this.yaw);
    const p = rel.applyAxisAngle(UP, -this.yaw);
    const legs = !head && p.y < HIP_Y - CROUCH_DROP * this.crouch;
    const torso = legs ? 0.35 : 1; // a hit in the legs hardly moves the upper body
    const j = impact * (head ? 0.6 : 1); // a headshot mostly snaps the head
    const r = this.react;
    r.pitch.v += 4.2 * j * torso * d.z; // from the front (the bullet going towards +z) it tips back
    r.roll.v -= 3.2 * j * torso * d.x; // and over the way the bullet went
    // Twist: the side that was hit is pushed on (the torque about the spine), plus a little at random
    const twist = (p.z * d.x - p.x * d.z) * 26 + (Math.random() - 0.5) * 2.5;
    r.twist.v += j * torso * THREE.MathUtils.clamp(twist, -8, 8);
    if (head) {
      r.headPitch.v += 7 * impact * d.z;
      r.headRoll.v -= 4.5 * impact * d.x + (Math.random() - 0.5) * 2 * impact;
    }
    r.dip.v += j * (legs ? 2.4 : 0.8); // the knees give a little (a lot when hit in the legs)
    r.shoveX.v += 0.9 * j * d.x;
    r.shoveZ.v += 0.9 * j * d.z;
  }

  /** How the body is drawn now, for checking your own shots against it (as the server will). */
  get drawnPose() {
    return { yaw: this.yaw, lean: this.lean, pitch: this.pitch, crouching: this.targetCrouch > 0.5 };
  }

  getMuzzleWorld(out = new THREE.Vector3()) {
    return this.muzzle.getWorldPosition(out);
  }

  /** Where a spent casing leaves the rifle, how it is turned and which way it flies (world space). */
  getEjection() {
    const quat = this.eject.getWorldQuaternion(new THREE.Quaternion());
    const up = this.rifle.getWorldQuaternion(new THREE.Quaternion());
    const dir = new THREE.Vector3(1 + (Math.random() - 0.5) * 0.3, 0.3 + (Math.random() - 0.5) * 0.3, -0.1).normalize().applyQuaternion(up);
    return { pos: this.eject.getWorldPosition(new THREE.Vector3()), quat, dir };
  }

  update(dt: number) {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.updateGlint();
    if (this.alive && this.renderTime !== null && this.track.sample(this.renderTime, this.pose)) {
      // Where it was at renderTime, between the snapshots either side: an even pace
      const q = this.pose;
      this.root.position.set(q.pos[0], q.pos[1], q.pos[2]);
      this.yaw = q.yaw;
      this.pitch = q.pitch;
      this.lean = q.lean;
      this.targetCrouch = q.crouching ? 1 : 0;
    } else {
      // No server times (or the player's own body): chase the newest snapshot
      const k = 1 - Math.exp(-dt * 16);
      this.root.position.lerp(this.target, k);
      this.yaw += angleDiff(this.yaw, this.targetYaw) * k;
      this.pitch += (this.targetPitch - this.pitch) * k;
      this.lean += (this.targetLean - this.lean) * k;
    }
    this.root.rotation.y = this.yaw;

    const p = this.root.position;
    for (const g of this.grounds) g.x = p.y; // the dirt rises from his feet
    this.position[0] = p.x; this.position[1] = p.y; this.position[2] = p.z;

    // Velocity of the body as drawn, smoothed over ~0.1 s (snapshots arrive at 30 Hz)
    const inv = 1 / Math.max(dt, 1e-3);
    this.tmp.set((p.x - this.last.x) * inv, (p.y - this.last.y) * inv, (p.z - this.last.z) * inv);
    this.last.copy(p);
    this.vel.lerp(this.tmp, 1 - Math.exp(-dt * 10));
    this.footfall = null;
    this.recoil.update(dt);
    // Remote snapshots have no ground flag. Keep the knees tucked through the apex,
    // where the vertical speed passes through zero before the descent.
    if (!this.firstPerson) {
      this.levelTime = Math.abs(this.tmp.y) > 0.5 ? 0 : this.levelTime + dt;
      if (this.levelTime === 0) this.grounded = false;
      else if (this.fallingSpeed > 0 || this.levelTime > 0.09) this.grounded = true;
    }
    if (!this.grounded && this.tmp.y < -0.5) this.fallingSpeed = Math.max(this.fallingSpeed, -this.tmp.y);
    else if (this.grounded && this.fallingSpeed > 0) {
      this.landing.v += Math.min(2.4, 0.3 * this.fallingSpeed);
      this.fallingSpeed = 0;
    }
    spring(this.landing, 0, 0.09, dt);

    if (this.ragdoll) {
      this.ragdoll.update(dt);
      this.ragdoll.apply(this.ragdollParts);
    } else {
      for (const s of Object.values(this.react)) s.update(dt);
      this.updateWallRaise(dt);
      this.animate(dt);
      if (!this.alive) this.startRagdoll(); // from the pose it was in
    }

    this.tag.position.y = 2.15 - CROUCH_DROP * this.crouch;
    this.shield.position.y = 0.95 - CROUCH_DROP * 0.5 * this.crouch;
    this.tag.visible = this.alive;

    // Hit flash + muzzle flash. The flash is a tint, not a glow: what shows a hit is the body
    // being shoved (see hit), and a full red glow hid that for the first tenth of a second.
    if (this.hitT > 0 || this.mats[0].emissiveIntensity > 0) {
      this.hitT = Math.max(0, this.hitT - dt);
      const v = this.hitT / 0.15;
      for (const m of this.mats) {
        m.emissive.setRGB(1, 0.15, 0.1);
        m.emissiveIntensity = v * 0.35;
      }
    }
    this.muzzleFlash.update(dt);
  }

  /**
   * The rifle comes up against a wall or obstacle close in front, as the player's own gun does:
   * a ray from the shoulders along the aim, against the level.
   */
  private updateWallRaise(dt: number) {
    let target = 0;
    if (this.alive) {
      const p = this.root.position;
      const [rx, rz] = rightOf(this.yaw);
      const side = this.lean * (LEAN_HIPS + SHOULDER_Y * Math.sin(LEAN_TRUNK));
      const o: Vec3 = [p.x + rx * side, p.y + HIP_Y + SHOULDER_Y - CROUCH_DROP * this.crouch, p.z + rz * side];
      const t = raycastWorld(o, dirFromYawPitch(this.yaw, this.pitch), WALL_REACH, MAP_BOXES)?.t ?? WALL_REACH;
      target = THREE.MathUtils.clamp((WALL_REACH - t) / (WALL_REACH - WALL_RAISED), 0, 1);
    }
    this.wallRaise += (target - this.wallRaise) * (1 - Math.exp(-dt * 12));
  }

  /**
   * The living pose: gait, crouch, jump, lean and aim.
   *
   * The gait follows how people really move. Steps come at a natural rate for the speed (about
   * 1.9 a second walking slowly, 3 running, 3.6 sprinting) and each foot stays planted for as
   * far as the leg can reach, so at a run there is a moment in the air between steps. Planted
   * feet move back exactly as fast as the body moves on, so they don't skate. The hips sink and
   * rise twice a cycle (lowest as each foot takes the weight), shift over the standing leg and
   * drop on the side of the swinging one; the shoulders turn against the hips. Running, the heel
   * kicks up behind before the knee drives forward; sprinting, the rifle comes down across the
   * chest and swings with the stride.
   */
  private animate(dt: number) {
    this.local.set(this.vel.x, 0, this.vel.z).applyAxisAngle(UP, -this.yaw);
    const speed = Math.hypot(this.local.x, this.local.z);

    spring(this.crouchS, this.targetCrouch, 0.065, dt);
    this.crouch = THREE.MathUtils.clamp(this.crouchS.x, 0, 1);
    spring(this.gaitS, smoothstep(0.25, 1.4, speed), 0.1, dt);
    this.gait = THREE.MathUtils.clamp(this.gaitS.x, 0, 1);
    const airborne = this.alive && !this.grounded ? 1 : 0;
    this.air += (airborne - this.air) * (1 - Math.exp(-dt * (airborne ? 10 : 24)));

    spring(this.runS, smoothstep(2.0, 3.2, speed), 0.06, dt);
    // Sprinting is picked from speed, but a player who fires has stopped sprinting while still
    // going fast for a moment: so for a while after a shot the rifle stays up, and comes up quickly
    const shooting = this.time - this.shotAt < SHOT_RAISE;
    spring(this.sprintS, shooting ? 0 : smoothstep(5.8, 7.2, speed), shooting ? 0.03 : 0.06, dt);
    // Aiming down the sights: while he fires (and a moment after), and while he looks through a scope.
    // It comes up quickly and goes down slowly.
    const aiming = this.alive && (this.time - this.shotAt < AIM_HOLD || this.scoped) ? 1 : 0;
    spring(this.aimS, aiming, aiming ? 0.05 : 0.12, dt);
    const run = THREE.MathUtils.clamp(this.runS.x, 0, 1) * (1 - 0.7 * this.crouch); // 0 walking .. 1 running (with a flight phase)
    const sprint = THREE.MathUtils.clamp(this.sprintS.x, 0, 1) * (1 - this.crouch); // the rifle comes down
    const ads = THREE.MathUtils.clamp(this.aimS.x, 0, 1) * (1 - sprint);
    // Shorten the stride through a direction reversal. Normalizing tiny velocities
    // would swing the feet from full forward to full backward in one frame.
    const dirX = this.local.x / Math.max(1.4, speed);
    const dirZ = this.local.z / Math.max(1.4, speed);
    const forward = -dirZ; // 1 walking forwards, -1 backwards, 0 strafing
    const g = this.gait * (1 - this.air);

    // Cadence (cycles a second: two steps each) for the speed, walking and running
    const v = Math.max(speed, 0.8);
    const walkRate = 0.6 + 0.22 * Math.min(v, 2);
    const runRate = 1.28 + 0.095 * Math.max(0, v - 2.8);
    let rate = THREE.MathUtils.lerp(walkRate, runRate, run);
    // How low the hips go: knees bend more for a run, a sprint and a crouch
    const sink = (0.05 + 0.03 * run + 0.03 * sprint) * g;
    const react = this.react;
    const hipBase = HIP_Y - CROUCH_DROP * this.crouch - sink - react.dip.x - this.landing.x; // a hit makes the knees give
    this.body.position.set(react.shoveX.x, 0, react.shoveZ.x); // ...and the body stagger
    // Planted foot travel: what the gait wants (a long contact walking, a short one running),
    // but no more than the legs can reach from that hip height (the heel lifts at the end)
    const reachY = hipBase - ANKLE_Y - 0.04;
    const reach = 2 * Math.sqrt(Math.max(0, REACH * REACH * 0.94 - reachY * reachY));
    const maxStride = Math.max(0.05, Math.min(reach, 0.95 - 0.25 * this.crouch)) * (1 - 0.4 * Math.abs(dirX));
    // Walking and crouching always keep a foot on the ground: quicker steps if the legs can't reach
    const minDuty = Math.max(0.5 * (1 - run), 0.4 * this.crouch);
    rate = Math.max(rate, (minDuty * v) / maxStride);
    const cycle = v / rate; // ground covered per cycle
    const wanted = THREE.MathUtils.lerp(0.6, 0.3 - 0.05 * sprint, run) * cycle;
    const stride = Math.min(wanted, maxStride);
    const duty = THREE.MathUtils.clamp(stride / cycle, 0.18, 0.66); // share of the cycle each foot is down
    const previous = this.phase;
    this.phase = (previous + rate * dt * smoothstep(0.25, 0.8, speed) * (1 - this.air)) % 1;
    // The boots touch down half a cycle apart. Play the step on the frame we see it.
    if (this.alive && this.grounded && this.air < 0.15 && speed > 1.2 && Math.floor(previous * 2) !== Math.floor(this.phase * 2)) {
      this.footfall = this.targetCrouch ? 'crouch' : speed > 7 ? 'sprint' : 'walk';
    }

    // Hips: lowest as each foot takes the weight, over the standing leg, dropping on the swing side
    const step = Math.cos(2 * Math.PI * (this.phase - duty / 2)); // +1: left foot mid-stance, -1: right
    const bob = (0.012 + 0.035 * run + 0.015 * sprint) * g * Math.cos(4 * Math.PI * (this.phase - duty / 2));
    const idle = 1 - this.gait;
    const breathe = Math.sin(this.time * 1.8);
    const hipY = hipBase - bob - 0.012 * idle * (1 + Math.sin(this.time * 0.6));
    const hipYaw = (0.14 - 0.04 * run) * g * forward * Math.sin(2 * Math.PI * this.phase);
    const shift = -(0.022 - 0.012 * run) * g * step; // towards the standing foot
    const sway = 0.012 * idle * Math.sin(this.time * 0.6) + shift; // and the idle weight shift
    const hipRoll = -0.05 * g * step * (1 - 0.5 * this.crouch);

    const leanX = LEAN_HIPS * this.lean; // the hips move over with a lean; the feet stay put
    // Looking up or down he hinges at the hips (hingeHips: the server's head sphere moves with it),
    // so his chest turns with the gun and its butt stays flat in his shoulder; the hips go back
    // (forward looking up) and a little down, the feet staying put. Your own body doesn't.
    const stand = hingeHips(this.firstPerson ? 0 : this.pitch, false), low = hingeHips(this.firstPerson ? 0 : this.pitch, true);
    const hinge = stand.bend;
    const hipBack = stand.back;
    const hipDrop = THREE.MathUtils.lerp(stand.drop, low.drop, this.crouch);
    this.pelvis.position.set(sway + leanX, hipY - hipDrop, hipBack);
    this.pelvis.rotation.set(0, hipYaw, hipRoll);

    // Legs: foot targets in body space, then two-bone IK
    const lift = (0.08 + 0.1 * run + 0.12 * sprint) * (1 - 0.4 * this.crouch);
    this.legs.forEach((leg, i) => {
      const u = (this.phase + (i === 0 ? 0 : 0.5)) % 1;
      let s: number; // position along the direction of travel, -stride/2 .. +stride/2
      let h = 0; // foot lift
      let toe = 0; // foot pitch, toes up positive
      if (u < duty) {
        const t = u / duty;
        s = stride * (0.5 - t);
        toe = -0.55 * smoothstep(0.65, 1, t); // the heel rises before toe-off...
        h = 0.05 * smoothstep(0.6, 1, t); // ...lifting the ankle, so the leg reaches further back
      } else {
        const t = (u - duty) / (1 - duty);
        // Running, the foot keeps going back and up after toe-off (the heel kicks up), then the
        // knee drives it forward to land a little ahead
        const e = t * t * (3 - 2 * t);
        const late = THREE.MathUtils.lerp(e, smoothstep(0.15, 1, t), run);
        // Carry the planted foot's backward speed through both ends of the swing.
        // Taper that motion close to the contacts so a sprint can't overextend the leg.
        const edge = Math.min(t, 1 - t);
        const travel = stride * (1 - duty) / duty;
        const sweep = edge * Math.max(0, 1 - edge / 0.13) ** 2 * travel;
        s = stride * (late - 0.5) + (t < 0.5 ? -sweep : sweep);
        // Keep the heel height and toe angle at lift-off, clear the ground early,
        // then roll the toe back to level as the heel lands.
        const peak = 0.44 - 0.12 * run;
        h = 0.05 + (lift - 0.05) * smoothstep(0, peak, t) - lift * smoothstep(peak, 1, t);
        toe = -0.55 + 0.76 * smoothstep(0.12, 0.78, t) - 0.21 * smoothstep(0.78, 1, t);
      }
      // Side steps: a wider stance, and a foot never crosses over to the other side
      let fx = leg.side * (HIP_X + 0.015 + 0.07 * Math.abs(dirX) * g) + dirX * s * g;
      if (leg.side * fx < 0.05) fx = leg.side * 0.05;
      fx += sway;
      const fz = dirZ * s * g + 0.02;
      this.gaitFeet[i].x = fx;
      this.gaitFeet[i].z = fz;
      this.footY[i] = ANKLE_Y + h * g;
      this.footToe[i] = toe * g * Math.max(0, forward);
    });

    // Standing: the feet stay where they are while the body turns or shifts, and step to catch up
    // (footwork.ts). Some give either way, so it doesn't flicker on and off.
    const standing = this.alive && this.air < 0.05 && !this.ragdoll;
    this.anchorFeet = this.anchorFeet ? standing && speed < 0.9 && this.gait < 0.35 : standing && speed < 0.5 && this.gait < 0.15;
    // Where the body stands in the world (your own body hangs in a rig that moves behind the camera)
    const r = this.root.position, rig = this.root.parent?.position;
    if (dt > 0) this.footwork.update(dt, this.anchorFeet, r.x + (rig?.x ?? 0), r.z + (rig?.z ?? 0), this.yaw, this.gaitFeet, this.restFeet, this.planted);
    const w = this.footwork.weight;

    this.legs.forEach((leg, i) => {
      const p = this.planted[i];
      let fx = THREE.MathUtils.lerp(this.gaitFeet[i].x, p.x, w);
      let fz = THREE.MathUtils.lerp(this.gaitFeet[i].z, p.z, w);
      let fy = this.footY[i] + p.lift * w;
      let toe = this.footToe[i] * (1 - w);
      const twist = p.twist * w;
      // In the air: one knee drawn up, the other leg trailing
      if (this.air > 0) {
        const a = this.air;
        fx = THREE.MathUtils.lerp(fx, leg.side * HIP_X, a);
        fy = THREE.MathUtils.lerp(fy, hipY - (i === 0 ? 0.5 : 0.72), a);
        fz = THREE.MathUtils.lerp(fz, i === 0 ? -0.18 : 0.12, a);
        toe = THREE.MathUtils.lerp(toe, -0.4, a);
      }
      this.solveLeg(leg, fx, fy, fz - hipBack, hipY - hipDrop, hipYaw, hipRoll, sway + leanX, toe, twist - hipYaw * w);
    });

    // Torso: lean into the run, the sprint and the crouch, turn against the hips, rock a little
    // with each step; a hit shoves it back, tips it and twists it. Your own body leans less, as a
    // full lean would bring the chest up under the camera.
    const lean =
      -(0.12 * run * Math.max(0, forward) + 0.12 * sprint * Math.max(0, forward) + 0.05 * g + 0.18 * this.crouch) *
      (this.firstPerson ? OWN_LEAN : 1);
    const rock = 0.025 * g * step * (1 - this.crouch);
    const roll = -0.06 * g * dirX * run + rock + 0.01 * breathe * idle;
    // A sideways lean tips the torso over from the hips (LEAN_TRUNK)
    const tip = -LEAN_TRUNK * this.lean;
    // Holding the rifle the torso is turned side-on (bladed: the left shoulder forward), more when
    // aiming, less in a sprint; the shoulders and head turn back to face the aim
    const blade = this.firstPerson ? 0 : THREE.MathUtils.lerp(READY.blade, AIM.blade, ads) * (1 - 0.4 * sprint); // (your own body: your torso, seen looking down, stays square)
    // (aiming, the hinge takes the place of the lean into the run or the crouch, so the chest is
    // square to the gun and the butt flat in the shoulder)
    const bodyPitch = (this.firstPerson ? lean : lean * (1 - ads)) + hinge;
    this.trunk.position.set(sway * 0.6 + leanX, hipY - hipDrop + bob * 0.3, hipBack);
    this.trunk.rotation.set(bodyPitch + react.pitch.x, -hipYaw * 0.6 + react.twist.x + blade, roll + react.roll.x + tip);
    // Aim: the head and rifle follow the view whatever the torso does (the head steadies itself).
    // A hit's jolt is mostly taken back here too (UPPER_STEADY): the torso shows it, while the head
    // stays close to the server's head sphere, which doesn't move, so shots at the head you see
    // still land.
    const steady = UPPER_STEADY;
    // ...and the shoulders and head take most of that back, staying tilted as far as the view is
    const untip = -tip - LEAN_ROLL * this.lean;
    const aimPitch = THREE.MathUtils.clamp(this.pitch, -1, 1) - bodyPitch - steady * react.pitch.x;
    this.upper.rotation.set(aimPitch, hipYaw * 0.6 - blade, -roll - steady * react.roll.x + untip);
    // Aiming up or down, the shoulders turn with the aim but the torso doesn't: the rifle and head
    // turn about the shoulder pocket instead of the shoulders' middle, so the butt stays in it and
    // his eye on the sight. Aiming down they turn about the butt's toe, up about its heel (about its
    // middle, the other end would swing back into his chest or the strap).
    _q.setFromAxisAngle(_x.set(1, 0, 0), -aimPitch);
    _v.set(...AIM.pocket).add(_w.set(0, aimPitch > 0 ? BUTT_HALF : -BUTT_HALF, 0));
    const toe = _c.copy(_v).applyQuaternion(_q).sub(_v);
    // A headshot snaps the head; aiming, it comes forward and down onto the stock
    const hd = AIM_HEAD[this.shown];
    this.head.rotation.set(react.headPitch.x + hd.pitch * ads, 0, react.headRoll.x + hd.roll * ads);
    this.head.position.set(toe.x + hd.at[0] * ads, toe.y + hd.at[1] * ads, toe.z + hd.at[2] * ads);
    this.upper.position.y = SHOULDER_Y + 0.006 * breathe * idle + 0.01 * g * Math.cos(4 * Math.PI * this.phase);
    // The rifle bounces a little with the steps; sprinting, it comes down across the chest
    // (muzzle low and to the left) and swings with the stride
    // (and against a wall in front it comes back and up, muzzle high)
    const swing = Math.sin(2 * Math.PI * this.phase);
    const raise = this.wallRaise * this.wallRaise * (3 - 2 * this.wallRaise) * (1 - sprint);
    this.hold.rotation.set(
      0.04 * this.recoil.kick - 0.62 * sprint - 0.02 * g * (1 - sprint) * Math.cos(4 * Math.PI * (this.phase - duty / 2)) + 0.85 * raise,
      0.3 * sprint + 0.1 * sprint * swing + 0.008 * this.recoil.yaw,
      -0.25 * sprint + 0.02 * g * swing,
    );
    // All of it about the shoulder pocket, so the butt stays in it; against a wall he also lifts the
    // rifle off it, forward and down (the butt's top would swing back into his face), and in a
    // sprint carries it a little forward, clear of the plate carrier
    _q.setFromEuler(this.hold.rotation);
    this.hold.position.set(...AIM.pocket).sub(_v.set(...AIM.pocket).applyQuaternion(_q)).add(toe).add(_v.set(0, -0.05 * raise, -0.12 * raise - 0.06 * sprint));
    // Aiming, the rifle at his eye (aimPlace); at the ready, the muzzle down about the butt's toe
    const gun = this.shown;
    const at = this.aimAt[gun];
    this.rifle.quaternion.setFromAxisAngle(_x.set(1, 0, 0), READY.pitch * (1 - ads));
    _w.set(GUN[gun].butt[0], GUN[gun].toe, GUN[gun].butt[2]).add(at); // the toe, where it sits aiming
    this.rifle.position.copy(_w).sub(_v.set(GUN[gun].butt[0], GUN[gun].toe, GUN[gun].butt[2]).applyQuaternion(this.rifle.quaternion));
    this.poseArms(blade, ads);
  }

  /**
   * Where each rifle sits aiming (its group's place in the shoulders' space): the sight line through
   * the right eye, with the head where aiming puts it, and the butt pad's back at the pocket's depth.
   * The butt's height and side then follow from the eye: the head's pose is set so they come out at
   * the pocket.
   */
  private aimPlace() {
    for (const gun of ['rifle', 'sniper', 'mp5', 'shotgun'] as const) rifleAimAt(this.eye, gun, this.aimAt[gun]);
  }

  /**
   * The arms, from their sockets in the (turned) shoulders to the hands on the rifle: each hand goes
   * where the rifle has moved it, the elbow where two-bone IK puts it, and the upper arm, forearm and
   * hand pieces are turned from how they were built (aiming) to there. The hold's space throughout.
   */
  private poseArms(blade: number, ads: number) {
    const sl = sleeves();
    this.hold.updateMatrix();
    this.rifle.updateMatrix();
    const holdInv = _m.copy(this.hold.matrix).invert();
    const holdTurn = _q2.copy(this.hold.quaternion).invert();
    [sl.right, sl.left].forEach((b, i) => {
      const protract = THREE.MathUtils.lerp(READY.protract[i], AIM.protract[i], ads);
      const s = socketAt(b.socket, blade, protract, THREE.MathUtils.lerp(READY.shrug, AIM.shrug, ads), this.joint.s[i]).applyMatrix4(holdInv);
      // (the left hand a little further back and up on the MP5's handguard, forward on the 870's fore-end)
      const moved = i === 1 ? LEFT_ON[this.shown] : undefined;
      const w = this.joint.w[i].copy(b.w);
      if (moved) w.add(moved);
      w.applyMatrix4(this.rifle.matrix);
      const pole = _p.copy(b.pole).applyQuaternion(holdTurn);
      const e = this.joint.e[i];
      // Out of reach, the shoulder reaches after the hand (as far as REACH_MORE)
      const short = Math.min(elbowAt(s, w, ARM_UPPER, ARM_FORE, pole, e), REACH_MORE);
      if (short > 0) s.add(_a.subVectors(w, s).setLength(short));
      this.reachGap[i] = elbowAt(s, w, ARM_UPPER, ARM_FORE, pole, e);
      this.joint.h[i].copy(b.hand);
      if (moved) this.joint.h[i].add(moved);
      this.joint.h[i].applyMatrix4(this.rifle.matrix);
      // Upper arm: about its socket, its frame from the bone and the way the forearm goes
      const upper = this.arms[2 * i];
      boneFrame(_a.subVectors(e, s), _b.subVectors(w, e), pole, upper.quaternion).multiply(b.upperFrame);
      upper.position.copy(s).sub(_v.copy(b.s).applyQuaternion(upper.quaternion));
      // Forearm: from the wrist, its frame from the bone and the way the palm faces now
      const fore = this.arms[2 * i + 1];
      boneFrame(_a.subVectors(w, e), _b.copy(b.palm).applyQuaternion(this.rifle.quaternion), pole, fore.quaternion).multiply(b.foreFrame);
      fore.position.copy(w).sub(_v.copy(b.w).applyQuaternion(fore.quaternion));
      // Hand: on the rifle, in the forearm's space
      const hand = this.hands[i];
      _q.copy(fore.quaternion).invert();
      hand.quaternion.copy(_q).multiply(this.rifle.quaternion);
      hand.position.copy(this.rifle.position);
      if (moved) hand.position.add(_v.copy(moved).applyQuaternion(this.rifle.quaternion));
      hand.position.sub(fore.position).applyQuaternion(_q);
    });
  }

  /** Hands the body to a ragdoll, starting from the current pose and pushed by the last hit. */
  private startRagdoll() {
    // The hit reactions go first: the ragdoll takes the lengths and limits of its neck and torso
    // from the pose it starts in, so a head still snapped back or a trunk still twisted by an
    // earlier hit would stay that way for good. The killing hit's push is in deathVelocities.
    for (const s of Object.values(this.react)) s.reset();
    this.animate(0);
    this.root.updateMatrixWorld(true);
    const at = (o: THREE.Object3D, x: number, y: number, z: number) => o.localToWorld(new THREE.Vector3(x, y, z));
    const pts: THREE.Vector3[] = new Array(JOINT_COUNT);
    const a = this.hold; // the arms hang from `hold`, which a sprint turns; their joints as posed (poseArms)
    const jt = this.joint;
    const on = (p: THREE.Vector3) => a.localToWorld(p.clone());
    pts[J.HEAD] = at(this.head, 0, HEAD_Y, 0);
    pts[J.SH_L] = on(jt.s[1]);
    pts[J.SH_R] = on(jt.s[0]);
    pts[J.EL_L] = on(jt.e[1]);
    pts[J.EL_R] = on(jt.e[0]);
    pts[J.HA_L] = on(jt.h[1]);
    pts[J.HA_R] = on(jt.h[0]);
    const [left, right] = this.legs;
    pts[J.HIP_L] = left.hip.getWorldPosition(new THREE.Vector3());
    pts[J.HIP_R] = right.hip.getWorldPosition(new THREE.Vector3());
    pts[J.KN_L] = left.knee.getWorldPosition(new THREE.Vector3());
    pts[J.KN_R] = right.knee.getWorldPosition(new THREE.Vector3());
    pts[J.AN_L] = left.ankle.getWorldPosition(new THREE.Vector3());
    pts[J.AN_R] = right.ankle.getWorldPosition(new THREE.Vector3());
    pts[J.TO_L] = at(left.ankle, 0, -0.057, -0.165);
    pts[J.TO_R] = at(right.ankle, 0, -0.057, -0.165);
    pts[J.BACK] = at(this.trunk, 0, 0.37, 0.2);
    pts[J.FRONT] = at(this.trunk, 0, 0.3, -0.07);
    pts[J.GUN_REAR] = at(this.rifle, ...onRifle([0, -0.088, 0.193])); // the grip's top
    pts[J.GUN_FRONT] = at(this.rifle, ...onRifle([0, -0.053, -0.467])); // the barrel, past the handguard
    pts[J.GUN_LOW] = at(this.rifle, ...onRifle([0, -0.238, -0.037])); // the magazine's foot

    this.ragdoll = new Ragdoll(pts, this.deathVelocities(pts));
    const hips = [J.HIP_L, J.HIP_R] as const, shoulders = [J.SH_L, J.SH_R] as const;
    const parts: RagdollPart[] = [
      { obj: this.pelvis, anchor: hips, axis: [hips, shoulders], side: [J.HIP_L, J.HIP_R] },
      { obj: this.trunk, anchor: hips, axis: [hips, shoulders], side: [J.SH_L, J.SH_R] },
      { obj: this.head, anchor: J.HEAD, axis: [shoulders, J.HEAD], side: [J.SH_L, J.SH_R] },
      { obj: this.arms[0], anchor: J.SH_R, axis: [J.SH_R, J.EL_R] },
      { obj: this.arms[1], anchor: J.EL_R, axis: [J.EL_R, J.HA_R] },
      { obj: this.arms[2], anchor: J.SH_L, axis: [J.SH_L, J.EL_L] },
      { obj: this.arms[3], anchor: J.EL_L, axis: [J.EL_L, J.HA_L] },
      { obj: this.rifle, anchor: J.GUN_REAR, axis: [J.GUN_REAR, J.GUN_FRONT], side: [J.GUN_REAR, J.GUN_LOW] },
    ];
    for (const [leg, hip, kn, an, to] of [[left, J.HIP_L, J.KN_L, J.AN_L, J.TO_L], [right, J.HIP_R, J.KN_R, J.AN_R, J.TO_R]] as const) {
      parts.push(
        { obj: leg.hip, anchor: hip, axis: [hip, kn] },
        { obj: leg.knee, anchor: kn, axis: [kn, an], side: [an, to] },
        { obj: leg.ankle, anchor: an, axis: [an, to], side: [an, kn] },
      );
    }
    this.ragdoll.bind(parts);
    for (const h of this.home) this.ragdollParts.attach(h.obj);
    if (this.settleRagdoll) {
      this.ragdoll.settle(3);
      this.ragdoll.apply(this.ragdollParts);
    }
    this.settleRagdoll = false;
  }

  /**
   * How fast each point moves as the ragdoll takes over: the soldier's own movement, the knees
   * giving way, a shove where the killing shot struck (harder for a heavier round) and the body
   * tipping over after it.
   *
   * The body falls mostly the way the bullet went, but turned 30-55° towards the side it was hit
   * on. Falling straight along the shooter's line of sight, a body only seemed to drop to the
   * floor from where the shooter stood, above all after a headshot (it fell fast, and away).
   */
  private deathVelocities(pts: THREE.Vector3[]) {
    const base = this.vel.clone().clampLength(0, 7).multiplyScalar(0.85);
    const vel = pts.map(() => base.clone());
    const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, this.yaw);
    // The knees give way: they buckle forwards and the hips start to sink
    vel[J.KN_L].addScaledVector(forward, 0.6);
    vel[J.KN_R].addScaledVector(forward, 0.6);
    vel[J.HIP_L].y -= 0.5;
    vel[J.HIP_R].y -= 0.5;
    const mid = (a: number, b: number) => pts[a].clone().add(pts[b]).multiplyScalar(0.5);
    const chest = mid(J.SH_L, J.SH_R);
    const hips = mid(J.HIP_L, J.HIP_R);
    const feet = Math.min(pts[J.AN_L].y, pts[J.AN_R].y);
    const height = (p: THREE.Vector3) => THREE.MathUtils.clamp((p.y - feet) / 1.4, 0, 1); // topples about the feet
    const hit = this.lastHit && this.time - this.lastHit.time < 0.5 ? this.lastHit : null;
    if (hit) {
      const at = this.root.position.clone().add(hit.at); // where it struck, on the body as drawn
      const dir = hit.dir.clone();
      dir.y *= 0.3;
      dir.normalize();
      const flat = new THREE.Vector3(dir.x, 0, dir.z);
      if (flat.lengthSq() < 1e-6) flat.copy(forward).negate(); // shot from straight above
      flat.normalize();
      const right = new THREE.Vector3().crossVectors(flat, UP); // right of the bullet's way
      // The side it struck, as the shooter saw it (at random when dead centre)
      const off = at.clone().sub(hips).dot(right);
      const side = Math.abs(off) > 0.04 ? Math.sign(off) : Math.random() < 0.5 ? -1 : 1;
      const turn = side * (0.5 + Math.random() * 0.45);
      const topple = flat.clone().multiplyScalar(Math.cos(turn)).addScaledVector(right, Math.sin(turn));
      // ...and it twists: the shoulder on that side is thrown back, the other one comes round
      const [near, far] = pts[J.SH_R].dot(right) * side > pts[J.SH_L].dot(right) * side ? [J.SH_R, J.SH_L] : [J.SH_L, J.SH_R];
      vel[near].addScaledVector(flat, 1.1 * hit.impact);
      vel[far].addScaledVector(flat, -0.5 * hit.impact);
      // Where the shove lands: the head, or the spine (or the legs) at the height it struck, on
      // the side it struck, so an off-centre hit also spins the body
      const knees = mid(J.KN_L, J.KN_R);
      const focus = hit.head
        ? pts[J.HEAD].clone()
        : at.y < hips.y
          ? hips.clone().lerp(knees, THREE.MathUtils.clamp((hips.y - at.y) / Math.max(0.1, hips.y - knees.y), 0, 1))
          : hips.clone().lerp(chest, THREE.MathUtils.clamp((at.y - hips.y) / Math.max(0.1, chest.y - hips.y), 0, 1));
      focus.addScaledVector(right, THREE.MathUtils.clamp(off, -0.2, 0.2));
      const push = (hit.head ? 3.8 : 2.8) * hit.impact;
      const tip = 0.5 + 0.6 * hit.impact;
      pts.forEach((p, i) => {
        vel[i].addScaledVector(dir, push * Math.exp(-p.distanceToSquared(focus) / 0.08));
        vel[i].addScaledVector(topple, tip * height(p));
      });
    } else {
      // The shot wasn't seen: topple in a random direction, most often backwards
      const a = Math.random() < 0.55 ? (Math.random() - 0.5) * 1.6 : Math.random() * Math.PI * 2;
      const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).applyAxisAngle(UP, this.yaw); // a = 0: backwards
      pts.forEach((p, i) => vel[i].addScaledVector(dir, 1.6 * height(p)));
    }
    this.lastHit = null;
    return vel;
  }

  /** Puts the body parts back where they hang while alive (on respawn). */
  private endRagdoll() {
    if (!this.ragdoll) return;
    this.ragdoll = null;
    for (const h of this.home) {
      h.parent.add(h.obj);
      h.obj.position.copy(h.pos);
      h.obj.quaternion.copy(h.quat);
    }
  }

  /**
   * Points the leg at an ankle target given in body space, keeping the boot level (plus `toe`).
   * The pelvis is turned by `hipYaw` and rolled by `hipRoll` (which raises one hip joint and
   * lowers the other); the leg undoes the roll so the foot lands where it should.
   */
  /** `twist`: the whole leg turned about the vertical (rad), for a foot planted at an angle to the body */
  private solveLeg(leg: Leg, fx: number, fy: number, fz: number, hipY: number, hipYaw: number, hipRoll: number, sway: number, toe: number, twist = 0) {
    // Into the pelvis frame (it is turned by hipYaw), relative to this hip joint
    let x = fx - sway, z = fz;
    const c = Math.cos(-hipYaw), s = Math.sin(-hipYaw);
    [x, z] = [x * c + z * s, -x * s + z * c];
    // ...and into the leg's own frame, turned by `twist` about the hip
    const tc = Math.cos(twist), ts = Math.sin(twist);
    const ox = x - leg.side * HIP_X;
    const dx = ox * tc - z * ts;
    const dy = fy - (hipY + leg.side * HIP_X * Math.sin(hipRoll));
    const dz = ox * ts + z * tc;
    const roll = Math.atan2(dx, -dy);
    const v = Math.hypot(dx, dy); // length in the leg's plane, downwards
    const d = Math.min(REACH, Math.hypot(v, dz));
    const thighToFoot = Math.acos(THREE.MathUtils.clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1));
    const bend = Math.PI - Math.acos(THREE.MathUtils.clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
    const swing = Math.atan2(-dz, v) + thighToFoot; // positive swings the leg forwards (-z)
    leg.hip.rotation.set(swing, twist, roll - hipRoll);
    leg.knee.rotation.x = -bend;
    leg.ankle.rotation.set(bend - swing + toe, 0, -roll);
  }

  /** Release the rig's own geometry and materials. Shared maps and shapes stay cached. */
  dispose() {
    this.root.removeFromParent();
    this.muzzleFlash.group.removeFromParent(); // its shapes and textures are shared
    this.muzzleFlash.dispose();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        if (o instanceof THREE.Mesh && !o.userData.shared) o.geometry.dispose(); // sprites share one geometry, and the rifles theirs
        const m = o.material as THREE.Material & { map?: THREE.Texture | null };
        if (!o.userData.sharedMap && !m.map?.userData.shared) m.map?.dispose(); // the name tag (the face's, the eyes', the rifle's and the cloth's maps are shared by every soldier)
        m.dispose();
      }
    });
  }

}
