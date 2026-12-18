// Ragdolls for dead soldiers. The body is a set of points joined by rigid links, solved with
// position-based dynamics: Verlet integration, then the links, joint limits and collisions are
// enforced a few times per step. The limits keep knees and elbows bending the natural way, the
// head nodding within reason and the hips from folding too far. Points collide with the ground
// and the level's boxes, with friction. Each body part mesh is then placed from the points it
// hangs on. The rifle is a separate rigid body of three points that falls on its own. For the
// first moment the limbs keep some muscle tone (they hold their pose against the torso, fading
// out), so a body tips over before it goes limp; no point moves faster than MAX_SPEED.
import * as THREE from 'three';
import { MAP_BOXES, type Box } from '../../shared/map';
import { raycastWorld } from '../../shared/physics';
import type { Vec3 } from '../../shared/math';

/** The points of a ragdoll. */
export const J = {
  HEAD: 0,
  SH_L: 1, SH_R: 2, // shoulders
  EL_L: 3, EL_R: 4, // elbows
  HA_L: 5, HA_R: 6, // hands
  HIP_L: 7, HIP_R: 8,
  KN_L: 9, KN_R: 10, // knees
  AN_L: 11, AN_R: 12, // ankles
  TO_L: 13, TO_R: 14, // the bottom front of each boot
  BACK: 15, // the backpack, so a body on its back lies on it
  FRONT: 16, // the chest pouches, so a body on its front lies on them
  GUN_REAR: 17, GUN_FRONT: 18, GUN_LOW: 19, // the rifle
} as const;
export const JOINT_COUNT = 20;

// Collision radius and inverse mass (lighter points move more) of each point
const RADIUS = [0.15, 0.09, 0.09, 0.06, 0.06, 0.05, 0.05, 0.11, 0.11, 0.07, 0.07, 0.08, 0.08, 0.025, 0.025, 0.12, 0.11, 0.03, 0.03, 0.03];
const INV_MASS = [1, 0.5, 0.5, 1, 1, 1.2, 1.2, 0.4, 0.4, 0.8, 0.8, 1, 1, 1.2, 1.2, 0.5, 0.5, 1, 1, 1];

const STEP = 1 / 120;
const ITERATIONS = 10;
const GRAVITY = 9.8;
const DRAG = 0.996; // share of the velocity kept each step (air, and a little stiffness in the joints)
const FRICTION = 0.3; // share of the sliding speed lost each step while touching something
const STICK_SPEED = 0.12; // m/s: a touching point slower than this sticks (static friction)
const JOINT_DAMPING = 0.02; // share of a knee's or elbow's swing (against its neighbours) lost each step
const SLEEP_SPEED = 0.05; // m/s: once every point is slower than this for SLEEP_TIME, the body rests
const SLEEP_TIME = 0.5;
const MAX_AGE = 8; // seconds; rests after this anyway
// m/s: no point moves faster. A body that starts partly inside a box (it can't from a normal
// stance) is pushed out, and that push used to fling it across the map.
const MAX_SPEED = 12;
// Muscle tone: for a moment after death the limbs keep their pose against the torso, fading out,
// so the body tips over as a whole before it goes limp. Fully limp from the first moment, the legs
// folded under it while the shot pushed the upper body away, and a body was on the floor in about
// 0.35 s: too fast to see it fall, above all from the shooter's side.
const TONE_TIME = 0.45; // seconds until fully limp
const TONE = 0.3; // share of a limb's way back to its pose made each step, at first
// How much tone each point keeps: none in the head (it flops), less in the legs (the knees give)
const TONE_OF = [0, 0, 0, 1, 1, 1, 1, 0, 0, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0, 0, 1, 1, 1];
const TORSO_RADIUS = 0.13; // arms and the rifle are kept out of a capsule this thick along the spine

/** A point, or the midpoint of two points. */
export type Ref = number | readonly [number, number];

