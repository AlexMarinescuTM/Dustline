// The soldiers' heads, built in the head's own space (origin at the middle of the head, the face
// towards -z, +x to the soldier's right, metres): a sculpted skull and face (brow ridge, eye
// sockets, cheekbones, nose, lips, chin and jaw line) with eyes, eyelids, eyebrows and lips,
// short hair, facial hair, and a high-cut helmet (side rails, a night-vision mount, the team band,
// a chin strap) with a comms headset or bare ears. What each soldier looks like comes from its
// name (headLook), so it is the same on every screen.
import * as THREE from 'three';
import { rbox } from './gunParts';
import type { PartBuilder, V3 } from './parts';

export interface HeadLook {
  glasses: boolean; // wraparound shooting glasses
  facialHair: 0 | 1 | 2 | 3; // clean-shaven, stubble, a short beard, a full beard
  headset: boolean; // a comms headset over the ears (else the ears show)
  hair: number; // hair colour
}

export interface HeadMaterials {
  skin: THREE.Material;
  lips: THREE.Material;
  eyeWhite: THREE.Material;
  iris: THREE.Material;
  hair: THREE.Material;
  stubble: THREE.Material; // skin with a shadow of beard
  helmet: THREE.Material; // the helmet's cover
  gear: THREE.Material; // velcro patches, the headset's band
  dark: THREE.Material; // rails, mount, straps, frames
  band: THREE.Material; // the team colour
  lens: THREE.Material;
  headset: THREE.Material;
}

const HAIR_COLOURS = [0x15110e, 0x251a12, 0x3a291b, 0x58402a, 0x77593a];

/** A soldier's look from its name's hash; `skin`: its skin tone (0 lightest .. 4 darkest). */
export function headLook(hash: number, skin: number): HeadLook {
  const h = Math.imul(hash ^ 0x5bd1e995, 0x2c1b3c6d) >>> 0; // other bits than the skin tone's
  const beard = h % 100;
  return {
    glasses: (h >>> 7) % 100 < 45,
    facialHair: beard < 30 ? 0 : beard < 55 ? 1 : beard < 80 ? 2 : 3,
    headset: (h >>> 14) % 100 < 70,
    hair: skin >= 3 ? HAIR_COLOURS[(h >>> 21) % 2] : HAIR_COLOURS[(h >>> 21) % HAIR_COLOURS.length],
  };
}

// ---- The skull and face ---------------------------------------------------------------------

type Keys = readonly (readonly [number, number])[];

