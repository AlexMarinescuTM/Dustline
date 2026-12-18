// The grenade in your hands (first person). The right hand holds an M67 with its safety lever
// under the palm, low on the right with the fuze tipped in towards the middle of the screen, and the
// left hand rests low on the left. To throw, the left hand reaches over, hooks the pull ring and
// draws the pin out, then the right hand winds up and throws: overhand for a long throw, underhand
// for a short lob. For the long throw the right hand drops away, swings out to the side and comes up
// cocked high on the right while the open left hand reaches out towards the target; then the left
// arm drops, the right arm comes over the top and lets go high and forward, the fingers opening,
// and follows through down and away. Weapon.update poses it every frame.
import * as THREE from 'three';
import { GRENADE, type ThrowStyle } from '../../shared/constants';
import type { M67 } from './grenadeModel';
import { wornM67 } from './grenades';
import { rotationAt } from './rotationCurve';
import { PartBuilder, type V3 } from './parts';
import { bake, gloveHand, handGroup, ViewArm, type Materials } from './viewParts';
import { palmOf } from './armShape';
import { LEFT_HOOK_AT, posedHand } from './handPoses';

export type GrenadeStage = 'idle' | 'pin' | 'ready' | 'throw';

/**
 * How long the hands take to settle into the throw's stance once the pin is out (seconds): the
 * ready stage's progress runs 0-1 over this, then the hands hold there until the throw.
 */
export const READY_TIME = 0.35;

/** What the grenade hands are doing: the stage, how far through it (0-1) and the throw chosen. */
export interface GrenadeFrame {
  stage: GrenadeStage;
  t: number;
  style: ThrowStyle;
}

/** Where the grenade is held at rest (view space). Weapon pivots the view here (sway, sprint, draw). */
export const GRENADE_HIP = new THREE.Vector3(0.1, -0.11, -0.3);

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const ORDER = 'YXZ'; // poses turn the hand by roll, then pitch, then yaw (like a head turning)
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const span = (t: number, a: number, b: number) => smooth((t - a) / (b - a));

const offset = (p: V3, d: V3, k = 1): V3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];

/**
 * A hand pose in view space: position, rotation (Euler, ORDER) and where its elbow is. The forearm
 * runs from the wrist to the elbow, which stays off screen, low and to the side, as a real arm's does.
 */
interface Pose {
  p: V3;
  r: V3;
  e: V3;
}
interface Key extends Pose {
  t: number;
}

/** Hand keys ease between stance poses; throw tracks use cubic interpolation through their keys. */
class Track {
  private keys: Key[];
  private pos: THREE.Vector3[];
  private quat: THREE.Quaternion[];
  private elbow: THREE.Vector3[];
  constructor(keys: Key[], continuous = false) {
    this.keys = keys;
    this.pos = keys.map((k) => new THREE.Vector3(...k.p));
    this.quat = keys.map((k) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...k.r, ORDER)));
    this.elbow = keys.map((k) => new THREE.Vector3(...k.e));
    this.continuous = continuous;
  }
  private continuous: boolean;
  at(t: number, pos: THREE.Vector3, quat: THREE.Quaternion, elbow: THREE.Vector3) {
    let i = 0;
    while (i < this.keys.length - 2 && t >= this.keys[i + 1].t) i++;
    const dt = this.keys[i + 1].t - this.keys[i].t;
    const raw = Math.min(1, Math.max(0, (t - this.keys[i].t) / dt));
    const u = this.continuous ? raw : smooth(raw);
    const point = (points: THREE.Vector3[], axis: 'x' | 'y' | 'z') => {
      const a = points[i][axis], b = points[i + 1][axis];
      if (!this.continuous) return a + (b - a) * u;
      const m0 = i === 0 ? 0 : (points[i + 1][axis] - points[i - 1][axis]) / (this.keys[i + 1].t - this.keys[i - 1].t) * dt;
      const m1 = i + 1 === points.length - 1 ? 0 : (points[i + 2][axis] - points[i][axis]) / (this.keys[i + 2].t - this.keys[i].t) * dt;
      const u2 = raw * raw, u3 = u2 * raw;
      return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + raw) * m0 + (-2 * u3 + 3 * u2) * b + (u3 - u2) * m1;
    };
    pos.set(point(this.pos, 'x'), point(this.pos, 'y'), point(this.pos, 'z'));
    if (this.continuous) rotationAt(this.keys, this.quat, i, u, quat);
    else quat.slerpQuaternions(this.quat[i], this.quat[i + 1], u);
    elbow.set(point(this.elbow, 'x'), point(this.elbow, 'y'), point(this.elbow, 'z'));
  }
}
const still = (p: Pose) => new Track([{ t: 0, ...p }, { t: 1, ...p }]);