/**
 * A body part mesh placed from the points. It hangs on `anchor` and turns with the direction
 * `axis` (from its first to its second ref). With `side` (a second direction), it is fully posed
 * by the points; without, its twist about the axis is carried over from frame to frame.
 */
export interface RagdollPart {
  obj: THREE.Object3D;
  anchor: Ref;
  axis: readonly [Ref, Ref];
  side?: readonly [Ref, Ref];
}

interface Link { a: number; b: number; min: number; max: number }
interface Hinge { a: number; j: number; c: number; kind: 'knee' | 'elbowL' | 'elbowR'; s: number }
interface Bound { part: RagdollPart; q: THREE.Quaternion; off: THREE.Vector3; offQ: THREE.Quaternion | null; axis: THREE.Vector3 }

const ONE = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _e3 = new THREE.Vector3();

/** The rotation whose X axis is `axis` and whose XY plane holds `side`. */
function frameQuat(axis: THREE.Vector3, side: THREE.Vector3, out: THREE.Quaternion) {
  _e1.copy(axis).normalize();
  _e2.copy(side).addScaledVector(_e1, -side.dot(_e1)).normalize();
  _e3.crossVectors(_e1, _e2);
  return out.setFromRotationMatrix(_m.makeBasis(_e1, _e2, _e3));
}

export class Ragdoll {
  private p: THREE.Vector3[]; // where each point is
  private q: THREE.Vector3[]; // where it was a step ago
  // The solver changes q for friction and impacts. Retain the actual previous pose
  // separately so render frames between the 120 Hz steps can interpolate it.
  private previous: THREE.Vector3[];
  private drawn: THREE.Vector3[];
  private links: Link[] = [];
  private hinges: Hinge[] = [];
  private boxes: Box[];
  private touch: (THREE.Vector3 | null)[] = new Array(JOINT_COUNT).fill(null); // contact normal this step
  private normals = Array.from({ length: JOINT_COUNT }, () => new THREE.Vector3());
  private torsoTouch: (THREE.Vector3 | null)[] = new Array(JOINT_COUNT).fill(null); // resting against the torso
  private torsoNormals = Array.from({ length: JOINT_COUNT }, () => new THREE.Vector3());
  private bound: Bound[] = [];
  private pose: THREE.Vector3[] = []; // each point in the torso's frame at the start (muscle tone)
  private acc = 0;
  private age = 0;
  private simTime = 0; // seconds simulated
  private still = 0;
  asleep = false;

  // Scratch
  private fwd = new THREE.Vector3();
  private up = new THREE.Vector3();
  private right = new THREE.Vector3();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private dq = new THREE.Quaternion();
  private inv = new THREE.Matrix4();

