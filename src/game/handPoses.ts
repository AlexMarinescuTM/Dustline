// Every posed hand in the game, and the boots: how each hand holds its gun or grenade (bent round
// the shapes it holds, see hand.ts), built once and kept. Building them all takes a couple of
// seconds, so prewarmHands() starts a worker on them as soon as the game loads (while the menu is
// up). Deployment waits for the finished batch before constructing any rigs.
import * as THREE from 'three';
import { GRENADE } from '../../shared/constants';
import { bootGeometry, primeBootGeometry, type BootGeometry } from './boot';
import {
  HANDGUARD, PISTOL_FRAME, PISTOL_FRAME_W, PISTOL_GUARD, PISTOL_MAG, PISTOL_PANELS, PISTOL_PANELS_W, PISTOL_SLIDE, PISTOL_TRIGGER, PISTOL_TRIGGER_W,
  RIFLE_CHARGER, RIFLE_GRIP, RIFLE_GRIP_W, RIFLE_GUARD, RIFLE_GUARD_HOLE, RIFLE_GUARD_W, RIFLE_LOWER, RIFLE_LOWER_W, RIFLE_TRIGGER, RIFLE_TRIGGER_W,
  SNIPER_BOLT, SNIPER_BORE, SNIPER_FORE, SNIPER_FORE_SHAPE, SNIPER_GRIP, SNIPER_GRIP_W, SNIPER_GUARD, SNIPER_GUARD_HOLE, SNIPER_GUARD_W, SNIPER_MAG,
  SNIPER_STOCK, SNIPER_STOCK_W, SNIPER_THUMBHOLE, SNIPER_TRIGGER, SNIPER_TRIGGER_W,
  MP5_CHARGER, MP5_GRIP, MP5_GRIP_W, MP5_GUARD, MP5_GUARD_HOLE, MP5_GUARD_W, MP5_HANDGUARD, MP5_LOWER, MP5_LOWER_W, MP5_MAG, MP5_TRIGGER, MP5_TRIGGER_W,
  SG_FORE, SG_GRIP, SG_GRIP_W, SG_GUARD, SG_GUARD_HOLE, SG_GUARD_W, SG_LOWER, SG_LOWER_W, SG_RECEIVER, SG_SHELL, SG_TRIGGER, SG_TRIGGER_W,
} from './gunShapes';
import { buildHand, curlFinger, curlThumb, handPose, handScene, hookPoint, seat, skeleton, type HandDetail, type HandGeometry, type HandPose } from './hand';
import { profileX, RoundBox, union, type Sdf, type V3 } from './sdfMesh';

// ---- What the hands hold ------------------------------------------------------------------

/** The rifle's handguard for the hand to grip (gunShapes.ts): its rounded rectangle along z, and the bare barrel over it. */
export function handguardSdf(): Sdf {
  const { y: axis, z0, z1, lower } = HANDGUARD;
  const half = (h: { halfW: number; y0: number; y1: number; r: number }): Sdf => {
    const cy = axis + (h.y0 + h.y1) / 2, hy = (h.y1 - h.y0) / 2;
    return (x, y, z) => {
      // a rounded rectangle across (x, y)...
      const qx = Math.abs(x) - h.halfW + h.r, qy = Math.abs(y - cy) - hy + h.r;
      const across = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - h.r;
      // ...from z0 to z1
      const along = Math.max(z0 - z, z - z1);
      return Math.min(Math.max(across, along), 0) + Math.hypot(Math.max(across, 0), Math.max(along, 0));
    };
  };
  const barrel: Sdf = (x, y, z) => Math.max(Math.hypot(x, y - axis) - 0.0125, z0 - z, z - z1);
  return union(half(lower), barrel);
}

const R = GRENADE.radius;
/** A point `r` from the grenade's centre at height `y`, `deg` degrees round from the camera side (towards +x). */
const around = (deg: number, r: number, y: number): V3 => {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a) * r, y, Math.cos(a) * r];
};
/** The grenade's body for the fingers to close round: a ball, a little proud of it where the lever lies. */
const BALL: Sdf = (x, y, z) => Math.hypot(x, y, z) - R - 0.0015;
/** Where the grenade's pull ring sits on the left index finger (the left hand's origin, grenadeView). */
export const LEFT_HOOK_AT: V3 = [-0.017, 0.004, 0.013];

// The soldier's rifle (Soldier.ts) is the player's own (rifleModel.ts): where its body's origin
// sits, in the soldier's shoulder space, as his hands are posed round its grip and handguard. Soldier.ts
// moves the rifle, hands and all, to where he holds it: aiming, the butt in the pocket in front of his
// right shoulder and the sight line at his right eye (rifleAimAt); at the ready, the muzzle down.
export const SOLDIER_RIFLE: V3 = [0.05, 0.206, -0.518];
/** A shape in the rifle's body space, moved to where the soldier holds it. */
const onSoldier = (f: Sdf): Sdf => (x, y, z) => f(x - SOLDIER_RIFLE[0], y - SOLDIER_RIFLE[1], z - SOLDIER_RIFLE[2]);
const toSoldier = (p: V3): V3 => [p[0] + SOLDIER_RIFLE[0], p[1] + SOLDIER_RIFLE[1], p[2] + SOLDIER_RIFLE[2]];
const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];

// ---- The poses ---------------------------------------------------------------------------

/** Other soldiers' hands: seen from a few metres (coarser, and the fingers thin out). */
const BODY: HandDetail = { cell: 0.005, detail: null };