// The poses below were worked out from where each hand should be on screen, which way its forearm
// runs and which way the fuze (or the back of the left hand) points, so each forearm lines up with
// its hand.
// Held low on the right, the back of the fist towards you, the fuze tipped up and in towards the
// middle of the screen, the forearm coming up from the bottom right corner
const IDLE: Pose = { p: [0.127, -0.076, -0.31], r: [0.28, 0.46, 1.36], e: [0.308, -0.228, -0.027] };
// Brought in low and turned so the ring faces the left hand as it comes over
const PRESENT: Pose = { p: [0.065, -0.098, -0.3], r: [0.47, -0.33, 0.48], e: [0.17, -0.36, -0.03] };
// Long throw: once the pin is out the hand drops away below the screen (the left hand goes too),
// swings out to the side and comes up cocked high on the right, the arm out sideways, the fuze
// pointing in
const DIP: Pose = { p: [0.246, -0.265, -0.3], r: [0.76, 0.3, 1.89], e: [0.375, -0.55, -0.113] };
const SWING: Pose = { p: [0.415, -0.086, -0.32], r: [0.07, 1.3, 0.39], e: [0.735, -0.184, -0.174] };
const COCKED: Pose = { p: [0.286, 0.039, -0.42], r: [-0.37, 0.74, 1.77], e: [0.571, 0.104, -0.201] };
// Short throw: held low, to swing up underhand
const LOW: Pose = { p: [0.11, -0.19, -0.25], r: [-0.45, 0.05, 0.15], e: [0.22, -0.45, 0] };
// The underhand toss loads a little behind the hip before swinging forward
const LOW_COCKED: Pose = { p: [0.125, -0.255, -0.19], r: [-0.65, 0.14, 0.24], e: [0.22, -0.49, 0.035] };
const at = (t: number, p: Pose): Key => ({ t, ...p });

/** The right hand while the pin is drawn: it turns the ring to the left hand, then makes ready to throw. */
const pinTrack = (style: ThrowStyle) =>
  new Track([
    at(0, IDLE),
    at(0.28, PRESENT),
    at(0.58, { ...PRESENT, p: offset(PRESENT.p, [-0.008, 0.003, 0.004]) }),
    at(0.72, PRESENT),
    at(1, style === 'far' ? DIP : LOW),
  ]);

/** The right hand settling into the throw's stance (the ready stage's progress); it holds there after. */
const READY_TRACKS: Record<ThrowStyle, Track> = {
  far: new Track([at(0, DIP), at(0.45, SWING), at(1, COCKED)], true),
  near: new Track([at(0, LOW), at(1, LOW_COCKED)]),
};

const RELEASE = GRENADE.releaseAt;
/** The right hand through a throw; the grenade leaves it at RELEASE. */
const THROWS: Record<ThrowStyle, Track> = {
  // Overhand: back behind the head, over the top and let go high and forward (the palm towards
  // the target, the fingers opening), then down in front and away below the screen
  far: new Track([
    at(0, COCKED),
    at(0.16, { p: [0.355, 0.16, -0.13], r: [1.18, -0.14, 2.81], e: [0.421, -0.16, 0.034] }),
    at(0.3, { p: [0.307, 0.196, -0.3], r: [0.9, -0.06, 2.44], e: [0.383, -0.089, -0.084] }),
    at(RELEASE, { p: [0.18, 0.151, -0.47], r: [0.8, 0.04, 1.61], e: [0.294, -0.103, -0.226] }),
    at(0.58, { p: [0.106, -0.082, -0.43], r: [-0.13, 0.18, 1.61], e: [0.222, -0.11, -0.085] }),
    at(0.8, { p: [0.156, -0.292, -0.38], r: [-0.06, 0.41, 1.3], e: [0.323, -0.359, -0.062] }),
    at(1, { p: [0.172, -0.47, -0.36], r: [-0.06, 0.41, 1.3], e: [0.339, -0.537, -0.042] }),
  ], true),
  // Underhand: back past the hip, then swung forward and up, palm up as it lets go
  near: new Track([
    at(0, LOW_COCKED),
    at(0.2, { p: [0.13, -0.29, -0.16], r: [-0.65, 0.1, 0.2], e: [0.2, -0.5, 0.05] }),
    at(RELEASE, { p: [0.045, -0.1, -0.44], r: [0.35, 0, 0], e: [0.18, -0.31, -0.15] }),
    at(0.65, { p: [0.025, -0.03, -0.48], r: [0.6, 0, 0], e: [0.17, -0.25, -0.18] }),
    at(0.82, { p: [0.04, -0.22, -0.45], r: [0.42, 0.04, 0.05], e: [0.18, -0.42, -0.12] }),
    at(1, { p: [0.06, -0.43, -0.4], r: [0.2, 0, 0], e: [0.2, -0.52, -0.1] }),
  ], true),
};
const IDLE_TRACK = still(IDLE);
/** A throw starts from wherever the hands are (the stance may not have settled yet), blending into its track over this share. */
const THROW_BLEND = 0.15;