  /** Starts from `points` (world space, indexed by `J`), each moving at `vel` (m/s). */
  constructor(points: THREE.Vector3[], vel: THREE.Vector3[]) {
    this.p = points.map((p) => p.clone());
    this.q = points.map((p, i) => p.clone().addScaledVector(vel[i], -STEP));
    // Only the boxes the body could reach
    const c = this.p[J.HIP_L];
    this.boxes = MAP_BOXES.filter((b) =>
      c.x > b.min[0] - 4 && c.x < b.max[0] + 4 && c.z > b.min[2] - 4 && c.z < b.max[2] + 4 && c.y < b.max[1] + 4,
    );
    // A point that starts inside the level (a rifle poking into a wall) is pulled back towards
    // the body, so it can't be pushed out through the far side
    const centre = this.v.addVectors(this.p[J.SH_L], this.p[J.SH_R]).add(this.p[J.HIP_L]).add(this.p[J.HIP_R]).multiplyScalar(0.25);
    const o: Vec3 = [centre.x, centre.y, centre.z];
    for (let i = 0; i < JOINT_COUNT; i++) {
      const to = this.v2.subVectors(this.p[i], centre);
      const len = to.length();
      if (len < 1e-6) continue;
      const hit = raycastWorld(o, [to.x / len, to.y / len, to.z / len], len + RADIUS[i], this.boxes);
      if (!hit) continue;
      this.p[i].copy(centre).addScaledVector(to, Math.max(0, hit.t - RADIUS[i]) / len);
      this.q[i].copy(this.p[i]);
    }

    this.previous = this.p.map((p) => p.clone());
    this.drawn = this.p.map((p) => p.clone());
    const d = (a: number, b: number) => this.p[a].distanceTo(this.p[b]);
    const rigid = (a: number, b: number) => this.links.push({ a, b, min: d(a, b), max: d(a, b) });
    const range = (a: number, b: number, min: number, max: number) => this.links.push({ a, b, min, max });
    // Torso: shoulders, hips, backpack and chest held rigidly together
    const torso = [J.SH_L, J.SH_R, J.HIP_L, J.HIP_R, J.BACK, J.FRONT];
    for (let i = 0; i < torso.length; i++) for (let k = i + 1; k < torso.length; k++) rigid(torso[i], torso[k]);
    // Head: hinged across the shoulders, nodding forwards or back by about 35°
    rigid(J.HEAD, J.SH_L);
    rigid(J.HEAD, J.SH_R);
    for (const hip of [J.HIP_L, J.HIP_R]) range(J.HEAD, hip, d(J.HEAD, hip) - 0.08, d(J.HEAD, hip) + 0.01);
    // Arms: rigid bones; the hand can't fold back onto the shoulder
    for (const [sh, el, ha, kind] of [[J.SH_L, J.EL_L, J.HA_L, 'elbowL'], [J.SH_R, J.EL_R, J.HA_R, 'elbowR']] as const) {
      rigid(sh, el);
      rigid(el, ha);
      range(sh, ha, 0.4 * (d(sh, el) + d(el, ha)), Infinity);
      this.hinges.push({ a: sh, j: el, c: ha, kind, s: 0.3 });
    }
    // Legs: rigid bones and boots; knees bend forwards only, up to about 130°; the hips fold up
    // to about 100°; the legs don't pass through each other
    for (const [sh, hip, kn, an, to] of [[J.SH_L, J.HIP_L, J.KN_L, J.AN_L, J.TO_L], [J.SH_R, J.HIP_R, J.KN_R, J.AN_R, J.TO_R]]) {
      rigid(hip, kn);
      rigid(kn, an);
      rigid(an, to);
      rigid(kn, to);
      range(hip, an, 0.32, Infinity);
      range(sh, kn, 0.6, Infinity);
      this.hinges.push({ a: hip, j: kn, c: an, kind: 'knee', s: 1 });
    }
    range(J.KN_L, J.KN_R, 0.13, Infinity);
    range(J.AN_L, J.AN_R, 0.13, Infinity);
    // Rifle: a rigid triangle
    rigid(J.GUN_REAR, J.GUN_FRONT);
    rigid(J.GUN_REAR, J.GUN_LOW);
    rigid(J.GUN_FRONT, J.GUN_LOW);

    // The pose the limbs keep for a moment (muscle tone), in the torso's frame
    const hipsMid = new THREE.Vector3();
    this.toneFrame(hipsMid);
    this.pose = this.p.map((p) => {
      const d = p.clone().sub(hipsMid);
      return new THREE.Vector3(d.dot(this.tr), d.dot(this.tu), d.dot(this.tf));
    });
  }

  // The torso's frame for the muscle tone, square (unlike `frame`'s): right, up, forwards
  private tr = new THREE.Vector3();
  private tu = new THREE.Vector3();
  private tf = new THREE.Vector3();

  /** Sets `tr`, `tu` and `tf` from the torso, and `o` to the middle of the hips. */
  private toneFrame(o: THREE.Vector3) {
    const p = this.p;
    o.addVectors(p[J.HIP_L], p[J.HIP_R]).multiplyScalar(0.5);
    this.tu.addVectors(p[J.SH_L], p[J.SH_R]).multiplyScalar(0.5).sub(o).normalize();
    this.tr.subVectors(p[J.SH_R], p[J.SH_L]).add(p[J.HIP_R]).sub(p[J.HIP_L]);
    this.tr.addScaledVector(this.tu, -this.tr.dot(this.tu)).normalize();
    this.tf.crossVectors(this.tu, this.tr);
  }

