// The grenade in your hands (first person). The right hand holds an M67 with its safety lever
// under the palm; to throw, the left hand reaches over, hooks the pull ring and draws the pin out,
// then the right hand winds up and throws: overhand for a long throw, underhand for a short lob.
// The fingers open as the grenade leaves the hand. Weapon.update poses it every frame.
import * as THREE from 'three';
import { GRENADE, type ThrowStyle } from '../../shared/constants';
import { buildM67, type M67 } from './grenadeModel';
import { PartBuilder, type V3 } from './parts';
import { armMesh, CUFF, finger, handGroup, type Arm, type Materials } from './viewParts';

export type GrenadeStage = 'idle' | 'pin' | 'ready' | 'throw';

/** What the grenade hands are doing: the stage, how far through it (0-1) and the throw chosen. */
export interface GrenadeFrame {
  stage: GrenadeStage;
  t: number;
  style: ThrowStyle;
}

/** Where the grenade is held at rest (view space). Weapon pivots the view here (sway, sprint, draw). */
export const GRENADE_HIP = new THREE.Vector3(0.1, -0.11, -0.3);

const R = GRENADE.radius;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const ORDER = 'YXZ'; // poses turn the hand by roll, then pitch, then yaw (like a head turning)
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const span = (t: number, a: number, b: number) => smooth((t - a) / (b - a));

/** A point `r` from the grenade's centre at height `y`, `deg` degrees round from the camera side (towards +x). */
const around = (deg: number, r: number, y: number): V3 => {
  const a = THREE.MathUtils.degToRad(deg);
  return [Math.sin(a) * r, y, Math.cos(a) * r];
};
const offset = (p: V3, d: V3, k = 1): V3 => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
/** Which way a finger wrapped round the grenade runs at `deg` (the tangent). */
const tangent = (deg: number): V3 => {
  const a = THREE.MathUtils.degToRad(deg);
  return [Math.cos(a), 0, -Math.sin(a)];
};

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

/** Hand keys ready to interpolate (eased between keys). */
class Track {
  private t: number[];
  private pos: THREE.Vector3[];
  private quat: THREE.Quaternion[];
  private elbow: THREE.Vector3[];
  constructor(keys: Key[]) {
    this.t = keys.map((k) => k.t);
    this.pos = keys.map((k) => new THREE.Vector3(...k.p));
    this.quat = keys.map((k) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...k.r, ORDER)));
    this.elbow = keys.map((k) => new THREE.Vector3(...k.e));
  }
  at(t: number, pos: THREE.Vector3, quat: THREE.Quaternion, elbow: THREE.Vector3) {
    let i = 0;
    while (i < this.t.length - 2 && t >= this.t[i + 1]) i++;
    const u = smooth((t - this.t[i]) / (this.t[i + 1] - this.t[i]));
    pos.lerpVectors(this.pos[i], this.pos[i + 1], u);
    quat.slerpQuaternions(this.quat[i], this.quat[i + 1], u);
    elbow.lerpVectors(this.elbow[i], this.elbow[i + 1], u);
  }
}
const still = (p: Pose) => new Track([{ t: 0, ...p }, { t: 1, ...p }]);

const IDLE: Pose = { p: [0.095, -0.105, -0.28], r: [-0.25, -0.2, 0.05], e: [0.24, -0.36, -0.02] };
// Turned so the ring faces the left hand as it comes over
const PRESENT: Pose = { p: [0.07, -0.088, -0.29], r: [-0.15, -0.55, 0.2], e: [0.2, -0.36, -0.02] };
const READY: Record<ThrowStyle, Pose> = {
  far: { p: [0.17, -0.02, -0.25], r: [0.5, -0.2, -0.5], e: [0.3, -0.26, -0.04] }, // drawn back beside the head
  near: { p: [0.11, -0.19, -0.25], r: [-0.45, 0.05, 0.15], e: [0.22, -0.45, 0] }, // held low, to swing up underhand
};
const at = (t: number, p: Pose): Key => ({ t, ...p });

/** The right hand while the pin is drawn: it turns the ring to the left hand, then takes the throw's stance. */
const pinTrack = (style: ThrowStyle) =>
  new Track([at(0, IDLE), at(0.28, PRESENT), at(0.58, { ...PRESENT, p: offset(PRESENT.p, [-0.008, 0.003, 0.004]) }), at(0.72, PRESENT), at(1, READY[style])]);