/** A smooth curve through key points [x, value] (Catmull-Rom), flat past the ends. */
function curve(keys: Keys, x: number) {
  const n = keys.length;
  if (x <= keys[0][0]) return keys[0][1];
  if (x >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0;
  while (x > keys[i + 1][0]) i++;
  const slope = (a: number, b: number) => (keys[b][1] - keys[a][1]) / (keys[b][0] - keys[a][0]);
  const m0 = i > 0 ? slope(i - 1, i + 1) : slope(i, i + 1);
  const m1 = i + 2 < n ? slope(i, i + 2) : slope(i, i + 1);
  const [x0, y0] = keys[i], [x1, y1] = keys[i + 1];
  const h = x1 - x0, t = (x - x0) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
}
const gauss = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const HALF_PI = Math.PI / 2;
// The head's size: half its width, how far the face and the back of the skull reach from the
// middle, and how far up to the crown and down to the chin. A real head is about 15 cm wide,
// 20 cm from front to back and 24 cm from chin to crown.
const W0 = 0.077, F0 = 0.098, B0 = 0.1, UP0 = 0.118, DOWN0 = 0.112;
// Its shape, by elevation (radians, + up): multipliers of W0, F0 and B0 on an egg. The jaw is
// narrower than the skull, the face comes forwards to the chin, the skull's back tucks into the neck.
const WIDTH: Keys = [[-HALF_PI, 1.5], [-1.3, 1.38], [-1.0, 1.1], [-0.7, 1.0], [-0.4, 0.96], [-0.1, 1], [HALF_PI, 1]];
const FRONT: Keys = [[-HALF_PI, 1.7], [-1.3, 1.65], [-1.1, 1.55], [-0.9, 1.41], [-0.7, 1.17], [-0.4, 1.02], [0, 1], [0.3, 1], [0.6, 1.06], [1.0, 1.17], [1.3, 1.3], [HALF_PI, 1.3]];
const BACK: Keys = [[-HALF_PI, 0.55], [-1.2, 0.55], [-0.9, 0.56], [-0.6, 0.67], [-0.3, 0.89], [0, 1], [0.3, 1.1], [0.7, 1.11], [1.1, 1.1], [HALF_PI, 1.1]];
// The nose's profile: how far it stands out of the face, by height
const NOSE: Keys = [[-0.045, 0], [-0.038, 0.008], [-0.031, 0.02], [-0.025, 0.022], [-0.012, 0.016], [0.004, 0.009], [0.02, 0.004], [0.032, 0]];
const EYE_Y = 0.011; // the eyes' height
const EYE_U = 0.34; // ...and how far round the face (radians)

/** How far the face's features stand out (+) or sink in (-) at azimuth `u` (0 ahead, + right), height `y`. */
function faceDetail(u: number, y: number) {
  const au = Math.abs(u);
  if (au > 1.7) return 0;
  let d = curve(NOSE, y) * gauss(u, 0.09 + 0.06 * smooth(0.0, -0.035, y)); // wider at its base
  d += 0.006 * gauss(au - 0.15, 0.06) * gauss(y + 0.032, 0.006); // nostril wings
  d -= 0.002 * gauss(u, 0.1) * gauss(y + 0.043, 0.004); // the groove above the lip
  d -= 0.008 * gauss(au - EYE_U, 0.14) * gauss(y - EYE_Y, 0.013); // eye sockets
  d += 0.004 * gauss(u, 0.55) * gauss(y - 0.031, 0.008); // brow ridge
  d += 0.006 * gauss(au - 0.62, 0.25) * gauss(y + 0.012, 0.018); // cheekbones
  d -= 0.0025 * gauss(au - 0.62, 0.2) * gauss(y + 0.045, 0.014); // the hollows under them
  d += 0.004 * gauss(u, 0.2) * gauss(y + 0.047, 0.0055); // upper lip
  d -= 0.0045 * gauss(u, 0.24) * gauss(y + 0.052, 0.003); // the line of the mouth
  d += 0.0038 * gauss(u, 0.17) * gauss(y + 0.058, 0.0055); // lower lip
  d -= 0.003 * gauss(u, 0.15) * gauss(y + 0.068, 0.004); // the fold under it
  d += 0.006 * gauss(u, 0.28) * gauss(y + 0.088, 0.012); // chin
  d -= 0.004 * gauss(au - 1.0, 0.25) * gauss(y - 0.04, 0.02); // temples
  return d;
}

const heightAt = (v: number) => Math.sin(v) * (v >= 0 ? UP0 : DOWN0);
const elevationAt = (y: number) => Math.asin(Math.max(-1, Math.min(1, y / (y >= 0 ? UP0 : DOWN0))));

/** The head's surface at azimuth `u` and elevation `v`; `detail`: with the face's features. */
function headPoint(u: number, v: number, out: THREE.Vector3, detail = true) {
  const cv = Math.cos(v);
  const y = heightAt(v);
  const s = Math.sin(u), c = Math.cos(u);
  // A cross-section a little squarer at the front (the face) than at the back
  const n = c >= 0 ? 2.4 : 2;
  const sp = (a: number) => Math.sign(a) * Math.pow(Math.abs(a), 2 / n);
  let x = W0 * cv * curve(WIDTH, v) * sp(s);
  let z = -(c >= 0 ? F0 * curve(FRONT, v) : B0 * curve(BACK, v)) * cv * sp(c);
  if (detail) {
    const d = faceDetail(u, y);
    x += s * d;
    z -= c * d;
  }
  return out.set(x, y, z);
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
/** The outward normal of the head's surface at (u, v). */
function headNormal(u: number, v: number, out: THREE.Vector3) {
  const e = 1e-3;
  headPoint(u + e, v, _a).sub(headPoint(u - e, v, _c));
  headPoint(u, v + e, _b).sub(headPoint(u, v - e, _c));
  return out.crossVectors(_b, _a).normalize(); // d/dv (up) × d/du (to the right): outwards
}

/** A point on the head at azimuth `u` and height `y`, `off` metres out from its surface. */
function onHead(u: number, y: number, off: number): V3 {
  const v = elevationAt(y);
  const p = headPoint(u, v, new THREE.Vector3());
  p.addScaledVector(headNormal(u, v, new THREE.Vector3()), off);
  return [p.x, p.y, p.z];
}

// The grid the head is built on: more columns round the face and more rows across it
const COLS = 44;
const ROWS = 50;
const columnU = (j: number) => {
  const s = (j / COLS) * 2 - 1;
  return Math.PI * (0.55 * s + 0.45 * s * s * s);
};
const rowV = (i: number) => {
  const t = (i / ROWS) * 2 - 1;
  return HALF_PI * (0.6 * t + 0.4 * t * t * t);
};

interface Grid {
  pos: Float32Array;
  index: number[];
  u: Float32Array; // each vertex's azimuth and height
  y: Float32Array;
}

/** The skin: rings of COLS vertices between a pole under the chin and one at the crown. */
function headGrid(): Grid {
  const count = (ROWS - 1) * COLS + 2;
  const pos = new Float32Array(count * 3), us = new Float32Array(count), ys = new Float32Array(count);
  const p = new THREE.Vector3();
  const put = (k: number, u: number, v: number) => {
    headPoint(u, v, p);
    pos.set([p.x, p.y, p.z], k * 3);
    us[k] = u;
    ys[k] = p.y;
  };
  for (let i = 1; i < ROWS; i++) for (let j = 0; j < COLS; j++) put((i - 1) * COLS + j, columnU(j), rowV(i));
  const bottom = (ROWS - 1) * COLS, top = bottom + 1;
  put(bottom, 0, -HALF_PI);
  put(top, 0, HALF_PI);
  const at = (i: number, j: number) => (i - 1) * COLS + (j % COLS);
  const index: number[] = [];
  for (let j = 0; j < COLS; j++) {
    // Counter-clockwise seen from outside (+u runs to the soldier's right, which is the viewer's left)
    index.push(bottom, at(1, j), at(1, j + 1));
    for (let i = 1; i < ROWS - 1; i++) index.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
    index.push(at(ROWS - 1, j), top, at(ROWS - 1, j + 1));
  }
  return { pos, index, u: us, y: ys };
}

function toGeometry(pos: Float32Array, index: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3)); // a copy: PartBuilder moves it in place
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * A layer over the skin (hair, beard, lips, eyebrows): `thick(u, y)` metres thick where it grows.
 * Only the triangles where it grows are kept.
 */
function layer(skin: Grid, normals: THREE.BufferAttribute, thick: (u: number, y: number) => number) {
  const n = skin.u.length;
  const t = new Float32Array(n);
  for (let k = 0; k < n; k++) t[k] = thick(skin.u[k], skin.y[k]);
  const map = new Int32Array(n).fill(-1);
  const pos: number[] = [];
  const index: number[] = [];
  const vert = (k: number) => {
    if (map[k] < 0) {
      const off = t[k] > 1e-5 ? t[k] : -0.002; // where it doesn't grow it tucks under the skin
      map[k] = pos.length / 3;
      pos.push(skin.pos[k * 3] + normals.getX(k) * off, skin.pos[k * 3 + 1] + normals.getY(k) * off, skin.pos[k * 3 + 2] + normals.getZ(k) * off);
    }
    return map[k];
  };
  for (let i = 0; i < skin.index.length; i += 3) {
    const a = skin.index[i], b = skin.index[i + 1], c = skin.index[i + 2];
    if (t[a] > 1e-5 || t[b] > 1e-5 || t[c] > 1e-5) index.push(vert(a), vert(b), vert(c));
  }
  return index.length ? toGeometry(new Float32Array(pos), index) : null;
}

/** Where a beard grows: the jaw, the cheeks below the cheekbones, the chin and above the lip, not on the lips. */
function beardMask(u: number, y: number) {
  const au = Math.abs(u);
  const edge = curve([[0, -0.04], [0.3, -0.046], [0.6, -0.026], [1.0, -0.006], [1.35, 0.014], [1.55, 0.02]], au);
  let m = smooth(edge + 0.004, edge - 0.004, y) * smooth(1.65, 1.45, au);
  m = Math.max(m, gauss(u, 0.3) * smooth(-0.032, -0.036, y) * smooth(-0.046, -0.042, y)); // moustache
  m *= 1 - Math.min(1, 1.6 * gauss(u, 0.24) * gauss(y + 0.052, 0.0095)); // the lips stay bare
  return m;
}

/** Where short hair shows: the back and sides of the head above the neck, and the sideburns. */
function hairMask(u: number, y: number) {
  const au = Math.abs(u);
  const low = curve([[1.2, 0.0], [1.4, -0.006], [1.75, 0.005], [2.2, -0.04], [Math.PI, -0.062]], au); // the hairline at the nape
  return smooth(1.18, 1.3, au) * smooth(low - 0.004, low + 0.004, y) * smooth(0.112, 0.1, y);
}

// ---- The helmet -----------------------------------------------------------------------------

// A shell clear of the skull by about 2 cm, its centre a little above and behind the head's
const HC_Y = 0.012, HC_Z = 0.008, H_RX = 0.1, H_RY = 0.125, H_FRONT = 0.113, H_BACK = 0.118;
// The rim's height by azimuth: low over the brow, cut high over the ears, down over the back
const RIM: Keys = [[0, 0.048], [0.8, 0.046], [1.25, 0.04], [1.6, 0.042], [2.1, 0.005], [2.6, -0.025], [Math.PI, -0.03]];
const rimTheta = (u: number) => Math.acos(Math.max(-0.95, Math.min(0.95, (curve(RIM, Math.abs(u)) - HC_Y) / H_RY)));

/** A point on the helmet's shell: polar angle `th` from the top, azimuth `u`, `off` metres out. */
function shellPoint(u: number, th: number, off: number, out: THREE.Vector3) {
  const c = Math.cos(u);
  const rz = c >= 0 ? H_FRONT : H_BACK;
  return out.set((H_RX + off) * Math.sin(th) * Math.sin(u), HC_Y + (H_RY + off) * Math.cos(th), HC_Z - (rz + off) * Math.sin(th) * c);
}

/**
 * A patch of the shell: azimuths `u0`..`u1`, polar angles from `th0(u)` to `th1(u)`, `off` out
 * from it. `closed`: all the way round.
 */
function shellPatch(u0: number, u1: number, th0: (u: number) => number, th1: (u: number) => number, off: number, cols: number, rows: number, closed = false) {
  const n = closed ? cols : cols + 1;
  const pos = new Float32Array(n * (rows + 1) * 3);
  const p = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    const u = u0 + ((u1 - u0) * j) / cols;
    for (let i = 0; i <= rows; i++) {
      const th = th0(u) + ((th1(u) - th0(u)) * i) / rows;
      shellPoint(u, th, off, p);
      pos.set([p.x, p.y, p.z], (j * (rows + 1) + i) * 3);
    }
  }
  const at = (j: number, i: number) => (j % n) * (rows + 1) + i;
  const index: number[] = [];
  for (let j = 0; j < cols; j++) {
    for (let i = 0; i < rows; i++) index.push(at(j, i), at(j + 1, i + 1), at(j, i + 1), at(j, i), at(j + 1, i), at(j + 1, i + 1));
  }
  return toGeometry(pos, index);
}

