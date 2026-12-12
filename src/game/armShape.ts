// The arm, shoulder to wrist, and the sleeve over it: shared by the first-person arms (viewParts.ts)
// and the soldiers (Soldier.ts).
//
// Real arms are not tubes. The shape is a loft of cross-sections down the arm, each with its own
// width and depth (radii in 8 directions), measured for an average male soldier (ANSUR II scale:
// upper arm 31 cm and forearm 26 cm joint to joint, the forearm 287 mm round at its fullest and
// the wrist 176 mm, 65 × 48 mm). It gives the deltoid's cap, the dip where it inserts, the biceps in
// front and the triceps behind, the bony elbow (wider than deep), the full top of the forearm on
// the thumb side, and a flat wrist with a bone at each side.
//
// It is posed by three joints and the way the palm faces: the cross-sections are rigid rings,
// blended across the elbow (so the bend folds the arm instead of kinking a tube), and the
// forearm's twist is spread from the elbow to the wrist, as a rig's twist bones do, so turning the
// hand doesn't wring the wrist.
//
// The sleeve is the same loft, looser and rounder (cloth bridges the hollows), creased in the crook
// of the elbow as it bends, stacked above the cuff, and closed round the glove's cuff.
import * as THREE from 'three';

/** Joint to joint (m) at the arm's own scale: shoulder to elbow, elbow to wrist. */
export const UPPER = 0.31;
export const FORE = 0.26;
/** The wrist joint, along the arm (m from the shoulder joint). */
export const WRIST_S = UPPER + FORE;
/** Where the sleeve ends (just past the wrist joint, over the glove's cuff), and its cuff's band. */
export const SLEEVE_END = 0.58;
export const CUFF_BAND: readonly [number, number] = [0.546, SLEEVE_END];
/** Where the loft starts: the top of the shoulder (it closes there). */
export const SHOULDER_TOP = -0.052;

/**
 * Cross-sections down the arm: s (m from the shoulder joint) and radii (mm) in 8 directions, from
 * the front (anterior) round by the outside (lateral): front, front-outer, outer, back-outer,
 * back, back-inner, inner, front-inner. The arm is as it hangs with the palm forward.
 */
export const BARE: readonly (readonly [number, readonly number[]])[] = [
  [-0.052, [5, 5, 5, 5, 5, 5, 5, 5]],
  [-0.044, [28, 32, 34, 32, 28, 24, 22, 24]],
  [-0.028, [44, 50, 53, 50, 45, 38, 34, 38]],
  [0.0, [54, 60, 62, 59, 54, 48, 44, 48]], // the deltoid at its widest
  [0.05, [55, 59, 60, 58, 55, 49, 45, 50]],
  [0.1, [55, 53, 49, 53, 57, 49, 45, 51]], // the deltoid's insertion: a dip on the outside
  [0.15, [60, 51, 46, 51, 55, 49, 45, 53]], // the biceps' belly in front, the triceps behind
  [0.2, [57, 48, 44, 49, 52, 47, 43, 50]],
  [0.25, [47, 44, 43, 45, 47, 44, 43, 45]],
  [0.285, [39, 42, 44, 42, 42, 42, 45, 40]], // the epicondyles: wider than deep
  [0.31, [37, 41, 44, 41, 42, 41, 46, 39]], // the elbow: a hollow in front, bones at the sides and back
  [0.335, [43, 52, 48, 43, 41, 42, 46, 45]], // the forearm's muscles: brachioradialis front-outer
  [0.37, [46, 56, 50, 43, 39, 42, 47, 47]], // the forearm at its fullest
  [0.42, [43, 50, 45, 39, 35, 38, 43, 44]],
  [0.47, [37, 40, 37, 32, 29, 31, 36, 36]], // muscle gives way to tendon
  [0.52, [28, 31, 32, 28, 24, 26, 30, 28]],
  [0.555, [25, 29, 33, 28, 23, 27, 32, 27]], // the wrist: flat, the styloid bones at the sides
  [0.566, [23, 26, 29, 25, 21, 24, 28, 24]], // into the glove's cuff
  [0.574, [5, 5, 5, 5, 5, 5, 5, 5]],
];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hump = (a: number, b: number, s: number) => smooth(a, a + (b - a) * 0.3, s) * (1 - smooth(b - (b - a) * 0.3, b, s));

/** Catmull-Rom through four values at t (0..1 between the middle two). */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