const POSES = {
  /**
   * The rifle: the right hand round the grip, the index finger on the trigger, the thumb round the
   * far side (body space). The knuckles run nearly upright along the grip's front, so the fingers
   * wrap it level and the index finger reaches forward to the trigger.
   */
  rifleRight: () => {
    const grip = profileX(RIFLE_GRIP, RIFLE_GRIP_W / 2);
    const p = handPose(1, [0.023, -0.16, 0.159], [0.091, 0.182, -0.979], [0.986, 0.03, 0.162]);
    p.cup = 0.6;
    seat(p, grip, 0.0006);
    for (const i of [1, 2, 3]) curlFinger(p, i, grip);
    triggerFinger(p, union(grip, RIFLE_LOWER_SDF), RIFLE_TRIGGER_SDF, [-0.004, -0.121, 0.021], -0.3);
    curlThumb(p, grip, { aim: [-0.026, -0.118, 0.082] });
    return p;
  },
  /** ...the left hand under the handguard, the fingers side by side up its right side, the thumb up its left. */
  rifleLeft: () => {
    const guard = handguardSdf();
    const p = handPose(-1, [-0.022, -0.104, -0.235], [0.55, 0.12, -0.83], [0.1, -0.98, 0.04]);
    seat(p, guard, 0.0006);
    const together = [-0.07, 0, 0.04, 0.08]; // not fanned out
    for (let i = 0; i < 4; i++) curlFinger(p, i, guard, { spread: together[i] });
    curlThumb(p, guard);
    return p;
  },
  /**
   * ...the same left hand open (letting go of the handguard and of the charging handle): the fingers
   * nearly straight and a little spread, the thumb out. Its wrist is where the gripping hand's is,
   * so a reload can swap one for the other.
   */
  rifleOpen: (): HandPose => ({
    ...pose('rifleLeft'),
    fingers: [
      { mcp: 0.2, pip: 0.25, dip: 0.1, spread: 0.08 },
      { mcp: 0.15, pip: 0.25, dip: 0.1 },
      { mcp: 0.2, pip: 0.3, dip: 0.15, spread: -0.06 },
      { mcp: 0.25, pip: 0.35, dip: 0.2, spread: -0.12 },
    ],
    thumb: { abduct: 0.5, flex: 0.1, mcp: 0.15, ip: 0.1 },
    cup: 0.15,
  }),
  /**
   * ...the left hand on the charging handle (its knob swung out, the handle home): right behind the
   * knob, the palm forward and the knuckles a little below and behind it, the index and middle
   * fingers hooked over it and down its front, the others curled in under it, the thumb tucked in
   * against them. Pulling back drags the handle with the hook. (The hand used to sit well below the
   * knob, so only the index finger reached it, stretched straight up.)
   */
  rifleCharge: () => {
    const held = chargerSdf();
    const { y, z, hingeX, knob: k } = RIFLE_CHARGER;
    // The wrist placed so the index and middle knuckles sit about 30 mm below the knob and 28 mm
    // behind it, clear of the receiver's side: the fingers then reach up over the knob and curl down
    const p = handPose(-1, [-0.063, y - 0.12, z + 0.026], [0.05, 1, 0], [-0.1, 0, 1]);
    const front = z - k.thick / 2 - 0.004; // the fingertips, down the knob's front
    const hook = { mcp: [0.2, 1.1] as [number, number], aimWeight: 1.5 }; // up and over: never bent back, never flat over the receiver
    curlFinger(p, 0, held, { ...hook, spread: -0.06, aim: [hingeX - 0.01, y - 0.004, front] });
    curlFinger(p, 1, held, { ...hook, spread: -0.06, aim: [hingeX - k.length + 0.006, y - 0.004, front] });
    p.fingers[2] = { mcp: 1.45, pip: 1.6, dip: 0.9, spread: -0.04 };
    p.fingers[3] = { mcp: 1.5, pip: 1.6, dip: 0.9, spread: -0.09 };
    p.cup = 0.5;
    // The thumb tucked in against the curled ring finger, below the knob, out of the way
    const ring = skeleton(p).fingers[2].joints[1];
    const tuck: V3 = [ring[0] + 0.004, ring[1] - 0.022, ring[2] + 0.006];
    curlThumb(p, (px, py, pz) => Math.hypot(px - tuck[0], py - tuck[1], pz - tuck[2]) - 0.006, { aim: tuck, aimWeight: 3 });
    return p;
  },
  /** The pistol: the right hand round the grip, the index finger on the trigger, the thumb forward along the frame's left side. */
  pistolRight: () => {
    const grip = pistolGrip();
    // A high grip: as far up the grip as it goes, the middle finger snug under the trigger guard,
    // the web of the hand wrapped round the back so the thumb lies forward along the left side
    const p = handPose(1, [0.0049, -0.1382, 0.0897], [0.3053, 0.488, -0.8184], [0.8458, 0.1128, 0.5219]);
    p.cup = 0.5;
    seat(p, grip, 0.0006);
    for (const i of [1, 2, 3]) curlFinger(p, i, grip);
    const gun = union(grip, PISTOL_FRAME_SDF);
    // Aimed a little further forward and to the right than for the longer fingers (it was
    // [-0.005, -0.062, -0.03]): the shorter finger, aimed there, pressed its middle bone into the guard's top
    triggerFinger(p, gun, PISTOL_TRIGGER_SDF, [0.003, -0.062, -0.026], -0.15);
    curlThumb(p, gun, { aim: [-0.03, -0.05, 0.035], aimWeight: 10, roll: 0.6 });
    return p;
  },
  /**
   * ...the left hand wrapped over the right hand's fingers, below the trigger guard and out of it
   * (the guard counts as solid), its thumb forward along the left side under the right one.
   */
  pistolLeft: () => {
    const rightHand = handScene(skeleton(pose('pistolRight')));
    const held = union(union(pistolGrip(), PISTOL_FRAME_FILLED), (x, y, z) => rightHand.d(x, y, z));
    const p = handPose(-1, [-0.0151, -0.1225, 0.0857], [-0.3851, 0.2447, -0.8908], [-0.867, 0.1307, 0.5667]);
    p.cup = 0.4;
    seat(p, held, 0.0006);
    for (let i = 0; i < 4; i++) curlFinger(p, i, held, { spread: [-0.05, 0, 0.03, 0.06][i] });
    curlThumb(p, held, { aim: [-0.028, -0.075, 0.02], aimWeight: 10 });
    return p;
  },
  /**
   * ...the same left hand open (letting go to reload, and letting go of the slide): the fingers
   * nearly straight and a little spread, the thumb out. Its wrist is where the gripping hand's is.
   */
  pistolOpen: (): HandPose => ({
    ...pose('pistolLeft'),
    fingers: [
      { mcp: 0.25, pip: 0.3, dip: 0.15, spread: 0.06 },
      { mcp: 0.2, pip: 0.3, dip: 0.15 },
      { mcp: 0.25, pip: 0.35, dip: 0.2, spread: -0.05 },
      { mcp: 0.3, pip: 0.45, dip: 0.25, spread: -0.1 },
    ],
    thumb: { abduct: 0.5, flex: 0.1, mcp: 0.15, ip: 0.1 },
    cup: 0.15,
  }),
  /**
   * The left hand holding a magazine by its foot (posed round the magazine where it sits in the
   * grip; Weapon moves it to the pouch and back): the base plate in the palm, the fingers up round
   * its front, the index finger straighter up the front (it guides the magazine into the grip) and
   * the thumb up its left side. The same hand pushes it home, so it is held where the palm can.
   */
  pistolMag: () => {
    const mag = pistolMagSdf();
    const up = magDir([0, 1, 0]), front = magDir([0, 0, -1]);
    const base = magPoint([0, -0.052, 0.002]);
    const fwd = norm3(add3(front, scale3(up, 0.45)));
    const p = handPose(-1, add3(add3(base, scale3(fwd, -0.05)), scale3(up, -0.03)), fwd, scale3(up, -1));
    p.cup = 0.4;
    seat(p, mag, 0.0006);
    curlFinger(p, 0, mag, { mcp: [0, 1.0], pip: [0, 0.5], dip: [0, 0.35], spread: -0.06, aim: magPoint([-0.004, -0.012, -0.021]) });
    for (const i of [1, 2, 3]) curlFinger(p, i, mag, { spread: [0, 0.03, 0.07][i - 1] });
    curlThumb(p, mag, { aim: magPoint([-0.016, -0.03, 0.006]) });
    return p;
  },
  /** ...pushing the magazine home: the same wrist, the fingers opened up past the grip and the palm's heel on the base plate. */
  pistolSeat: (): HandPose => ({
    ...pose('pistolMag'),
    fingers: [
      { mcp: 0.35, pip: 0.25, dip: 0.1, spread: 0.05 },
      { mcp: 0.4, pip: 0.35, dip: 0.15 },
      { mcp: 0.45, pip: 0.4, dip: 0.2, spread: -0.04 },
      { mcp: 0.5, pip: 0.5, dip: 0.25, spread: -0.08 },
    ],
    thumb: { abduct: 0.45, flex: 0.15, mcp: 0.2, ip: 0.15 },
    cup: 0.2,
  }),
  /**
   * The left hand racking the slide overhand (posed on the slide locked back): the whole hand over
   * its back end, the palm on top, the heel of the hand down its left side, all four fingers round
   * its right side on the serrations and the thumb back along its left.
   */
  pistolRack: () => {
    const rightHand = handScene(skeleton(pose('pistolRight')));
    const held = union(union(pistolSlideSdf(PISTOL_SLIDE.lock), profileX(PISTOL_FRAME, 0.014)), (x, y, z) => rightHand.d(x, y, z));
    const z = PISTOL_SLIDE.rear + PISTOL_SLIDE.lock - 0.034; // the palm's middle, over the serrations (the index finger at their back)
    // Up the left side and over the top, the knuckles at its top right edge
    const fwd = norm3([1, 0.45, -0.12]);
    const knuckles: V3 = [PISTOL_SLIDE.halfWidth + 0.004, PISTOL_SLIDE.y1 + 0.006, z];
    const p = handPose(-1, add3(knuckles, scale3(fwd, -0.095)), fwd, [-0.45, 1, 0]);
    p.cup = 0.3;
    seat(p, held, 0.0006);
    // Curled tight round it (the slide is shallow: straighter fingers would hang down past it)
    for (let i = 0; i < 4; i++) curlFinger(p, i, held, { pip: [0.9, 1.85], dip: [0.5, 1.25], spread: [-0.04, 0, 0.03, 0.06][i] });
    curlThumb(p, held, { abduct: [0, 0.7], aim: [-PISTOL_SLIDE.halfWidth - 0.008, -0.03, PISTOL_SLIDE.rear + PISTOL_SLIDE.lock - 0.004] });
    return p;
  },
  /**
   * The sniper rifle (gun space, sniperModel.ts): the right hand round the grip of the thumbhole
   * stock, the index finger forward on the trigger, the thumb through the thumbhole and round the
   * grip's left side. Placed as on the battle rifle's grip, moved to this one.
   */
  sniperRight: () => {
    const grip = sniperGripSdf();
    const p = handPose(1, [0.029, SNIPER_BORE - 0.119, 0.242], [0.091, 0.182, -0.979], [0.986, 0.03, 0.162]);
    p.cup = 0.6;
    seat(p, grip, 0.0006);
    for (const i of [1, 2, 3]) curlFinger(p, i, grip);
    triggerFinger(p, union(grip, SNIPER_LOWER_SDF), SNIPER_TRIGGER_SDF, [-0.004, SNIPER_BORE - 0.081, 0.088], -0.3);
    curlThumb(p, grip, { aim: [-0.026, SNIPER_BORE - 0.063, 0.165] });
    return p;
  },
  /** ...the left hand under the fore-end, the fingers up its right side, the thumb up its left. */
  sniperLeft: () => {
    const fore = sniperForeSdf();
    const p = handPose(-1, [-0.034, SNIPER_BORE - 0.07, -0.25], [0.55, 0.12, -0.83], [0.1, -0.98, 0.04]);
    seat(p, fore, 0.0006);
    for (let i = 0; i < 4; i++) curlFinger(p, i, fore, { spread: [-0.07, 0, 0.04, 0.08][i] });
    curlThumb(p, fore);
    return p;
  },
  /** ...the same left hand open (letting go of the fore-end to reload), its wrist where the gripping hand's is. */
  sniperOpen: (): HandPose => ({
    ...pose('sniperLeft'),
    fingers: [
      { mcp: 0.2, pip: 0.25, dip: 0.1, spread: 0.08 },
      { mcp: 0.15, pip: 0.25, dip: 0.1 },
      { mcp: 0.2, pip: 0.3, dip: 0.15, spread: -0.06 },
      { mcp: 0.25, pip: 0.35, dip: 0.2, spread: -0.12 },
    ],
    thumb: { abduct: 0.5, flex: 0.1, mcp: 0.15, ip: 0.1 },
    cup: 0.15,
  }),
  /**
   * ...the left hand holding a magazine (posed round it seated in the gun; Weapon.ts carries it to
   * the pouch and back): the floor plate in the palm, the fingers up its right side, the thumb up its left.
   */
  sniperMag: () => {
    const mag = sniperMagSdf();
    const { z, depth } = SNIPER_MAG;
    const foot: V3 = [0, SNIPER_BORE - 0.016 - depth - 0.006, z];
    const fwd = norm3([0.3, 0.75, -0.25]);
    const p = handPose(-1, add3(foot, add3(scale3(fwd, -0.06), [-0.01, -0.02, 0.01])), fwd, norm3([-0.2, -0.45, -0.85]));
    p.cup = 0.45;
    seat(p, mag, 0.0006);
    for (let i = 0; i < 4; i++) curlFinger(p, i, mag, { spread: [-0.05, 0, 0.03, 0.07][i] });
    curlThumb(p, mag);
    return p;
  },
  /**
   * ...the right hand on the bolt knob, the bolt closed (it turns and slides with the bolt): from
   * behind and to the right, the palm over the knob, the fingers round its front and the thumb under it.
   */
  sniperBolt: () => {
    const held = sniperKnobSdf();
    const { knob } = SNIPER_BOLT.handle;
    const k: V3 = [knob[0], knob[1] + SNIPER_BORE, knob[2]];
    const fwd = norm3([-0.22, 0.12, -0.97]);
    let back = norm3([0.62, 0.78, 0.05]);
    back = norm3(add3(back, scale3(fwd, -(back[0] * fwd[0] + back[1] * fwd[1] + back[2] * fwd[2]))));
    const p = handPose(1, add3(add3(k, scale3(fwd, -0.088)), scale3(back, 0.03)), fwd, back);
    p.cup = 0.55;
    seat(p, held, 0.0006);
    for (let i = 0; i < 4; i++) curlFinger(p, i, held, { spread: [-0.04, 0, 0.03, 0.06][i] });
    curlThumb(p, held, { aim: [k[0] + 0.006, k[1] - 0.014, k[2] + 0.01] });
    return p;
  },
  /**
   * The MP5 (its body space, mp5Model.ts): the right hand round the walnut grip, the index finger on
   * the trigger, the thumb round the far side. Placed as on the battle rifle's grip, moved to this
   * one (its top 141 mm further forward and 55 mm higher: the MP5's grip hangs from a shallower
   * housing), then 1 cm higher and 8 mm forward still, so the index finger reaches its trigger.
   */
  mp5Right: () => {
    const grip = profileX(MP5_GRIP, MP5_GRIP_W / 2);
    const p = handPose(1, [0.023, -0.095, 0.01], [0.091, 0.182, -0.979], [0.986, 0.03, 0.162]);
    p.cup = 0.6;
    seat(p, grip, 0.0006);
    for (const i of [1, 2, 3]) curlFinger(p, i, grip);
    triggerFinger(p, union(grip, MP5_LOWER_SDF), MP5_TRIGGER_SDF, [-0.01, -0.057, -0.116], -0.3);
    curlThumb(p, grip, { aim: [-0.026, -0.053, -0.067] });
    return p;
  },
  /** ...the left hand under the slim handguard, the fingers side by side up its right side, the thumb up its left. */
  mp5Left: () => {
    const guard = mp5HandguardSdf();
    const p = handPose(-1, [-0.018, MP5_HANDGUARD.y0 - 0.013, -0.24], [0.55, 0.12, -0.83], [0.1, -0.98, 0.04]);
    seat(p, guard, 0.0006);
    for (let i = 0; i < 4; i++) curlFinger(p, i, guard, { spread: [-0.07, 0, 0.04, 0.08][i] });
    curlThumb(p, guard);
    return p;
  },
  /** ...the same left hand open (letting go of the handguard and of the cocking handle), its wrist where the gripping hand's is. */
  mp5Open: (): HandPose => ({
    ...pose('mp5Left'),
    fingers: [
      { mcp: 0.2, pip: 0.25, dip: 0.1, spread: 0.08 },
      { mcp: 0.15, pip: 0.25, dip: 0.1 },
      { mcp: 0.2, pip: 0.3, dip: 0.15, spread: -0.06 },
      { mcp: 0.25, pip: 0.35, dip: 0.2, spread: -0.12 },
    ],
    thumb: { abduct: 0.5, flex: 0.1, mcp: 0.15, ip: 0.1 },
    cup: 0.15,
  }),
  /**
   * ...the left hand holding a magazine by its foot (posed round it seated in the gun; Weapon.ts
   * carries it to the pouch and back): the floor plate in the palm, the fingers up its right side,
   * the thumb up its left. The sniper rifle's hold, tipped back with the MP5's raked magazine.
   */
  mp5Mag: () => {
    const mag = mp5MagSdf();
    const fwd = norm3([0.3, 0.775, 0.15]);
    const p = handPose(-1, add3(MP5_MAG.foot, add3(scale3(fwd, -0.06), [-0.01, -0.022, -0.001])), fwd, norm3([-0.2, 0.025, -0.96]));
    p.cup = 0.45;
    seat(p, mag, 0.0006);
    for (let i = 0; i < 4; i++) curlFinger(p, i, mag, { spread: [-0.05, 0, 0.03, 0.07][i] });
    curlThumb(p, mag);
    return p;
  },
  /**
   * ...the left hand on the cocking handle, to pull it back (and slap it down): behind and below the
   * knob, the palm forward, the index and middle fingers hooked over the knob and down its front,
   * the others curled in under it, the thumb tucked against them. As the rifle's charging hand.
   */
  mp5Charge: () => {
    const held = mp5ChargerSdf();
    const k = MP5_CHARGER.knob;
    const p = handPose(-1, [k[0] - 0.04, k[1] - 0.12, k[2] + 0.026], [0.05, 1, 0], [-0.1, 0, 1]);
    const front = k[2] - MP5_CHARGER.r - 0.004; // the fingertips, down the knob's front
    const hook = { mcp: [0.2, 1.1] as [number, number], aimWeight: 1.5 };
    curlFinger(p, 0, held, { ...hook, spread: -0.06, aim: [k[0] + 0.004, k[1] - 0.004, front] });
    curlFinger(p, 1, held, { ...hook, spread: -0.06, aim: [k[0] - 0.008, k[1] + 0.006, front] });
    p.fingers[2] = { mcp: 1.45, pip: 1.6, dip: 0.9, spread: -0.04 };
    p.fingers[3] = { mcp: 1.5, pip: 1.6, dip: 0.9, spread: -0.09 };
    p.cup = 0.5;
    const ring = skeleton(p).fingers[2].joints[1];
    const tuck: V3 = [ring[0] + 0.004, ring[1] - 0.022, ring[2] + 0.006];
    curlThumb(p, (px, py, pz) => Math.hypot(px - tuck[0], py - tuck[1], pz - tuck[2]) - 0.006, { aim: tuck, aimWeight: 3 });
    return p;
  },
  /**
   * The 870 (its body space, shotgunModel.ts): the right hand round the stock's pistol grip, the
   * index finger on the trigger, the thumb over the top of the wrist. The hand sits low on the grip,
   * its back below the stock's top (aiming, the eye is just above the comb, and a hand any higher
   * fills the view), its fingers pointing a little down, placed so the index finger's pad reaches
   * the trigger (tests/hands.test.ts).
   */
  shotgunRight: () => {
    const grip = profileX(SG_GRIP, SG_GRIP_W / 2);
    const p = handPose(1, [0.025, -0.048, 0.102], [0.0932, -0.1553, -0.9835], [0.993, 0.0713, 0.0588]);
    p.cup = 0.6;
    seat(p, grip, 0.0006);
    for (const i of [1, 2, 3]) curlFinger(p, i, grip);
    triggerFinger(p, union(grip, SG_LOWER_SDF), SG_TRIGGER_SDF, [-0.004, -0.057, -0.0325], -0.3);
    curlThumb(p, grip, { aim: [-0.026, -0.0213, 0.0171] });
    return p;
  },
  /** ...the left hand under the fore-end, the fingers up its right side, the thumb up its left: it works the pump. */
  shotgunLeft: () => {
    const fore = shotgunForeSdf();
    const p = handPose(-1, SG_LEFT_AT, [0.7, 0.14, -0.7], [0.1, -0.98, 0.04]);
    seat(p, fore, 0.0006);
    for (let i = 0; i < 4; i++) curlFinger(p, i, fore, { spread: [-0.03, 0, 0.02, 0.045][i] });
    curlThumb(p, fore);
    return p;
  },
  /** ...the same left hand open (letting go of the fore-end to load a shell), its wrist where the gripping hand's is. */
  shotgunOpen: (): HandPose => ({
    ...pose('shotgunLeft'),
    fingers: [
      { mcp: 0.2, pip: 0.25, dip: 0.1, spread: 0.08 },
      { mcp: 0.15, pip: 0.25, dip: 0.1 },
      { mcp: 0.2, pip: 0.3, dip: 0.15, spread: -0.06 },
      { mcp: 0.25, pip: 0.35, dip: 0.2, spread: -0.12 },
    ],
    thumb: { abduct: 0.5, flex: 0.1, mcp: 0.15, ip: 0.1 },
    cup: 0.15,
  }),
  /**
   * ...the left hand holding a shell under the loading port, palm up (posed round it where the hand
   * holds it to push it in: SG_SHELL_HELD), the fingers curled under it and up its left side, the
   * thumb along its right side to the brass head, which it pushes up into the port and forward.
   */
  shotgunShell: () => {
    const held = shellHeldSdf();
    const [cx, cy, cz] = SG_SHELL_HELD;
    const p = handPose(-1, [cx - 0.012, cy - 0.034, cz + 0.075], [-0.05, 0.36, -0.93], [0.08, -0.93, -0.36]);
    p.cup = 0.5;
    seat(p, held, 0.0006);
    for (let i = 0; i < 4; i++) curlFinger(p, i, held, { spread: [-0.04, 0, 0.03, 0.06][i] });
    curlThumb(p, held, { aim: [cx + SG_SHELL.r + 0.004, cy - 0.002, cz + SG_SHELL.len / 2 - 0.006] });
    return p;
  },
  /** The grenade (its centre at the origin): the palm over the lever, the fingers round the far side, the thumb across the front. */
  grenadeRight: () => {
    const p = grenadeHold();
    for (let i = 0; i < 4; i++) curlFinger(p, i, BALL);
    curlThumb(p, BALL, { aim: around(-14, R + 0.009, 0.012) });
    return p;
  },
  /** ...letting go of it: the fingers straighten and spread, the thumb lifts away. */
  grenadeOpen: () => {
    const p = grenadeHold();
    p.fingers = [
      { mcp: 0.3, pip: 0.35, dip: 0.15, spread: 0.06 },
      { mcp: 0.25, pip: 0.35, dip: 0.15 },
      { mcp: 0.3, pip: 0.4, dip: 0.2, spread: -0.05 },
      { mcp: 0.35, pip: 0.45, dip: 0.25, spread: -0.1 },
    ];
    p.thumb = { abduct: 0.55, flex: 0.05, mcp: 0.15, ip: 0.15 };
    return p;
  },
  /**
   * The left hand pulling the pin: palm down, the index finger hooked (the inside of the hook at
   * LEFT_HOOK_AT), the other fingers curled, the thumb along the index. Its fingers point along +x,
   * the index on top, the palm towards +z.
   */
  grenadeLeft: () => {
    const p = handPose(-1, [-0.12, -0.02, 0.0], [1, 0, 0], [0, 0, -1]);
    p.fingers = [
      { mcp: 0.75, pip: 1.45, dip: 0.55 }, // the hook
      { mcp: 1.25, pip: 1.6, dip: 0.9 },
      { mcp: 1.3, pip: 1.6, dip: 0.9, spread: -0.03 },
      { mcp: 1.3, pip: 1.55, dip: 0.85, spread: -0.08 },
    ];
    p.thumb = { abduct: 0.25, flex: 0.45, mcp: 0.3, ip: 0.25 };
    p.cup = 0.5;
    const hook = hookPoint(p);
    p.wrist = [p.wrist[0] + LEFT_HOOK_AT[0] - hook[0], p.wrist[1] + LEFT_HOOK_AT[1] - hook[1], p.wrist[2] + LEFT_HOOK_AT[2] - hook[2]];
    return p;
  },
  /**
   * ...the same left hand open, reaching out towards the target for a long throw: the fingers
   * nearly straight and together, the thumb out a little. Its wrist is where the hooked hand's is,
   * so the view can swap one for the other.
   */
  grenadeReach: (): HandPose => ({
    ...pose('grenadeLeft'),
    fingers: [
      { mcp: 0.15, pip: 0.2, dip: 0.1, spread: 0.04 },
      { mcp: 0.15, pip: 0.22, dip: 0.1 },
      { mcp: 0.2, pip: 0.28, dip: 0.14, spread: -0.03 },
      { mcp: 0.28, pip: 0.36, dip: 0.2, spread: -0.07 },
    ],
    thumb: { abduct: 0.4, flex: 0.15, mcp: 0.15, ip: 0.1 },
    cup: 0.15,
  }),
  /**
   * A soldier's right hand round his rifle's grip (Soldier.ts, shoulder space), the index finger on
   * the trigger and the thumb round the far side, as the player's own.
   */
  soldierRight: () => {
    const grip = onSoldier(profileX(RIFLE_GRIP, RIFLE_GRIP_W / 2));
    const p = handPose(1, toSoldier([0.023, -0.16, 0.159]), [0.091, 0.182, -0.979], [0.986, 0.03, 0.162]); // where the player's starts
    p.cup = 0.6;
    seat(p, grip, 0.0008);
    for (const i of [1, 2, 3]) curlFinger(p, i, grip);
    triggerFinger(p, union(grip, onSoldier(RIFLE_LOWER_SDF)), onSoldier(RIFLE_TRIGGER_SDF), toSoldier([-0.004, -0.121, 0.021]), -0.3);
    curlThumb(p, grip, { aim: toSoldier([-0.026, -0.118, 0.082]) });
    return p;
  },
  /**
   * ...and his left hand under the back of the handguard, close to the receiver (his arm reaches no
   * further with the rifle up at his eye), the fingers up its right side, the thumb up its left.
   */
  soldierLeft: () => {
    const guard = onSoldier(handguardSdf());
    const p = handPose(-1, toSoldier([-0.038, -0.099, -0.137]), [0.85, 0.1, -0.52], [0.1, -0.98, 0.04]);
    seat(p, guard, 0.0008);
    for (let i = 0; i < 4; i++) curlFinger(p, i, guard, { spread: [-0.07, 0, 0.04, 0.08][i] });
    curlThumb(p, guard);
    return p;
  },
} satisfies Record<string, () => HandPose>;
export type HandId = keyof typeof POSES;
const DETAIL: Partial<Record<HandId, HandDetail>> = { soldierRight: BODY, soldierLeft: BODY };