  /** Muscle tone: pulls the limbs towards their starting pose in the torso's frame, fading out. */
  private holdPose() {
    if (this.simTime >= TONE_TIME) return;
    const fade = 1 - this.simTime / TONE_TIME;
    const k = TONE * fade * fade;
    const o = this.v3;
    this.toneFrame(o);
    for (let i = 0; i < JOINT_COUNT; i++) {
      const s = TONE_OF[i] * k;
      if (s === 0) continue;
      const l = this.pose[i];
      const target = this.v2.copy(o).addScaledVector(this.tr, l.x).addScaledVector(this.tu, l.y).addScaledVector(this.tf, l.z);
      this.p[i].lerp(target, s);
    }
  }

  update(dt: number) {
    if (this.asleep) return;
    this.age += dt;
    this.acc = Math.min(this.acc + dt, STEP * 12);
    while (this.acc >= STEP && !this.asleep) {
      this.acc -= STEP;
      if (this.acc < STEP) {
        for (let i = 0; i < JOINT_COUNT; i++) this.previous[i].copy(this.p[i]);
      }
      this.step();
    }
    if (this.age > MAX_AGE) this.asleep = true;
    const t = this.asleep ? 1 : this.acc / STEP;
    for (let i = 0; i < JOINT_COUNT; i++) this.drawn[i].lerpVectors(this.previous[i], this.p[i], t);
  }

  /** Runs the simulation ahead (a body that was already lying there when first seen). */
  settle(seconds: number) {
    for (let t = 0; t < seconds && !this.asleep; t += STEP) this.step();
    for (let i = 0; i < JOINT_COUNT; i++) this.drawn[i].copy(this.previous[i].copy(this.p[i]));
  }

  /** Remembers how each part sits on the points now (call before the first `apply`). */
  bind(parts: RagdollPart[]) {
    this.bound = parts.map((part) => {
      const q = part.obj.getWorldQuaternion(new THREE.Quaternion());
      const o = part.obj.getWorldPosition(new THREE.Vector3());
      const axis = this.dir(part.axis, new THREE.Vector3()).normalize();
      const off = o.sub(this.ref(part.anchor, this.v)).applyQuaternion(q.clone().invert());
      const offQ = part.side ? frameQuat(axis, this.dir(part.side, this.v2), new THREE.Quaternion()).invert().multiply(q) : null;
      return { part, q, off, offQ, axis };
    });
  }

  /** Places every bound part from the points; `container` is the parts' parent. */
  apply(container: THREE.Object3D) {
    container.updateWorldMatrix(true, false);
    this.inv.copy(container.matrixWorld).invert();
    for (const b of this.bound) {
      const axis = this.dir(b.part.axis, this.v).normalize();
      if (b.offQ) {
        frameQuat(axis, this.dir(b.part.side!, this.v2), b.q).multiply(b.offQ);
      } else {
        this.dq.setFromUnitVectors(b.axis, axis);
        b.q.premultiply(this.dq).normalize();
        b.axis.copy(axis);
      }
      const o = this.ref(b.part.anchor, this.v3).add(this.v2.copy(b.off).applyQuaternion(b.q));
      _m.compose(o, b.q, ONE).premultiply(this.inv);
      _m.decompose(b.part.obj.position, b.part.obj.quaternion, b.part.obj.scale);
    }
  }

  private ref(r: Ref, out: THREE.Vector3) {
    return typeof r === 'number' ? out.copy(this.drawn[r]) : out.addVectors(this.drawn[r[0]], this.drawn[r[1]]).multiplyScalar(0.5);
  }

  private dir(pair: readonly [Ref, Ref], out: THREE.Vector3) {
    this.ref(pair[1], out);
    return out.sub(this.ref(pair[0], _e3));
  }