/** The 8 radii (mm) at s, smooth down the arm (kept within 1.5 mm of the stations either side). */
export function radiiAt(s: number, out: number[] = new Array(8)): number[] {
  let i = 0;
  while (i < BARE.length - 2 && BARE[i + 1][0] < s) i++;
  const [s1, r1] = BARE[i], [s2, r2] = BARE[i + 1];
  const r0 = BARE[Math.max(0, i - 1)][1], r3 = BARE[Math.min(BARE.length - 1, i + 2)][1];
  const t = Math.min(1, Math.max(0, (s - s1) / (s2 - s1)));
  for (let k = 0; k < 8; k++) {
    const v = cr(r0[k], r1[k], r2[k], r3[k], t);
    out[k] = Math.max(Math.min(r1[k], r2[k]) - 1.5, Math.min(Math.max(r1[k], r2[k]) + 1.5, v));
  }
  return out;
}

/** The radius (mm) at angle a round the arm (0 the front, rising towards the outside), smooth through the 8. */
export function around(r: readonly number[], a: number): number {
  const f = ((a / (Math.PI * 2)) * 8 + 32) % 8;
  const i = Math.floor(f);
  return cr(r[(i + 7) % 8], r[i], r[(i + 1) % 8], r[(i + 2) % 8], f - i);
}

/** A surface's radius (mm) at s and angle a, given the arm's radii there and how far the elbow is bent (rad). */
export type RadiusFn = (s: number, a: number, r: readonly number[], bend: number) => number;

/** The arm itself. */
export const bareRadius: RadiusFn = (_s, a, r) => around(r, a);

/** Cloth: looser than the arm and rounder (it bridges the hollows), with slack (mm) by place. */
function clothBase(s: number, a: number, r: readonly number[]) {
  let mean = 0;
  for (const v of r) mean += v / 8;
  const slack = s < UPPER - 0.02 ? 12 : s < UPPER + 0.06 ? 10 : 8;
  return 0.6 * around(r, a) + 0.4 * mean + slack;
}

/** The sleeve down to the wrist, its cuff closed round the glove's, creased where cloth bunches. */
export const sleeveRadius: RadiusFn = (s, a, r, bend) => {
  let rad = clothBase(s, a, r);
  // the cuff: round, and closed round the glove's cuff
  const cuff = smooth(0.51, 0.55, s);
  rad = rad * (1 - cuff) + Math.max(36, rad * 0.5 + 18) * cuff;
  // cloth stacked above the cuff, in diagonal ridges
  rad += 2.6 * hump(0.45, 0.545, s) * Math.sin(((s - 0.43) / 0.021) * Math.PI * 2 + 1.4 * Math.sin(a + 0.6));
  // creases in the crook of the elbow, deeper as it bends (the back of the elbow is pulled smooth)
  const k = Math.min(1, bend / (Math.PI / 2));
  const front = Math.max(0, Math.cos(a)) ** 1.5;
  rad += 4.2 * k * front * hump(0.245, 0.39, s) * Math.sin(((s - 0.245) / 0.019) * Math.PI * 2 + 2.2 * Math.cos(a));
  // a gentle drape on the upper arm
  rad += 1.1 * hump(0.02, 0.26, s) * Math.sin(((s - 0.02) / 0.06) * Math.PI * 2 + 3 * Math.sin(a * 2 + 1));
  return rad;
};

/** The cuff's band: a firmer ring of cloth over the sleeve's end. */
export const cuffRadius: RadiusFn = (s, a, r) => sleeveRadius(s, a, r, 0) + 1.5 + 0.6 * Math.sin(a * 6);

/** A band round the sleeve (the soldiers' armband): `lift` mm over it. */
export const bandRadius = (lift: number): RadiusFn => (s, a, r) => clothBase(s, a, r) + lift;

const tmp = new THREE.Vector3();
const fA = new THREE.Vector3(), fB = new THREE.Vector3(), fC = new THREE.Vector3();
const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qC = new THREE.Quaternion();
const xA = new THREE.Vector3(), xB = new THREE.Vector3(), yC = new THREE.Vector3();
const mBasis = new THREE.Matrix4();

/** v without its part along axis `t` (unit), normalised; `fallback` if too little is left. */
function across(v: THREE.Vector3, t: THREE.Vector3, out: THREE.Vector3, fallback?: THREE.Vector3) {
  out.copy(v).addScaledVector(t, -v.dot(t));
  const l = out.length();
  if (l < 0.08 && fallback) return across(fallback, t, out);
  return l > 1e-9 ? out.divideScalar(l) : out.set(1, 0, 0).addScaledVector(t, -t.x).normalize();
}

/** The rotation whose frame runs down the arm along `t` with its front towards `front` (unit, square to t). */
function frameOf(t: THREE.Vector3, front: THREE.Vector3, out: THREE.Quaternion) {
  const y = tmp.copy(t).negate(); // the frame's y runs up the arm
  const x = new THREE.Vector3().crossVectors(y, front);
  return out.setFromRotationMatrix(mBasis.makeBasis(x, y, front));
}