/** The rifle's charging handle with its knob swung out, and the receiver behind it (body space), for the hand that pulls it. */
function chargerSdf(): Sdf {
  const { y, z, hingeX, knob: k } = RIFLE_CHARGER;
  const lever = new RoundBox([hingeX - k.length / 2, y, z], [X, Y, Z], [k.length / 2, k.height / 2, k.thick / 2], 0.002);
  const stub = new RoundBox([-0.022, y, z], [X, Y, Z], [0.004, 0.0035, 0.006], 0.0015);
  const receiver = new RoundBox([0, -0.054, 0], [X, Y, Z], [0.018, 0.024, 0.14], 0.002);
  return (px, py, pz) => Math.min(lever.d(px, py, pz), stub.d(px, py, pz), receiver.d(px, py, pz));
}

/** The sniper rifle's grip for the right hand: its panels, and the stock round them with the thumbhole cut through it. */
function sniperGripSdf(): Sdf {
  return union(profileX(SNIPER_GRIP, SNIPER_GRIP_W / 2), cut(profileX(SNIPER_STOCK, SNIPER_STOCK_W / 2), profileX(SNIPER_THUMBHOLE, 1)));
}

/** Its fore-end, and the barrel over it, for the left hand. */
function sniperForeSdf(): Sdf {
  const fore = profileX(SNIPER_FORE_SHAPE, SNIPER_FORE.halfW);
  const barrel: Sdf = (x, y, z) => Math.max(Math.hypot(x, y - SNIPER_BORE) - 0.0145, SNIPER_FORE.z0 - z, z - SNIPER_FORE.z1);
  return union(fore, barrel);
}