// The pin stage, as shares of it: the left hand comes over, hooks the ring, draws the pin (it is
// clear of the fuze at PIN_OUT) and carries it away out of sight
const HOOKED = 0.38;
/** When the left hand starts drawing the pin, as a share of the pin stage (for its sound). */
export const PIN_PULL_FROM = 0.46;
const PIN_OUT = 0.72;
const PIN_TRAVEL = 0.036; // how far the pin slides before it is out (it is 32 mm long)
// The left hand (view space; its origin is the inside of the index finger's hook): resting low on
// the left, how it is turned on the ring, where it carries the pin away to (below the screen), where
// it reaches out to for a long throw (the open hand, low and left of the aim) and where it drops to
const LEFT_REST: Pose = { p: [-0.225, -0.152, -0.3], r: [0.83, -2.89, 2.06], e: [-0.367, -0.361, 0.021] };
const LEFT_HOOK = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.45, 1.05, -0.2, ORDER));
const LEFT_HOOK_ELBOW = new THREE.Vector3(-0.22, -0.38, -0.02);
const LEFT_AWAY: Pose = { p: [-0.24, -0.34, -0.1], r: [1.2, 0.5, 0.6], e: [-0.35, -0.56, 0.08] };
const LEFT_GUIDE: Pose = { p: [-0.123, -0.123, -0.5], r: [1.1, 1.92, 0.73], e: [-0.283, -0.225, -0.138] };
const LEFT_DROP: Pose = { p: [-0.368, -0.368, -0.3], r: [0.86, 1.83, 0.89], e: [-0.572, -0.561, -0.002] };
/** The left hand reaching out as the long throw's stance settles, and dropping away as the throw starts (by LEFT_DROPPED). */
const LEFT_REACH = new Track([at(0, LEFT_AWAY), at(1, LEFT_GUIDE)]);
const LEFT_DROPPED = 0.35;
const LEFT_REST_TRACK = still(LEFT_REST);

const GRENADE_TURN = THREE.MathUtils.degToRad(60); // the lever towards the palm, the ring towards the camera
// ...then tipped in the fist so the fuze sticks out between the thumb and the index finger, leaning
// towards the fingers (turned about the back of the hand's axis, reversed: see grenadeHold)
const GRIP_TILT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(-0.94, 0, -0.34).normalize(), THREE.MathUtils.degToRad(40));
const RING_HOOK = new THREE.Vector3(-0.0365, 0.0315, 0.0108); // where the finger takes the ring (grenade space)

/** The right hand round the grenade (its origin at the grenade's centre), or (`open`) letting go of it. Returns the hand and where its forearm starts. */
function rightHand(mats: Materials, open: boolean): { hand: THREE.Group; wrist: THREE.Vector3 } {
  const b = new PartBuilder();
  const wrist = gloveHand(b, mats, posedHand(open ? 'grenadeOpen' : 'grenadeRight'));
  const hand = new THREE.Group();
  bake(b, hand);
  return { hand, wrist: new THREE.Vector3(...wrist) };
}

/**
 * The left hand, palm down with the index finger hooked (its origin at the inside of the hook,
 * where the ring's wire sits); the other fingers curled, the thumb along the index. Or (`open`)
 * the same hand open, reaching out for a long throw (the same wrist). Returns the hand and where
 * its forearm starts (hand space).
 */
function leftHand(mats: Materials, open: boolean): { hand: THREE.Group; wrist: THREE.Vector3 } {
  const b = new PartBuilder();
  const wrist = gloveHand(b, mats, posedHand(open ? 'grenadeReach' : 'grenadeLeft'));
  const hand = handGroup(b, LEFT_HOOK_AT);
  hand.position.set(0, 0, 0); // placed by its parent
  return { hand, wrist: new THREE.Vector3(...wrist).sub(new THREE.Vector3(...LEFT_HOOK_AT)) };
}