const RELEASE = GRENADE.releaseAt;
/** The right hand through a throw; the grenade leaves it at RELEASE. */
const THROWS: Record<ThrowStyle, Track> = {
  // Overhand: a little further back, a fast swing forward over the shoulder, then down and away
  far: new Track([
    at(0, READY.far),
    at(0.18, { p: [0.23, 0.035, -0.17], r: [0.85, -0.25, -0.4], e: [0.32, -0.2, 0] }),
    at(RELEASE, { p: [0.05, 0.03, -0.46], r: [-0.5, 0, 0.1], e: [0.22, -0.13, -0.17] }),
    at(0.7, { p: [-0.04, -0.22, -0.42], r: [-1.2, 0.2, 0.3], e: [0.14, -0.27, -0.1] }),
    at(1, { p: [0, -0.46, -0.36], r: [-1.3, 0.2, 0.3], e: [0.15, -0.5, -0.05] }),
  ]),
  // Underhand: back past the hip, then swung forward and up, palm up as it lets go
  near: new Track([
    at(0, READY.near),
    at(0.2, { p: [0.13, -0.27, -0.16], r: [-0.65, 0.1, 0.2], e: [0.2, -0.5, 0.05] }),
    at(RELEASE, { p: [0.045, -0.1, -0.44], r: [0.35, 0, 0], e: [0.18, -0.31, -0.15] }),
    at(0.65, { p: [0.025, -0.03, -0.48], r: [0.6, 0, 0], e: [0.17, -0.25, -0.18] }),
    at(1, { p: [0.06, -0.43, -0.4], r: [0.2, 0, 0], e: [0.2, -0.52, -0.1] }),
  ]),
};
const STILL = { idle: still(IDLE), far: still(READY.far), near: still(READY.near) };

// The pin stage, as shares of it: the left hand comes over, hooks the ring, draws the pin (it is
// clear of the fuze at PIN_OUT) and carries it away out of sight
const HOOKED = 0.38;
/** When the left hand starts drawing the pin, as a share of the pin stage (for its sound). */
export const PIN_PULL_FROM = 0.46;
const PIN_OUT = 0.72;
const PIN_TRAVEL = 0.036; // how far the pin slides before it is out (it is 32 mm long)
// The left hand: where it comes from and goes to (view space), and how it is turned on the ring
const LEFT_FROM: Pose = { p: [-0.2, -0.32, -0.16], r: [1.1, 0.7, 0.4], e: [-0.3, -0.56, 0.05] };
const LEFT_HOOK = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.45, 1.05, -0.2, ORDER));
const LEFT_HOOK_ELBOW = new THREE.Vector3(-0.22, -0.38, -0.02);
const LEFT_AWAY: Pose = { p: [-0.24, -0.34, -0.1], r: [1.2, 0.5, 0.6], e: [-0.35, -0.56, 0.08] };

const GRENADE_TURN = THREE.MathUtils.degToRad(60); // the lever towards the palm, the ring towards the camera
const RING_HOOK = new THREE.Vector3(-0.0365, 0.0315, 0.0108); // where the finger takes the ring (grenade space)

/**
 * The right hand round the grenade (its origin at the grenade's centre): the palm over the lever,
 * the fingers wrapped round the far side and the thumb across the front, or (`open`) letting go.
 */
function rightHand(glove: THREE.Material, open: boolean) {
  const b = new PartBuilder();
  b.limb(around(56, 0.047, 0.016), around(64, 0.049, -0.034), 0.022, glove, 0, 1, 12); // palm
  const heights = [0.014, -0.002, -0.017, -0.029];
  const radii = [0.0086, 0.0088, 0.0085, 0.0077];
  heights.forEach((y, i) => {
    const rr = Math.sqrt(Math.max(0, R * R - y * y)); // the grenade's radius at this height
    const knuckle = around(92, rr + 0.015, y);
    if (open) {
      const mid = offset(knuckle, tangent(96), 0.042);
      finger(b, glove, [knuckle, mid, offset(mid, tangent(118), 0.032)], radii[i]);
    } else finger(b, glove, [knuckle, around(148, rr + 0.009, y), around(200, rr + 0.007, y * 0.9)], radii[i]);
  });
  const thumb = around(32, 0.046, 0.006);
  if (open) finger(b, glove, [thumb, around(14, 0.06, 0.018), around(0, 0.078, 0.026)], 0.0088);
  else finger(b, glove, [thumb, around(6, 0.043, 0.012), around(-20, 0.039, 0.012)], 0.0088);
  const g = new THREE.Group();
  b.build(g);
  return g;
}
const RIGHT_WRIST = new THREE.Vector3(...around(36, 0.062, -0.01));

/**
 * The left hand, palm down with the index finger hooked (its origin at the inside of the hook,
 * where the ring's wire sits); the other fingers curled, the thumb along the index.
 */
const LEFT_HOOK_AT: V3 = [-0.017, 0.004, 0.013];
function leftHand(glove: THREE.Material) {
  const b = new PartBuilder();
  b.limb([-0.066, 0.002, 0.008], [-0.066, -0.046, 0.01], 0.022, glove, 0, 1, 12); // palm
  finger(b, glove, [[-0.042, 0.004, 0.002], [-0.018, 0.005, 0.004], [-0.006, 0.003, 0.019]], 0.0088); // index
  for (let i = 0; i < 3; i++) {
    const y = -0.013 - 0.0145 * i;
    finger(b, glove, [[-0.044, y, 0.004], [-0.026, y, 0.012], [-0.036, y, 0.026]], [0.0088, 0.0085, 0.0078][i]);
  }
  finger(b, glove, [[-0.07, 0.014, 0.022], [-0.05, 0.018, 0.03], [-0.032, 0.014, 0.03]], 0.009); // thumb
  return handGroup(b, LEFT_HOOK_AT);
}
const LEFT_WRIST = new THREE.Vector3(-0.094, -0.022, 0.012).sub(new THREE.Vector3(...LEFT_HOOK_AT));