/** Its magazine where it sits in the gun, for the left hand that changes it. */
function sniperMagSdf(): Sdf {
  const { z, len, depth, halfW } = SNIPER_MAG;
  const box = new RoundBox([0, SNIPER_BORE - 0.016 - depth / 2, z], [X, Y, Z], [halfW + 0.002, depth / 2 + 0.004, len / 2 + 0.003], 0.003);
  return (x, y, zz) => box.d(x, y, zz);
}

/** Its bolt knob and handle, closed, and the receiver beside them, for the right hand that works the bolt. */
function sniperKnobSdf(): Sdf {
  const { handle: H } = SNIPER_BOLT;
  const B = SNIPER_BORE;
  const k: V3 = [H.knob[0], H.knob[1] + B, H.knob[2]];
  const root: V3 = [0.012, B, H.z];
  const knob: Sdf = (x, y, z) => Math.hypot(x - k[0], y - k[1], z - k[2]) - H.r;
  const arm: Sdf = (x, y, z) => {
    // a capsule from the handle's root to the knob
    const ax = k[0] - root[0], ay = k[1] - root[1], az = k[2] - root[2];
    const t = Math.min(1, Math.max(0, ((x - root[0]) * ax + (y - root[1]) * ay + (z - root[2]) * az) / (ax * ax + ay * ay + az * az)));
    return Math.hypot(x - root[0] - ax * t, y - root[1] - ay * t, z - root[2] - az * t) - 0.005;
  };
  const receiver: Sdf = (x, y, z) => Math.max(Math.hypot(x, y - B) - 0.0185, -0.118 - z, z - 0.135);
  return union(knob, arm, receiver);
}