/** A hand's place: position, rotation and its elbow (view space). */
class Place {
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  elbow = new THREE.Vector3();
  shown = false;
  copy(o: THREE.Object3D, elbow: THREE.Vector3) {
    this.pos.copy(o.position);
    this.quat.copy(o.quaternion);
    this.elbow.copy(elbow);
    this.shown = o.visible;
  }
}

export class GrenadeView {
  /** In the view's space, offset so its parent can pivot it at GRENADE_HIP. */
  readonly group = new THREE.Group();
  private right = new THREE.Group(); // the right hand and the grenade (origin: the grenade's centre)
  private closed: THREE.Group;
  private open: THREE.Group;
  private m67: M67;
  private rightArm: ViewArm;
  private rightWrist: THREE.Vector3; // where the forearms start, in their hands' space
  private leftWrist: THREE.Vector3;
  private left = new THREE.Group(); // the left hand, hooked or open (origin: the inside of the hook)
  private leftHook: THREE.Group;
  private leftOpen: THREE.Group;
  private leftArm: ViewArm;
  private pinTracks: Record<ThrowStyle, Track> = { far: pinTrack('far'), near: pinTrack('near') };
  private rightElbow = new THREE.Vector3();
  private leftElbow = new THREE.Vector3();
  private stage: GrenadeStage = 'idle'; // the last stage posed
  private throwFromRight = new Place(); // where the hands were as the throw started
  private throwFromLeft = new Place();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private m = new THREE.Matrix4();

  constructor(mats: Materials) {
    this.group.position.copy(GRENADE_HIP).negate();
    this.m67 = wornM67();
    this.m67.group.quaternion.setFromAxisAngle(Y_AXIS, GRENADE_TURN).premultiply(GRIP_TILT);
    this.m67.group.updateMatrix();
    const closed = rightHand(mats, false);
    this.closed = closed.hand;
    this.open = rightHand(mats, true).hand;
    this.rightWrist = closed.wrist;
    this.right.add(this.m67.group, this.closed, this.open);
    this.rightArm = new ViewArm(mats, 1, palmOf(posedHand('grenadeRight').geo.skeleton));
    const left = leftHand(mats, false);
    this.leftHook = left.hand;
    this.leftOpen = leftHand(mats, true).hand;
    this.leftWrist = left.wrist;
    this.left.add(this.leftHook, this.leftOpen);
    this.leftArm = new ViewArm(mats, -1, palmOf(posedHand('grenadeLeft').geo.skeleton));
    this.group.add(this.right, this.rightArm.group, this.left, this.leftArm.group);
    this.pose({ stage: 'idle', t: 0, style: 'far' });
  }

  /** The grenade in the hand (to light it and to find where it leaves the hand). */
  get grenade(): THREE.Object3D {
    return this.m67.group;
  }

  /** Points on the hands and grenade, for lighting tests: the grenade, the right hand, the left hand (when out) and the right wrist. */
  probes(): THREE.Object3D[] {
    return [this.m67.group, this.right, this.left.visible ? this.left : this.right, this.rightArm.wristMark];
  }

  /** Lays an arm from a hand's wrist (`wrist`: hand space) towards its elbow (view space). */
  private layArm(arm: ViewArm, hand: THREE.Object3D, wrist: THREE.Vector3, elbow: THREE.Vector3) {
    const start = this.v.copy(wrist).applyQuaternion(hand.quaternion).add(hand.position);
    arm.lay(start, this.v2.subVectors(elbow, start), hand.quaternion);
    arm.group.visible = hand.visible;
  }

  /** Where the ring's hook point is with the pin drawn `pulled` metres (this group's space). */
  private ringAt(pulled: number, out: THREE.Vector3) {
    this.right.updateMatrix();
    return out.copy(RING_HOOK).setX(RING_HOOK.x - pulled).applyMatrix4(this.m67.group.matrix).applyMatrix4(this.right.matrix);
  }

  /** Places a hand on `track` at `t`, blended in from `from` over the first THROW_BLEND of it (a throw starting early). */
  private follow(hand: THREE.Object3D, elbow: THREE.Vector3, track: Track, t: number, from: Place) {
    track.at(t, hand.position, hand.quaternion, elbow);
    if (t >= THROW_BLEND) return;
    const u = smooth(t / THROW_BLEND);
    hand.position.lerpVectors(from.pos, hand.position, u);
    hand.quaternion.slerpQuaternions(from.quat, hand.quaternion, u);
    elbow.lerpVectors(from.elbow, elbow, u);
  }