export class GrenadeView {
  /** In the view's space, offset so its parent can pivot it at GRENADE_HIP. */
  readonly group = new THREE.Group();
  private right = new THREE.Group(); // the right hand and the grenade (origin: the grenade's centre)
  private closed: THREE.Group;
  private open: THREE.Group;
  private m67: M67;
  private rightArm: Arm;
  private left: THREE.Group;
  private leftArm: Arm;
  private pinTracks: Record<ThrowStyle, Track> = { far: pinTrack('far'), near: pinTrack('near') };
  private rightElbow = new THREE.Vector3();
  private leftElbow = new THREE.Vector3();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private m = new THREE.Matrix4();

  constructor(mats: Materials) {
    this.group.position.copy(GRENADE_HIP).negate();
    this.m67 = buildM67();
    this.m67.group.rotation.y = GRENADE_TURN;
    this.m67.group.updateMatrix();
    this.closed = rightHand(mats.glove, false);
    this.open = rightHand(mats.glove, true);
    for (const g of [this.closed, this.open]) for (const c of g.children) c.castShadow = c.receiveShadow = true;
    this.right.add(this.m67.group, this.closed, this.open);
    this.rightArm = armMesh(mats);
    this.left = leftHand(mats.glove);
    this.leftArm = armMesh(mats);
    this.group.add(this.right, this.rightArm.group, this.left, this.leftArm.group);
    this.pose({ stage: 'idle', t: 0, style: 'far' });
  }

  /** The grenade in the hand (to light it and to find where it leaves the hand). */
  get grenade(): THREE.Object3D {
    return this.m67.group;
  }

  /** Points on the hands and grenade, for lighting tests: the grenade, the right hand, the left hand (when out) and the right wrist. */
  probes(): THREE.Object3D[] {
    return [this.m67.group, this.right, this.left.visible ? this.left : this.right, this.rightArm.group];
  }

  /** Lays a forearm from a hand's wrist (`wrist`: hand space) to its elbow (view space). */
  private layArm(arm: Arm, hand: THREE.Object3D, wrist: THREE.Vector3, elbow: THREE.Vector3) {
    arm.group.position.copy(wrist).applyQuaternion(hand.quaternion).add(hand.position);
    this.v2.subVectors(elbow, arm.group.position);
    const len = this.v2.length();
    arm.group.quaternion.setFromUnitVectors(Y_AXIS, this.v2.divideScalar(len));
    arm.sleeve.scale.set(1, Math.max(0.01, len - CUFF), 1);
    arm.group.visible = hand.visible;
  }

  /** Where the ring's hook point is with the pin drawn `pulled` metres (this group's space). */
  private ringAt(pulled: number, out: THREE.Vector3) {
    this.right.updateMatrix();
    return out.copy(RING_HOOK).setX(RING_HOOK.x - pulled).applyMatrix4(this.m67.group.matrix).applyMatrix4(this.right.matrix);
  }

  pose(f: GrenadeFrame) {
    const { stage, style } = f;
    const t = Math.min(1, Math.max(0, f.t));
    const { right, left, m67 } = this;

    // The right hand, with the grenade until it lets go
    const track = stage === 'idle' ? STILL.idle : stage === 'pin' ? this.pinTracks[style] : stage === 'ready' ? STILL[style] : THROWS[style];
    track.at(t, right.position, right.quaternion, this.rightElbow);
    const thrown = stage === 'throw' && t >= RELEASE;
    m67.group.visible = !thrown;
    this.closed.visible = !thrown;
    this.open.visible = thrown;
    this.layArm(this.rightArm, right, RIGHT_WRIST, this.rightElbow);

    // The pin: in the fuze, drawn by the left hand, then gone with it
    m67.pin.position.set(0, 0, 0);
    m67.pin.visible = stage === 'idle' || (stage === 'pin' && t < 0.97);
    left.visible = stage === 'pin' && t < 0.97;
    if (left.visible) {
      if (t < HOOKED) {
        // Reaching over to the ring
        const u = smooth(t / HOOKED);
        this.ringAt(0, this.v);
        left.position.lerpVectors(this.v2.set(...LEFT_FROM.p), this.v, u);
        left.quaternion.slerpQuaternions(this.q.setFromEuler(new THREE.Euler(...LEFT_FROM.r, ORDER)), LEFT_HOOK, u);
        this.leftElbow.set(...LEFT_FROM.e).lerp(LEFT_HOOK_ELBOW, u);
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
    this.layArm(this.leftArm, left, LEFT_WRIST, this.leftElbow);
  }
}