/** A capsule from `a` to `b`, `r` thick. */
function capsule(a: V3, b: V3, r: number): Sdf {
  const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2];
  const l2 = ax * ax + ay * ay + az * az;
  return (x, y, z) => {
    const t = Math.min(1, Math.max(0, ((x - a[0]) * ax + (y - a[1]) * ay + (z - a[2]) * az) / l2));
    return Math.hypot(x - a[0] - ax * t, y - a[1] - ay * t, z - a[2] - az * t) - r;
  };
}

/** Its slim handguard and the cocking lever tube over it, for the left hand (mp5Left). */
export function mp5HandguardSdf(): Sdf {
  const { z0, z1, halfW, y0, y1, r, tubeY, tubeR } = MP5_HANDGUARD;
  const guard = new RoundBox([0, (y0 + y1) / 2, (z0 + z1) / 2], [X, Y, Z], [halfW, (y1 - y0) / 2, (z1 - z0) / 2], r);
  const tube: Sdf = (x, y, z) => Math.max(Math.hypot(x, y - tubeY) - tubeR, -0.395 - z, z + 0.24);
  return union((x, y, z) => guard.d(x, y, z), tube);
}

/** Its magazine where it sits in the gun (the lower part, raked forward), for the left hand that changes it. */
function mp5MagSdf(): Sdf {
  const { foot, up, halfW, depth } = MP5_MAG;
  const back: V3 = [0, -up[2], up[1]];
  const box = new RoundBox(add3(foot, scale3(up, 0.035)), [X, up, back], [halfW + 0.002, 0.04, depth / 2 + 0.002], 0.003);
  return (x, y, z) => box.d(x, y, z);
}