// ---- Putting it together --------------------------------------------------------------------

/** Adds a head to `b`, centred at `c` (in the builder's space), dressed as `look` says. */
export function addHead(b: PartBuilder, m: HeadMaterials, look: HeadLook, c: V3) {
  const at = (p: V3): V3 => [c[0] + p[0], c[1] + p[1], c[2] + p[2]];
  const skin = headGrid();
  const skinGeo = toGeometry(skin.pos, skin.index);
  const normals = (skinGeo.getAttribute('normal') as THREE.BufferAttribute).clone(); // before it is moved into place
  b.add(skinGeo, m.skin, c);
  const grow = (mat: THREE.Material, thick: (u: number, y: number) => number) => {
    const g = layer(skin, normals, thick);
    if (g) b.add(g, mat, c);
  };
  // Lips, eyebrows, short hair, facial hair
  grow(m.lips, (u, y) => 0.0007 * Math.min(1, 1.4 * gauss(u, 0.2) * (gauss(y + 0.047, 0.0042) + gauss(y + 0.058, 0.0042))) - 0.0002);
  grow(m.hair, (u, y) => 0.0025 * gauss(Math.abs(u) - 0.33, 0.13) * smooth(0.0205, 0.0235, y) * smooth(0.032, 0.029, y) - 0.0003);
  grow(m.hair, (u, y) => 0.003 * hairMask(u, y) - 0.0002);
  // Facial hair. Even a clean shave leaves a faint shadow: the stubble layer, barely raised, in a
  // colour close to the skin's (Soldier picks it)
  const thick = [0.0005, 0.0009, 0.0035, 0.0065][look.facialHair];
  grow(look.facialHair < 2 ? m.stubble : m.hair, (u, y) => thick * beardMask(u, y) - 0.0002);

  // Eyes: eyeballs set into the sockets, dark irises looking ahead, and the lids, which leave
  // only an almond of the eye showing
  const ev = elevationAt(EYE_Y);
  for (const side of [-1, 1]) {
    const u = side * EYE_U;
    const surface = headPoint(u, ev, new THREE.Vector3());
    const eye = surface.clone().add(new THREE.Vector3(-Math.sin(u), 0, Math.cos(u)).multiplyScalar(0.0082));
    const e: V3 = [eye.x, eye.y, eye.z];
    b.add(new THREE.SphereGeometry(0.0115, 10, 8), m.eyeWhite, at(e));
    b.add(new THREE.SphereGeometry(0.0066, 8, 6), m.iris, at([e[0] + side * 0.0012, e[1] - 0.0005, e[2] - 0.0097]), [0, 0, 0], [1, 1, 0.45]);
    b.add(new THREE.SphereGeometry(0.0124, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.46), m.skin, at(e), [-0.62, 0, 0]); // upper lid
    b.add(new THREE.SphereGeometry(0.0121, 10, 5, 0, Math.PI * 2, Math.PI * 0.6, Math.PI * 0.4), m.skin, at(e), [0.42, 0, 0]); // lower lid
  }

  // Helmet: the shell, its rim, the team band, side rails, a night-vision mount, velcro patches
  b.add(shellPatch(-Math.PI, Math.PI, () => 0, rimTheta, 0, 44, 12, true), m.helmet, c);
  const rim: THREE.Vector3[] = [];
  for (let j = 0; j < 48; j++) {
    const u = -Math.PI + (j / 48) * Math.PI * 2;
    rim.push(shellPoint(u, rimTheta(u), -0.001, new THREE.Vector3()));
  }
  b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 48, 0.0055, 6, true), m.helmet, c);
  b.add(shellPatch(-Math.PI, Math.PI, () => 0.98, () => 1.1, 0.0022, 44, 2, true), m.band, c);
  for (const side of [-1, 1]) {
    const [u0, u1] = side > 0 ? [0.75, 2.05] : [-2.05, -0.75];
    b.add(shellPatch(u0, u1, (u) => rimTheta(u) - 0.15, (u) => rimTheta(u) - 0.07, 0.004, 12, 1), m.dark, c);
  }
  b.add(rbox(0.042, 0.03, 0.014, 0.004), m.dark, at([0, 0.1, -0.074]), [0.82, 0, 0]); // night-vision mount
  b.add(rbox(0.012, 0.012, 0.016, 0.003), m.dark, at([0, 0.094, -0.084]), [0.82, 0, 0]);
  b.add(rbox(0.054, 0.034, 0.005, 0.002), m.gear, at([0, 0.1, 0.095]), [-0.82, 0, 0]); // velcro on the back
  b.add(rbox(0.046, 0.005, 0.03, 0.002), m.gear, at([0, 0.136, 0.0]));

  // Chin strap: from the rails, down the cheeks (over any beard) and under the chin
  for (const side of [-1, 1]) {
    const pts: V3[] = [onHead(side * 1.25, 0.04, 0.012), onHead(side * 1.1, -0.02, 0.009), onHead(side * 0.75, -0.07, 0.009), onHead(side * 0.25, -0.105, 0.009)];
    for (let i = 0; i < pts.length - 1; i++) b.limb(at(pts[i]), at(pts[i + 1]), 0.0028, m.dark, 0, 1, 6);
  }
  b.add(rbox(0.016, 0.006, 0.012, 0.002), m.dark, at(onHead(0, -0.108, 0.01))); // its buckle

  if (look.headset) {
    // Ear cups hung from the rails, and a boom microphone on the left
    for (const side of [-1, 1]) {
      const x = side * 0.092;
      b.add(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 20), m.headset, at([x, 0.0, 0.012]), [0, 0, Math.PI / 2]);
      b.add(new THREE.SphereGeometry(0.035, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2), m.headset, at([x + side * 0.014, 0.0, 0.012]), [0, 0, -side * HALF_PI], [1, 0.35, 1]);
      b.add(rbox(0.008, 0.05, 0.016, 0.003), m.gear, at([side * 0.099, 0.045, 0.012]), [0, 0, -side * 0.12]);
    }
    b.limb(at([-0.1, -0.012, -0.018]), at([-0.07, -0.042, -0.072]), 0.0026, m.dark, 0, 1, 6);
    b.limb(at([-0.07, -0.042, -0.076]), at([-0.036, -0.05, -0.1]), 0.0026, m.dark, 0, 1, 6);
    b.add(new THREE.SphereGeometry(0.0075, 10, 8), m.headset, at([-0.034, -0.05, -0.103]), [0, 0, 0], [1.3, 1, 1]);
  } else {
    // Ears: the outer ear, tilted back, and its hollow
    for (const side of [-1, 1]) {
      b.add(new THREE.SphereGeometry(0.03, 12, 10), m.skin, at([side * 0.079, -0.002, 0.012]), [-0.18, 0, side * 0.12], [0.32, 1, 0.62]);
      b.add(new THREE.SphereGeometry(0.014, 10, 8), m.lips, at([side * 0.083, -0.004, 0.01]), [-0.18, 0, side * 0.12], [0.3, 1, 0.7]);
    }
  }

  if (look.glasses) {
    // Wraparound glasses: a curved lens over the eyes, following the face, and thin arms
    const lens = (u0: number, u1: number) => {
      const cols = 24, rows = 3;
      const pos = new Float32Array((cols + 1) * (rows + 1) * 3);
      const p = new THREE.Vector3(), nrm = new THREE.Vector3();
      for (let j = 0; j <= cols; j++) {
        const u = u0 + ((u1 - u0) * j) / cols;
        // Tallest over the eyes, a notch over the nose, narrowing round to the temples
        const au = Math.abs(u);
        const bottom = -0.004 + 0.009 * gauss(u, 0.12) + 0.008 * smooth(0.7, 1.25, au);
        const top = 0.027 - 0.006 * smooth(0.7, 1.25, au);
        for (let i = 0; i <= rows; i++) {
          const y = bottom + ((top - bottom) * i) / rows;
          const v = elevationAt(y);
          headPoint(u, v, p, false);
          nrm.set(Math.sin(u), 0, -Math.cos(u));
          p.addScaledVector(nrm, 0.013 + 0.004 * gauss(u, 0.5));
          pos.set([p.x, p.y, p.z], (j * (rows + 1) + i) * 3);
        }
      }
      const index: number[] = [];
      for (let j = 0; j < cols; j++) for (let i = 0; i < rows; i++) {
        const a = j * (rows + 1) + i, b2 = (j + 1) * (rows + 1) + i;
        index.push(a, a + 1, b2 + 1, a, b2 + 1, b2);
      }
      return toGeometry(pos, index);
    };
    b.add(lens(-1.25, 1.25), m.lens, c);
    for (const side of [-1, 1]) b.limb(at(onHead(side * 1.25, 0.022, 0.012)), at(onHead(side * 1.7, 0.024, 0.006)), 0.0022, m.dark, 0, 1, 6);
  }
}