  private step() {
    const { p, q } = this;
    const g = GRAVITY * STEP * STEP;
    // Joint friction: knees and elbows lose some of their swing relative to the points either side
    for (const h of this.hinges) {
      const swing = this.v.subVectors(p[h.j], q[h.j]).multiplyScalar(2).sub(p[h.a]).add(q[h.a]).sub(p[h.c]).add(q[h.c]);
      q[h.j].addScaledVector(swing, 0.5 * JOINT_DAMPING);
    }
    for (let i = 0; i < JOINT_COUNT; i++) {
      this.v.subVectors(p[i], q[i]).multiplyScalar(DRAG).clampLength(0, MAX_SPEED * STEP);
      q[i].copy(p[i]);
      p[i].add(this.v);
      p[i].y -= g;
      this.touch[i] = null;
      this.torsoTouch[i] = null;
    }
    this.frame();
    this.holdPose();
    for (let it = 0; it < ITERATIONS; it++) {
      for (const l of this.links) this.solveLink(l);
      for (const h of this.hinges) this.solveHinge(h);
      this.solveHipBack(J.HIP_L, J.KN_L);
      this.solveHipBack(J.HIP_R, J.KN_R);
      for (const i of [J.EL_L, J.EL_R, J.HA_L, J.HA_R, J.GUN_REAR, J.GUN_FRONT, J.GUN_LOW]) this.keepOutOfTorso(i);
      for (let i = 0; i < JOINT_COUNT; i++) this.collide(i);
    }
    // Friction, and no bouncing, where points touch the ground or a box, or rest against the
    // torso (there relative to the torso, so a falling body doesn't leave its arms behind)
    const torsoMove = this.v3.addVectors(p[J.HIP_L], p[J.HIP_R]).sub(q[J.HIP_L]).sub(q[J.HIP_R]).multiplyScalar(0.5);
    let fastest = 0;
    for (let i = 0; i < JOINT_COUNT; i++) {
      const v = this.v.subVectors(p[i], q[i]);
      const n = this.touch[i] ?? this.torsoTouch[i];
      if (n) {
        const carried = !this.touch[i];
        if (carried) v.sub(torsoMove);
        const vn = v.dot(n);
        if (vn < 0) v.addScaledVector(n, -vn);
        v.multiplyScalar(1 - FRICTION);
        if (v.lengthSq() < (STICK_SPEED * STEP) ** 2) v.set(0, 0, 0);
        if (carried) v.add(torsoMove);
        q[i].subVectors(p[i], v);
      }
      fastest = Math.max(fastest, v.lengthSq());
    }
    this.simTime += STEP;
    this.still = Math.sqrt(fastest) / STEP < SLEEP_SPEED ? this.still + STEP : 0;
    if (this.still > SLEEP_TIME) this.asleep = true;
  }

  /** The torso's directions: up the spine, to its right and the way it faces. */
  private frame() {
    const p = this.p;
    this.up.addVectors(p[J.SH_L], p[J.SH_R]).sub(p[J.HIP_L]).sub(p[J.HIP_R]).normalize();
    this.right.subVectors(p[J.SH_R], p[J.SH_L]).add(p[J.HIP_R]).sub(p[J.HIP_L]).normalize();
    this.fwd.crossVectors(this.up, this.right).normalize();
  }

  private solveLink(l: Link) {
    const a = this.p[l.a], b = this.p[l.b];
    const d = this.v.subVectors(b, a);
    const len = d.length();
    if (len < 1e-9) return;
    const target = len < l.min ? l.min : len > l.max ? l.max : len;
    if (target === len) return;
    const wa = INV_MASS[l.a], wb = INV_MASS[l.b];
    d.multiplyScalar((len - target) / (len * (wa + wb)));
    a.addScaledVector(d, wa);
    b.addScaledVector(d, -wb);
  }