/** Its cocking handle's knob and stem, the tube it runs in and the handguard under it, for the hand that cocks it. */
function mp5ChargerSdf(): Sdf {
  const { knob: k, out, length, r } = MP5_CHARGER;
  const tip = add3(k, scale3(out, length / 2)), base = add3(k, scale3(out, -length / 2));
  const knob = capsule(base, tip, r);
  const stem = capsule([0, MP5_HANDGUARD.tubeY, k[2]], base, 0.0026);
  return union(knob, stem, mp5HandguardSdf());
}

/** The 870's fore-end (a rounded box along the bore under it), and the barrel and magazine tube through it, for the left hand. */
function shotgunForeSdf(): Sdf {
  const { z0, z1, halfW, y0, y1, r } = SG_FORE;
  const fore = new RoundBox([0, (y0 + y1) / 2, (z0 + z1) / 2], [X, Y, Z], [halfW, (y1 - y0) / 2, (z1 - z0) / 2], r);
  const barrel: Sdf = (x, y, z) => Math.max(Math.hypot(x, y) - 0.011, z0 - 0.02 - z, z - z1 - 0.02);
  return union((x, y, z) => fore.d(x, y, z), barrel);
}

/**
 * Where the left hand holds a shell to push it into the loading port (body space: its middle, the
 * shell lying along the bore under the port, its crimped end forward and tipped up into it).
 */