/** The joints that pose an arm (all in one space). */
export interface ArmJoints {
  shoulder: THREE.Vector3;
  elbow: THREE.Vector3;
  wrist: THREE.Vector3;
  /** Which way the palm faces at the wrist (unit). */
  palm: THREE.Vector3;
  /** 1: a right arm, -1: a left arm. */
  side: 1 | -1;
}

/** Where the cross-sections turn from the upper arm's to the forearm's (m from the shoulder joint). */
const ELBOW_BLEND: readonly [number, number] = [UPPER - 0.04, UPPER + 0.035];

/** An arm posed by its joints: where its axis runs and how its cross-section is turned at each s. */
export class ArmRig {
  side: 1 | -1 = 1;
  /** How far the elbow is bent (rad, 0 straight). */
  bend = 0;
  private S = new THREE.Vector3();
  private E = new THREE.Vector3();
  private tU = new THREE.Vector3();
  private tF = new THREE.Vector3();
  private lenU = UPPER;
  private lenF = FORE;
  private qU = new THREE.Quaternion();
  private qE = new THREE.Quaternion();
  private qW = new THREE.Quaternion();
  private qF = new THREE.Quaternion();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  set(j: ArmJoints) {
    this.side = j.side;
    this.S.copy(j.shoulder);
    this.E.copy(j.elbow);
    this.tU.subVectors(j.elbow, j.shoulder);
    this.lenU = Math.max(1e-4, this.tU.length());
    this.tU.divideScalar(this.lenU);
    this.tF.subVectors(j.wrist, j.elbow);
    this.lenF = Math.max(1e-4, this.tF.length());
    this.tF.divideScalar(this.lenF);
    this.bend = Math.acos(Math.min(1, Math.max(-1, this.tU.dot(this.tF))));
    // The upper arm's front faces the way the forearm swings (the palm's way when it's straight);
    // the forearm's front at the elbow faces the upper arm; at the wrist, the palm's way
    const palmUp = across(j.palm, this.tU, this.b);
    const frontU = across(this.tF, this.tU, this.a, palmUp);
    frameOf(this.tU, frontU, this.qU);
    const frontE = across(this.b.copy(this.tU).negate(), this.tF, this.a, frontU);
    frameOf(this.tF, frontE, this.qE);
    const frontW = across(j.palm, this.tF, this.a, frontE);
    frameOf(this.tF, frontW, this.qW);
  }

  /** The arm's axis at s (`c`) and its cross-section's turn (`q`: from a frame with y up the arm and z to the front). */
  frame(s: number, c: THREE.Vector3, q: THREE.Quaternion) {
    const w = smooth(ELBOW_BLEND[0], ELBOW_BLEND[1], s); // the elbow's blend, upper arm to forearm
    const u = Math.min(1, Math.max(0, (s - UPPER) / FORE)); // the twist, spread down the forearm
    this.qF.slerpQuaternions(this.qE, this.qW, u);
    q.slerpQuaternions(this.qU, this.qF, w);
    c.copy(this.S).addScaledVector(this.tU, (s / UPPER) * this.lenU);
    tmp.copy(this.E).addScaledVector(this.tF, ((s - UPPER) / FORE) * this.lenF);
    c.lerp(tmp, w);
  }

  /**
   * How the surface moves down the arm at s, to keep the crook from folding: across the elbow the
   * rings turn faster than they move, and a point far enough toward the inside of the bend moves
   * back up the arm, turning the surface inside out. A point at `rad` out along the ring's own
   * (x, z) direction (dx, dz) moves down the arm at `out[0] + rad (dx out[1] + dz out[2])` per metre
   * of s (numerically, from the frames either side).
   */
  fold(s: number, out: number[]) {
    const h = 0.001;
    if (s <= ELBOW_BLEND[0] - h || s >= ELBOW_BLEND[1] + h) return false;
    this.frame(s - h, fA, qA);
    this.frame(s + h, fB, qB);
    this.frame(s, fC, qC);
    yC.set(0, -1, 0).applyQuaternion(qC); // down the arm (a frame's y runs up it)
    out[0] = fB.sub(fA).dot(yC) / (2 * h);
    xA.set(1, 0, 0).applyQuaternion(qA);
    xB.set(1, 0, 0).applyQuaternion(qB);
    out[1] = xB.sub(xA).dot(yC) / (2 * h);
    xA.set(0, 0, 1).applyQuaternion(qA);
    xB.set(0, 0, 1).applyQuaternion(qB);
    out[2] = xB.sub(xA).dot(yC) / (2 * h);
    return true;
  }
}