  /** Keeps joint `j` on its bending side of the line from `a` to `c`. */
  private solveHinge(h: Hinge) {
    const dir = this.v2;
    if (h.kind === 'knee') dir.copy(this.fwd);
    else dir.copy(this.fwd).negate().addScaledVector(this.up, -0.6).addScaledVector(this.right, h.kind === 'elbowR' ? 0.4 : -0.4).normalize();
    const a = this.p[h.a], j = this.p[h.j], c = this.p[h.c];
    const s = this.v.addVectors(a, c).multiplyScalar(0.5).sub(j).negate().dot(dir);
    if (s >= 0) return;
    const fix = -s * h.s;
    j.addScaledVector(dir, fix * 0.5);
    a.addScaledVector(dir, -fix * 0.25);
    c.addScaledVector(dir, -fix * 0.25);
  }

  /** A thigh can't swing back past about 20° behind the torso. */
  private solveHipBack(hip: number, knee: number) {
    const t = this.v.subVectors(this.p[knee], this.p[hip]);
    const len = t.length();
    const c = t.dot(this.fwd) / len;
    if (c < -0.35) this.p[knee].addScaledVector(this.fwd, (-0.35 - c) * len);
  }

  /** Pushes point `i` out of a capsule along the spine. */
  private keepOutOfTorso(i: number) {
    const p = this.p[i];
    const a = this.v.addVectors(this.p[J.HIP_L], this.p[J.HIP_R]).multiplyScalar(0.5);
    const ab = this.v2.addVectors(this.p[J.SH_L], this.p[J.SH_R]).multiplyScalar(0.5).sub(a);
    const t = THREE.MathUtils.clamp(this.v3.subVectors(p, a).dot(ab) / ab.lengthSq(), 0, 1);
    const off = this.v3.subVectors(p, a.addScaledVector(ab, t));
    const d = off.length();
    const min = TORSO_RADIUS + RADIUS[i];
    if (d < min && d > 1e-6) {
      p.addScaledVector(off, (min - d) / d);
      this.torsoTouch[i] = this.torsoNormals[i].copy(off).divideScalar(d);
    }
  }

  /** Pushes point `i` out of the ground and the boxes, noting what it touches. */
  private collide(i: number) {
    const p = this.p[i], r = RADIUS[i];
    if (p.y < r) {
      p.y = r;
      this.touch[i] = this.normals[i].set(0, 1, 0);
    }
    for (const b of this.boxes) {
      const x0 = b.min[0] - r, x1 = b.max[0] + r;
      const y0 = b.min[1] - r, y1 = b.max[1] + r;
      const z0 = b.min[2] - r, z1 = b.max[2] + r;
      if (p.x <= x0 || p.x >= x1 || p.y <= y0 || p.y >= y1 || p.z <= z0 || p.z >= z1) continue;
      // Out through the face it came in by (where it was outside a step ago), so that nothing
      // is pushed through to the far side of a thin wall; else through the nearest face
      // (a point left exactly on a face can round to a hair inside it, hence the tolerance)
      const q = this.q[i], e = 1e-6;
      const faces = [
        [p.x - x0, -1, 0, 0, q.x <= x0 + e], [x1 - p.x, 1, 0, 0, q.x >= x1 - e],
        [p.y - y0, 0, -1, 0, q.y <= y0 + e], [y1 - p.y, 0, 1, 0, q.y >= y1 - e],
        [p.z - z0, 0, 0, -1, q.z <= z0 + e], [z1 - p.z, 0, 0, 1, q.z >= z1 - e],
      ] as const;
      const entered = faces.some((f) => f[4]);
      let best: (typeof faces)[number] | null = null;
      for (const f of faces) if ((!entered || f[4]) && (!best || f[0] < best[0])) best = f;
      const [depth, nx, ny, nz] = best!;
      p.x += nx * depth;
      p.y += ny * depth;
      p.z += nz * depth;
      this.touch[i] = this.normals[i].set(nx, ny, nz);
    }
  }
}