/** The left wrist where it holds the 870's fore-end (the gun's space; the pump moves it back from there). */
export const SG_LEFT_AT: V3 = [-0.03, SG_FORE.y0 - 0.008, -0.3];
export const SG_SHELL_HELD: V3 = [0, SG_RECEIVER.y0 - SG_SHELL.r - 0.003, -0.085];

/** A shell held under the loading port, and the receiver over it, for the hand that loads it. */
function shellHeldSdf(): Sdf {
  const [cx, cy, cz] = SG_SHELL_HELD;
  const h = SG_SHELL.len / 2;
  const shell = capsule([cx, cy, cz - h + SG_SHELL.r], [cx, cy, cz + h - SG_SHELL.r], SG_SHELL.r);
  const { halfW, y0, y1, front } = SG_RECEIVER;
  const receiver = new RoundBox([0, (y0 + y1) / 2, front / 2], [X, Y, Z], [halfW, (y1 - y0) / 2, -front / 2], 0.002);
  return union(shell, (x, y, z) => receiver.d(x, y, z));
}

/** The pistol's grip: its panels, and the frame behind the trigger guard (the guard is solid in the outline, so it is left out). */
function pistolGrip(): Sdf {
  const frame = profileX(PISTOL_FRAME, 0.014);
  return union(profileX(PISTOL_PANELS, PISTOL_PANELS_W / 2), (x, y, z) => (z < 0.0035 ? 1 : frame(x, y, z)));
}

/** A solid with a hole cut through it. */
const cut = (solid: Sdf, hole: Sdf): Sdf => (x, y, z) => Math.max(solid(x, y, z), -hole(x, y, z));

// What a trigger finger reaches round and rests on (gunShapes.ts): each trigger, and the frame
// round it with the trigger guard's opening cut through
const RIFLE_TRIGGER_SDF = profileX(RIFLE_TRIGGER, RIFLE_TRIGGER_W / 2);
const RIFLE_LOWER_SDF = union(profileX(RIFLE_LOWER, RIFLE_LOWER_W / 2), cut(profileX(RIFLE_GUARD, RIFLE_GUARD_W / 2), profileX(RIFLE_GUARD_HOLE, 1)));
const PISTOL_TRIGGER_SDF = profileX(PISTOL_TRIGGER, PISTOL_TRIGGER_W / 2);
const SNIPER_TRIGGER_SDF = profileX(SNIPER_TRIGGER, SNIPER_TRIGGER_W / 2);
const SNIPER_LOWER_SDF = cut(profileX(SNIPER_GUARD, SNIPER_GUARD_W / 2), profileX(SNIPER_GUARD_HOLE, 1));
const MP5_TRIGGER_SDF = profileX(MP5_TRIGGER, MP5_TRIGGER_W / 2);
const MP5_LOWER_SDF = union(profileX(MP5_LOWER, MP5_LOWER_W / 2), cut(profileX(MP5_GUARD, MP5_GUARD_W / 2), profileX(MP5_GUARD_HOLE, 1)));
const SG_TRIGGER_SDF = profileX(SG_TRIGGER, SG_TRIGGER_W / 2);
const SG_LOWER_SDF = union(profileX(SG_LOWER, SG_LOWER_W / 2), cut(profileX(SG_GUARD, SG_GUARD_W / 2), profileX(SG_GUARD_HOLE, 1)));
const PISTOL_FRAME_SDF = cut(profileX(PISTOL_FRAME, PISTOL_FRAME_W / 2), profileX(PISTOL_GUARD, 1));
/** ...and with the trigger guard filled in, for the other hand's fingers to wrap round and stay out of. */
const PISTOL_FRAME_FILLED = profileX(PISTOL_FRAME, PISTOL_FRAME_W / 2);

/**
 * Lays the index finger along the side of the gun and into the trigger guard, its fingertip's pad
 * on the trigger's face: `aim` is where the fingertip's centre goes (just in front of the face, a
 * little past the trigger's middle). It rests on `gun` (the grip and the frame) and the trigger and
 * goes through none of them. `spread` turns it away from the middle finger, down towards the trigger.
 */
function triggerFinger(p: HandPose, gun: Sdf, trigger: Sdf, aim: V3, spread: number) {
  curlFinger(p, 0, union(trigger, gun), { aim, aimWeight: 10, spread });
}

const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm3 = (a: V3): V3 => scale3(a, 1 / Math.hypot(a[0], a[1], a[2]));

/** A direction in the pistol magazine's space, in the gun's (the magazine sitting in the grip). */
function magDir(d: V3): V3 {
  const c = Math.cos(PISTOL_MAG.rake), s = Math.sin(PISTOL_MAG.rake);
  return [d[0], d[1] * c - d[2] * s, d[1] * s + d[2] * c];
}
/** ...and a point. */
const magPoint = (p: V3): V3 => add3(PISTOL_MAG.at, magDir(p));