  pose(f: GrenadeFrame) {
    const { stage, style } = f;
    const t = Math.min(1, Math.max(0, f.t));
    const { right, left, m67 } = this;
    if (stage === 'throw' && this.stage !== 'throw') {
      // The throw takes the hands from wherever they are now
      this.throwFromRight.copy(right, this.rightElbow);
      this.throwFromLeft.copy(left, this.leftElbow);
    }
    this.stage = stage;

    // The right hand, with the grenade until it lets go
    if (stage === 'throw') this.follow(right, this.rightElbow, THROWS[style], t, this.throwFromRight);
    else {
      const track = stage === 'idle' ? IDLE_TRACK : stage === 'pin' ? this.pinTracks[style] : READY_TRACKS[style];
      track.at(t, right.position, right.quaternion, this.rightElbow);
    }
    const thrown = stage === 'throw' && t >= RELEASE;
    m67.group.visible = !thrown;
    this.closed.visible = !thrown;
    this.open.visible = thrown;
    this.layArm(this.rightArm, right, this.rightWrist, this.rightElbow);

    // The pin: in the fuze, drawn by the left hand, then gone with it
    m67.pin.position.set(0, 0, 0);
    m67.pin.visible = stage === 'idle' || (stage === 'pin' && t < 0.97);
    // The left hand: resting, then on the ring, then (for a long throw) reaching out open and
    // dropping away as the throw starts
    const reaching = style === 'far' && (stage === 'ready' || (stage === 'throw' && this.throwFromLeft.shown && t < LEFT_DROPPED));
    left.visible = stage === 'idle' || (stage === 'pin' && t < 0.97) || reaching;
    this.leftHook.visible = !reaching;
    this.leftOpen.visible = reaching;
    if (stage === 'idle') LEFT_REST_TRACK.at(0, left.position, left.quaternion, this.leftElbow);
    else if (stage === 'ready' && reaching) LEFT_REACH.at(t, left.position, left.quaternion, this.leftElbow);
    else if (stage === 'throw' && reaching) {
      const u = span(t, 0, LEFT_DROPPED);
      const from = this.throwFromLeft;
      left.position.lerpVectors(from.pos, this.v2.set(...LEFT_DROP.p), u);
      left.quaternion.slerpQuaternions(from.quat, this.q.setFromEuler(new THREE.Euler(...LEFT_DROP.r, ORDER)), u);
      this.leftElbow.lerpVectors(from.elbow, this.v2.set(...LEFT_DROP.e), u);
    } else if (left.visible) {
      if (t < HOOKED) {
        // Reaching over to the ring from where it rests
        const u = smooth(t / HOOKED);
        this.ringAt(0, this.v);
        left.position.lerpVectors(this.v2.set(...LEFT_REST.p), this.v, u);
        left.position.y += 0.022 * Math.sin(Math.PI * u);
        left.quaternion.slerpQuaternions(this.q.setFromEuler(new THREE.Euler(...LEFT_REST.r, ORDER)), LEFT_HOOK, u);
        this.leftElbow.set(...LEFT_REST.e).lerp(LEFT_HOOK_ELBOW, u);
      } else if (t < PIN_OUT) {
        // Hooked, then drawing the pin out along its length
        const pulled = PIN_TRAVEL * span(t, PIN_PULL_FROM, PIN_OUT);
        m67.pin.position.x = -pulled;
        this.ringAt(pulled, left.position);
        left.quaternion.copy(LEFT_HOOK);
        this.leftElbow.copy(LEFT_HOOK_ELBOW).x -= pulled; // the arm draws back with the hand
      } else {
        // Away out of sight, the pin and ring hanging from the finger
        const u = span(t, PIN_OUT, 0.97);
        this.ringAt(PIN_TRAVEL, this.v);
        left.position.lerpVectors(this.v, this.v2.set(...LEFT_AWAY.p), u);
        left.quaternion.slerpQuaternions(LEFT_HOOK, this.q.setFromEuler(new THREE.Euler(...LEFT_AWAY.r, ORDER)), u);
        this.leftElbow.copy(LEFT_HOOK_ELBOW).setX(LEFT_HOOK_ELBOW.x - PIN_TRAVEL).lerp(this.v2.set(...LEFT_AWAY.e), u);
        // The pin in the grenade's space, where the finger has carried it
        this.m.multiplyMatrices(right.matrix, m67.group.matrix).invert();
        m67.pin.position.copy(left.position).applyMatrix4(this.m).sub(RING_HOOK);
      }
    }
    this.layArm(this.leftArm, left, this.leftWrist, this.leftElbow);
  }
}