/** Where the surface's seam (where the camouflage meets itself) runs: down the inside of the arm. */
const SEAM = Math.PI * 1.5;

/**
 * One lofted surface of the arm from s0 to s1: a ring every `step` metres, `seg` round, closed at
 * either end if asked. `girth` scales it across (the soldiers' bulkier build). Positions are in the
 * rig's space; UVs in metres (round the arm, and down it) for the cloth's tiled maps.
 */
export class ArmLoft {
  readonly geo = new THREE.BufferGeometry();
  private ss: number[] = [];
  private r: number[] = new Array(8);
  private c = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private p = new THREE.Vector3();
  private f = [0, 0, 0];

  constructor(
    readonly s0: number,
    readonly s1: number,
    step: number,
    readonly seg: number,
    private radius: RadiusFn,
    private opts: { cap0?: boolean; cap1?: boolean; girth?: number } = {},
  ) {
    const n = Math.max(1, Math.ceil((s1 - s0) / step));
    for (let i = 0; i <= n; i++) this.ss.push(s0 + ((s1 - s0) * i) / n);
    const rings = this.ss.length, row = seg + 1, verts = rings * row + 2;
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(verts * 2), 2));
    const idx: number[] = [];
    for (let i = 0; i < rings - 1; i++)
      for (let j = 0; j < seg; j++) {
        const a = i * row + j, b = a + row;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    const c0 = rings * row, c1 = c0 + 1;
    if (opts.cap0) for (let j = 0; j < seg; j++) idx.push(c0, j + 1, j);
    if (opts.cap1) for (let j = 0; j < seg; j++) { const a = (rings - 1) * row + j; idx.push(c1, a, a + 1); }
    this.geo.setIndex(idx);
  }

  /** How many triangles it has. */
  get triangles() {
    return (this.geo.index?.count ?? 0) / 3;
  }

  /** Lays the surface out for the rig's pose. */
  update(rig: ArmRig) {
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const uv = this.geo.attributes.uv as THREE.BufferAttribute;
    const { seg } = this, row = seg + 1, girth = this.opts.girth ?? 1, side = rig.side;
    const { c, q, v, p } = this;
    this.ss.forEach((s, i) => {
      rig.frame(s, c, q);
      radiiAt(s, this.r);
      const folds = rig.fold(s, this.f);
      let arc = 0;
      for (let j = 0; j <= seg; j++) {
        const a = SEAM + (j / seg) * Math.PI * 2;
        let rad = (this.radius(s, a, this.r, rig.bend) / 1000) * girth;
        if (folds) {
          // the crook's flesh is squeezed short of folding back (keeping a quarter of the axis's pace), as a real one is
          const f = this.f, back = -(-side * Math.sin(a) * f[1] + Math.cos(a) * f[2]);
          if (back > 0 && f[0] - rad * back < 0.25 * f[0]) rad = Math.max(0, (0.75 * f[0]) / back);
        }
        // the frame's x is the right arm's inside and the left arm's outside; z the front
        v.set(-side * Math.sin(a) * rad, 0, Math.cos(a) * rad).applyQuaternion(q).add(c);
        if (j > 0) arc += v.distanceTo(p);
        p.copy(v);
        pos.setXYZ(i * row + j, v.x, v.y, v.z);
        uv.setXY(i * row + j, arc, -s);
      }
    });
    const rings = this.ss.length;
    rig.frame(this.s0, c, q);
    pos.setXYZ(rings * row, c.x, c.y, c.z);
    rig.frame(this.s1, c, q);
    pos.setXYZ(rings * row + 1, c.x, c.y, c.z);
    pos.needsUpdate = uv.needsUpdate = true;
    if (side < 0) this.flipWinding();
    this.geo.computeVertexNormals();
    // the seam's two columns share a place: give them one normal, so the seam doesn't show
    const nor = this.geo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < rings; i++) {
      const a = i * row, b = a + seg;
      v.set(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
      nor.setXYZ(a, v.x, v.y, v.z);
      nor.setXYZ(b, v.x, v.y, v.z);
    }
    this.geo.computeBoundingSphere();
  }

  /** A left arm is the right one mirrored, which turns its faces inside out: put them back once. */
  private flipped = false;
  private flipWinding() {
    if (this.flipped) return;
    this.flipped = true;
    const idx = this.geo.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, b);
    }
    idx.needsUpdate = true;
  }
}

/** A posed hand's palm direction (its skeleton's Z faces out of the back of the hand). */
export function palmOf(skeleton: { Z: readonly [number, number, number] | number[] }): THREE.Vector3 {
  return new THREE.Vector3(-skeleton.Z[0], -skeleton.Z[1], -skeleton.Z[2]);
}