/** The pistol's magazine for the left hand to hold: its steel body where it sits in the grip. */
function pistolMagSdf(): Sdf {
  const body = profileX(PISTOL_MAG.body, PISTOL_MAG.halfWidth);
  const [ax, ay, az] = PISTOL_MAG.at;
  const c = Math.cos(PISTOL_MAG.rake), s = Math.sin(PISTOL_MAG.rake);
  return (x, y, z) => {
    const py = y - ay, pz = z - az; // turned back into the magazine's space
    return body(x - ax, py * c + pz * s, -py * s + pz * c);
  };
}

/** The pistol's slide, `back` metres back from home, for the hand to rack. */
function pistolSlideSdf(back: number): Sdf {
  const { halfWidth, y0, y1, nose, rear } = PISTOL_SLIDE;
  const box = new RoundBox([0, (y0 + y1) / 2, (nose + rear) / 2 + back], [X, Y, Z], [halfWidth, (y1 - y0) / 2, (rear - nose) / 2], 0.002);
  return (x, y, z) => box.d(x, y, z);
}

/** The right hand placed round the grenade, before its fingers close. */
function grenadeHold(): HandPose {
  const p = handPose(1, [0.036, -0.012, 0.078], [0.34, 0.12, -0.94], [0.94, 0, 0.34]);
  p.cup = 0.5;
  seat(p, BALL, 0.0006);
  return p;
}

// ---- Building and keeping them -----------------------------------------------------------

export interface PosedHand {
  pose: HandPose;
  geo: HandGeometry;
}
const poses = new Map<HandId, HandPose>();
const hands = new Map<HandId, PosedHand>();

/** A hand's pose (solved once). */
function pose(id: HandId): HandPose {
  let p = poses.get(id);
  if (!p) poses.set(id, (p = POSES[id]()));
  return p;
}

/** A posed hand and its geometry (shared: clone the geometry to merge it into a mesh). */
export function posedHand(id: HandId): PosedHand {
  let h = hands.get(id);
  if (!h) {
    const p = pose(id);
    hands.set(id, (h = { pose: p, geo: buildHand(p, DETAIL[id]) }));
  }
  return h;
}

// What the worker sends back, one message for each hand and then the boot: each part's arrays
interface Arrays {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
}
export type Built =
  | { hand: { id: HandId; pose: HandPose; glove: Arrays; guard: Arrays | null; trim: Arrays | null } }
  | { boot: { upper: Arrays; sole: Arrays; laces: Arrays } };
const toArrays = (g: THREE.BufferGeometry): Arrays => ({
  position: g.attributes.position.array as Float32Array,
  normal: g.attributes.normal.array as Float32Array,
  index: Uint32Array.from(g.index!.array),
});
const fromArrays = (a: Arrays): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  return g;
};

/**
 * Builds every hand and then the boot (in the worker), sending each as soon as it's built, with the
 * buffers to hand over with it. The boot is always the last message.
 */
export function buildEach(send: (part: Built, transfer: ArrayBuffer[]) => void) {
  for (const id of Object.keys(POSES) as HandId[]) {
    const transfer: ArrayBuffer[] = [];
    const out = arraysOut(transfer);
    const h = posedHand(id);
    send({ hand: { id, pose: h.pose, glove: out(h.geo.glove)!, guard: out(h.geo.guard), trim: out(h.geo.trim) } }, transfer);
  }
  const transfer: ArrayBuffer[] = [];
  const out = arraysOut(transfer);
  const b = bootGeometry();
  send({ boot: { upper: out(b.upper)!, sole: out(b.sole)!, laces: out(b.laces)! } }, transfer);
}

/** A part's arrays, their buffers added to `transfer`. */
const arraysOut = (transfer: ArrayBuffer[]) => (g: THREE.BufferGeometry | null) => {
  if (!g) return null;
  const a = toArrays(g);
  transfer.push(a.position.buffer as ArrayBuffer, a.normal.buffer as ArrayBuffer, a.index.buffer as ArrayBuffer);
  return a;
};

/** Keeps a hand or the boot the worker built (one already built here stays as it is). Returns true for the boot, the last. */
function accept(built: Built): boolean {
  if ('hand' in built) {
    const h = built.hand;
    if (hands.has(h.id)) return false;
    poses.set(h.id, h.pose);
    const glove = fromArrays(h.glove);
    hands.set(h.id, { pose: h.pose, geo: { glove, guard: h.guard && fromArrays(h.guard), trim: h.trim && fromArrays(h.trim), skeleton: skeleton(h.pose) } });
    return false;
  }
  const boot: BootGeometry = { upper: fromArrays(built.boot.upper), sole: fromArrays(built.boot.sole), laces: fromArrays(built.boot.laces) };
  primeBootGeometry(boot);
  return true;
}

let finished = false;
let ready: Promise<void> | undefined;
const ids = Object.keys(POSES) as HandId[];
export const handPartCount = ids.length + 1; // including the boot
let onProgress: ((built: number) => void) | undefined;

/** Menu and deploy share one job. A failed worker leaves the completed parts in the cache. */
export function prewarmHands(progress?: (built: number) => void): Promise<void> {
  if (progress && !finished) {
    onProgress = progress;
    progress(hands.size);
  }
  ready ??= prepare().finally(() => {
    onProgress = undefined;
    if (!finished) ready = undefined; // a failed fallback can be retried from the menu
  });
  return ready;
}

async function prepare() {
  const complete = await new Promise<boolean>((resolve) => {
    let worker: Worker | undefined;
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
        worker.terminate();
      }
      resolve(ok);
    };
    // Bound a stalled worker, allowing slow devices to keep making progress.
    const timeout = () => setTimeout(() => finish(false), 15_000);
    let timer = timeout();
    try {
      worker = new Worker(new URL('./handWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<Built>) => {
        clearTimeout(timer);
        timer = timeout();
        try {
          if (accept(e.data)) finish(true);
          else onProgress?.(hands.size);
        } catch {
          finish(false);
        }
      };
      worker.onerror = worker.onmessageerror = () => finish(false);
      worker.postMessage('build');
    } catch {
      finish(false);
    }
  });
  if (!complete) {
    for (const id of ids) {
      if (hands.has(id)) continue;
      await new Promise((resolve) => setTimeout(resolve, 0));
      posedHand(id);
      onProgress?.(hands.size);
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    bootGeometry();
  }
  finished = true;
  onProgress?.(handPartCount);
}
