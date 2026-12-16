// The soldiers' heads, in the head's own space (origin at the middle of the head, the face towards
// -z, +x to the soldier's right, metres). The head itself is MakeHuman's (CC0; headMesh.ts, made
// by tools/head/build.ts): a real head's shape with its eyelids, lips, nostrils and ears, and the
// creases' shadow baked in. Each soldier's face is that head with MakeHuman's shape changes mixed
// in by its name (faceShape: nose, mouth, chin, cheeks, jaw, brows, eyes, the ethnic shapes), so
// faces differ but match no one. On it: eyes, eyelashes, short hair, eyebrows and beards as layered
// shells (fur), a shemagh pulled up over the nose and mouth or not, glasses, a high-cut helmet
// (side rails, a night-vision mount, the team band, a chin strap) and a comms headset. The skin's
// colour and shine are painted in textures on the head's layout (faceTextures.ts).
import * as THREE from 'three';
import { rbox } from './gunParts';
import { HEAD_DATA } from './headMesh';
import type { PartBuilder, V3 } from './parts';

export interface HeadLook {
  tone: number; // skin tone, 0 lightest .. 4 darkest
  face: number; // the seed of the face's shape
  glasses: boolean; // wraparound shooting glasses
  scarf: boolean; // the shemagh pulled up over the nose and mouth
  facialHair: 0 | 1 | 2 | 3; // clean-shaven, stubble, a short beard, a full beard
  headset: boolean; // a comms headset over the ears (else the ears show)
  hair: number; // hair colour
  iris: number; // eye colour
}

export interface HeadMaterials {
  face: THREE.Material; // the head's skin, on its own layout (faceTextures.ts)
  eyeR: THREE.Material; // the eyeballs (eyeTexture), right and left
  eyeL: THREE.Material;
  lash: THREE.Material; // eyelashes (lashTexture)
  fur: THREE.Material; // short hair, eyebrows, beards: shells (withFur)
  scarf: THREE.Material; // the shemagh over the face
  helmet: THREE.Material; // the helmet's cover
  gear: THREE.Material; // velcro patches, the headset's band
  dark: THREE.Material; // rails, mount, straps, frames
  band: THREE.Material; // the team colour
  lens: THREE.Material;
  headset: THREE.Material;
}

/** Where hair grows, at a point of the head's layout (the hair texture, faceTextures.ts): eyebrows, short hair, a beard (each 0..1). */
export type HairAt = (u: number, v: number) => { brow: number; scalp: number; beard: number };

const HAIR_COLOURS = [0x2a2119, 0x32241a, 0x3f2d1e, 0x5a412b, 0x77593a]; // (black hair still catches the light: never quite black)
// Eye colours: dark brown, brown, hazel, grey-green, grey-blue
export const IRIS_COLOURS = [0x2b1a10, 0x4a2c17, 0x6a5130, 0x5d6650, 0x5b6c7c];

/** A soldier's look from its name's hash; `skin`: its skin tone (0 lightest .. 4 darkest). */
export function headLook(hash: number, skin: number): HeadLook {
  const h = Math.imul(hash ^ 0x5bd1e995, 0x2c1b3c6d) >>> 0; // other bits than the skin tone's
  const h2 = Math.imul(h ^ (h >>> 15), 0x9e3779b1) >>> 0;
  const beard = h % 100;
  return {
    tone: skin,
    face: h2,
    glasses: (h >>> 7) % 100 < 60,
    scarf: (h2 >>> 9) % 100 < 40,
    facialHair: beard < 30 ? 0 : beard < 55 ? 1 : beard < 80 ? 2 : 3,
    headset: (h >>> 14) % 100 < 70,
    hair: skin >= 3 ? HAIR_COLOURS[(h >>> 21) % 2] : HAIR_COLOURS[(h >>> 21) % HAIR_COLOURS.length],
    iris: skin >= 3 ? IRIS_COLOURS[(h >>> 26) % 2] : IRIS_COLOURS[(h2 >>> 27) % IRIS_COLOURS.length],
  };
}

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
export const gauss = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const HALF_PI = Math.PI / 2;

function toGeometry(pos: Float32Array, index: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// ---- The head's data ------------------------------------------------------------------------

function bytes(s: string) {
  const bin = atob(s);
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a;
}
const int16 = (s: string) => {
  const b = bytes(s);
  return new Int16Array(b.buffer, 0, b.length >> 1);
};
const uint16 = (s: string) => {
  const b = bytes(s);
  return new Uint16Array(b.buffer, 0, b.length >> 1);
};

export interface HeadBase {
  positions: Float32Array; // the neutral head's positions (x, y, z)
  vertexPosition: Uint16Array; // each drawn vertex's position
  uv: Float32Array; // each drawn vertex's UV on the head's layout
  index: Uint16Array;
  ao: Float32Array; // per position: 1 open .. 0 shut in (the creases)
  cavity: Float32Array; // per position: + in a hollow, - on a ridge (about -1..1)
  morphs: Map<string, { index: Uint16Array; delta: Float32Array; eyes: number[][] }>; // eyes: how far it moves each eyeball
  eyes: [number, number, number, number][]; // centre and radius, the right eye's first
  lashes: { anchor: Uint16Array; offset: Float32Array; uv: Float32Array; index: Uint16Array }[];
  radius: { u: number; y: number; y0: number; y1: number; data: Float32Array };
}

let base: HeadBase | null = null;
/** The neutral head, decoded once. */
export function headBase(): HeadBase {
  if (base) return base;
  const d = HEAD_DATA;
  const positions = Float32Array.from(int16(d.positions), (x) => x / 1e5);
  const every = Uint16Array.from({ length: positions.length / 3 }, (_, i) => i); // (a shape change that moves them all)
  const morphs = new Map<string, { index: Uint16Array; delta: Float32Array; eyes: number[][] }>();
  for (const [name, m] of Object.entries(d.morphs)) morphs.set(name, { index: m.index ? uint16(m.index) : every, delta: Float32Array.from(new Int8Array(bytes(m.delta).buffer), (x) => x * m.scale), eyes: m.eyes });
  base = {
    positions,
    vertexPosition: uint16(d.vertexPosition),
    uv: Float32Array.from(uint16(d.uv), (x) => x / 65535),
    index: uint16(d.index),
    ao: Float32Array.from(bytes(d.ao), (x) => x / 255),
    cavity: Float32Array.from(new Int8Array(bytes(d.cavity).buffer), (x) => x / 127),
    morphs,
    eyes: d.eyes as [number, number, number, number][],
    lashes: d.lashes.map((l) => ({
      anchor: uint16(l.anchor),
      offset: Float32Array.from(int16(l.offset), (x) => x / 1e5),
      uv: Float32Array.from(bytes(l.uv), (x) => x / 255),
      index: uint16(l.index),
    })),
    radius: { u: d.radius.u, y: d.radius.y, y0: d.radius.y0, y1: d.radius.y1, data: Float32Array.from(int16(d.radius.data), (x) => x / 1e4) },
  };
  return base;
}

/** The head's outermost radius from its vertical axis at azimuth `u` (0 ahead, + right) and height `y`. */
function radiusAt(u: number, y: number) {
  const r = headBase().radius;
  const fu = (((((u + Math.PI) / (2 * Math.PI)) * r.u) % r.u) + r.u) % r.u;
  const fy = Math.min(r.y - 1, Math.max(0, ((y - r.y0) / (r.y1 - r.y0)) * r.y - 0.5));
  const i0 = Math.floor(fu), j0 = Math.floor(fy), i1 = (i0 + 1) % r.u, j1 = Math.min(r.y - 1, j0 + 1);
  const tu = fu - i0, ty = fy - j0;
  const at = (i: number, j: number) => r.data[j * r.u + i];
  return (at(i0, j0) * (1 - tu) + at(i1, j0) * tu) * (1 - ty) + (at(i0, j1) * (1 - tu) + at(i1, j1) * tu) * ty;
}

/** The largest radius round (u, y), within `du` radians and `dy` metres: the head with its hollows filled, as cloth, a strap or a lens lies over it. */
function drapeAt(u: number, y: number, du: number, dy: number) {
  let r = 0;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) r = Math.max(r, radiusAt(u + (du * i) / 2, y + (dy * j) / 2));
  return r;
}

/** A point `off` metres out from the head (its hollows filled) at azimuth `u` and height `y`. */
function onHead(u: number, y: number, off: number): V3 {
  const r = drapeAt(u, y, 0.1, 0.01) + off;
  return [Math.sin(u) * r, y, -Math.cos(u) * r];
}

// ---- The face's shape -----------------------------------------------------------------------

/** A small seeded random generator (0..1). */
function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    s ^= s >>> 13;
    return s / 4294967296;
  };
}

// The ethnic shapes' weights by skin tone (caucasian, african, asian); each face moves a little from them
const ETHNIC_BY_TONE: [number, number, number][] = [
  [0.85, 0.05, 0.1],
  [0.6, 0.1, 0.3],
  [0.4, 0.25, 0.35],
  [0.25, 0.6, 0.15],
  [0.1, 0.85, 0.05],
];
// Shape changes in pairs (one way or the other) and their largest weight
const PAIRS: [string, string, number][] = [
  ['noseWide', 'noseNarrow', 0.5],
  ['noseHump', 'noseStraight', 0.5],
  ['noseTipWide', 'noseTipNarrow', 0.5],
  ['noseLong', 'noseShort', 0.4],
  ['chinOut', 'chinIn', 0.5],
  ['chinWide', 'chinNarrow', 0.5],
  ['headLean', 'headFull', 0.35],
  ['mouthWide', 'mouthNarrow', 0.4],
  ['lowerLipFull', 'lowerLipThin', 0.4],
  ['upperLipFull', 'upperLipThin', 0.4],
  ['cheekBones', 'cheekFlat', 0.5],
  ['browsDown', 'browsUp', 0.4],
];
// ...and ones that only go one way, with their range
const SINGLES: [string, number, number][] = [
  ['noseFlare', 0, 0.5],
  ['noseTall', 0, 0.4],
  ['chinBones', 0.1, 0.7],
  ['headSquare', 0.2, 0.8], // soldiers: squarer jaws
  ['headOval', 0, 0.3],
  ['cheekHollow', 0, 0.5],
  ['browsLow', 0.2, 0.7],
  ['eyesNarrow', 0, 0.35], // some a little narrower: the lids are already relaxed, not wide open
  ['eyeBags', 0, 0.5],
  ['foreheadOut', 0, 0.5],
];
const MUSCLE = 0.35; // in the neutral head (tools/head/build.ts)

/** Each shape change's weight for a soldier: the ethnic mix from its skin tone, the rest from its face's seed. */
export function faceShape(look: HeadLook): [string, number][] {
  const r = random(look.face);
  const e = ETHNIC_BY_TONE[Math.max(0, Math.min(4, look.tone))].map((w) => Math.max(0, w + (r() - 0.5) * 0.2));
  const sum = e[0] + e[1] + e[2];
  const out: [string, number][] = [
    // the neutral head has a third of each; the data has two, as differences from the first (tools/head/build.ts)
    ['african', e[1] / sum - 1 / 3],
    ['asian', e[2] / sum - 1 / 3],
    ['muscle', 0.2 + 0.5 * r() - MUSCLE],
  ];
  for (const [a, b, max] of PAIRS) {
    const s = (r() * 2 - 1) * max;
    out.push(s >= 0 ? [a, s] : [b, -s]);
  }
  for (const [name, lo, hi] of SINGLES) out.push([name, lo + (hi - lo) * r()]);
  return out;
}

/** The positions of a soldier's head: the neutral head with its shape changes. */
export function headPositions(look: HeadLook) {
  const hb = headBase();
  const p = hb.positions.slice();
  for (const [name, w] of faceShape(look)) {
    const m = hb.morphs.get(name);
    if (!m || w === 0) continue;
    for (let i = 0; i < m.index.length; i++) {
      const k = m.index[i] * 3;
      p[k] += m.delta[i * 3] * w;
      p[k + 1] += m.delta[i * 3 + 1] * w;
      p[k + 2] += m.delta[i * 3 + 2] * w;
    }
  }
  return p;
}

/** A soldier's eyeballs: centres and radii, moved with its face's shape, the right eye's first. */
export function eyeCentres(look: HeadLook) {
  const hb = headBase();
  const eyes = hb.eyes.map((e) => [...e]);
  for (const [name, w] of faceShape(look)) {
    const m = hb.morphs.get(name);
    if (m) eyes.forEach((e, side) => { for (let k = 0; k < 3; k++) e[k] += m.eyes[side][k] * w; });
  }
  return eyes;
}

/** Normals per position (smooth across the layout's seams). */
function positionNormals(p: Float32Array) {
  const hb = headBase();
  const n = new Float32Array(p.length);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < hb.index.length; i += 3) {
    const i0 = hb.vertexPosition[hb.index[i]] * 3, i1 = hb.vertexPosition[hb.index[i + 1]] * 3, i2 = hb.vertexPosition[hb.index[i + 2]] * 3;
    a.set(p[i1] - p[i0], p[i1 + 1] - p[i0 + 1], p[i1 + 2] - p[i0 + 2]);
    b.set(p[i2] - p[i0], p[i2 + 1] - p[i0 + 1], p[i2 + 2] - p[i0 + 2]);
    c.crossVectors(a, b);
    for (const k of [i0, i1, i2]) {
      n[k] += c.x;
      n[k + 1] += c.y;
      n[k + 2] += c.z;
    }
  }
  for (let k = 0; k < n.length; k += 3) {
    const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1;
    n[k] /= l;
    n[k + 1] /= l;
    n[k + 2] /= l;
  }
  return n;
}

/** The skin as drawn: a vertex per drawn vertex, with its UV on the head's layout. */
function skinGeometry(p: Float32Array, n: Float32Array) {
  const hb = headBase();
  const count = hb.vertexPosition.length;
  const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const k = hb.vertexPosition[i] * 3;
    pos.set([p[k], p[k + 1], p[k + 2]], i * 3);
    nrm.set([n[k], n[k + 1], n[k + 2]], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(hb.uv.slice(), 2));
  g.setIndex(new THREE.BufferAttribute(hb.index.slice(), 1));
  g.userData.ownUVs = true;
  return g;
}

/** The eyelashes: MakeHuman's cards, carried by the lids they grow from. UVs: along the lid, out from it. */
function lashGeometry(p: Float32Array) {
  const hb = headBase();
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (const l of hb.lashes) {
    const first = pos.length / 3;
    for (let i = 0; i < l.anchor.length; i++) {
      const k = l.anchor[i] * 3;
      pos.push(p[k] + l.offset[i * 3], p[k + 1] + l.offset[i * 3 + 1], p[k + 2] + l.offset[i * 3 + 2]);
      uv.push(l.uv[i * 2], l.uv[i * 2 + 1]);
    }
    for (const i of l.index) index.push(first + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  g.userData.ownUVs = true;
  return g;
}

// ---- Hair: shells over the skin -------------------------------------------------------------

/** The steps the fur shader knows: a shell's height is uv.x's whole part / 2, of FUR_STEPS (withFur). */
export const FUR_STEPS = 8;

/**
 * Layered shells over the skin where `density(u, v)` (0..1) has hair: `layers` copies of those
 * triangles, each a little further out (up to `length` metres), their UVs shifted by 2 per step of
 * FUR_STEPS so the fur shader knows how high each one is. `shown(k)`: whether position k (its
 * index in p) can be seen; triangles with none are left out.
 */
function furShells(p: Float32Array, n: Float32Array, density: (u: number, v: number) => number, layers: number, length: number, shown: (k: number) => boolean = () => true) {
  const hb = headBase();
  const count = hb.vertexPosition.length;
  const has = new Float32Array(count);
  for (let i = 0; i < count; i++) has[i] = density(hb.uv[i * 2], hb.uv[i * 2 + 1]);
  const tris: number[] = [];
  for (let i = 0; i < hb.index.length; i += 3) {
    const a = hb.index[i], b = hb.index[i + 1], c = hb.index[i + 2];
    const k = [a, b, c].map((v) => hb.vertexPosition[v] * 3);
    if ((has[a] > 0.03 || has[b] > 0.03 || has[c] > 0.03) && k.some(shown)) tris.push(a, b, c);
  }
  if (!tris.length) return null;
  const used = [...new Set(tris)];
  const local = new Map(used.map((v, k) => [v, k]));
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], index: number[] = [];
  for (let l = 0; l < layers; l++) {
    const t = (l + 1) / layers;
    const step = Math.max(1, Math.round(t * FUR_STEPS));
    const first = pos.length / 3;
    for (const v of used) {
      const k = hb.vertexPosition[v] * 3;
      const h = length * t * Math.min(1, 0.35 + has[v]); // shorter where it thins out
      pos.push(p[k] + n[k] * h, p[k + 1] + n[k + 1] * h, p[k + 2] + n[k + 2] * h);
      nrm.push(n[k], n[k + 1], n[k + 2]);
      uv.push(hb.uv[v * 2] + 2 * step, hb.uv[v * 2 + 1]);
    }
    for (const v of tris) index.push(first + local.get(v)!);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.userData.ownUVs = true;
  return g;
}

// ---- The shemagh over the face ----------------------------------------------------------------

/** The scarf's top edge: over the nose's bridge just under the eyes, lower over the cheeks, under the ears and lower again at the back. */
function scarfTop(u: number, phase: number) {
  const au = Math.abs(u);
  return -0.008 - 0.012 * smooth(0.2, 0.85, au) - 0.03 * smooth(1.0, 1.65, au) - 0.025 * smooth(2.0, Math.PI, au) + 0.0025 * Math.sin(u * 5 + phase);
}

/**
 * The shemagh pulled up over the nose and mouth: cloth from round the neck up to just under the
 * eyes, lying over the face with its hollows filled, folded across, looser under the chin. UVs
 * are the builder's (in metres, for the cloth's weave).
 */
function scarfGeometry(seed: number) {
  const r = random(seed);
  const cols = 72, rows = 24;
  const phase = r() * 10, slack = 0.6 + 0.6 * r();
  const BOTTOM = -0.2;
  const pos = new Float32Array((cols + 1) * (rows + 1) * 3);
  for (let j = 0; j <= cols; j++) {
    const u = -Math.PI + (2 * Math.PI * j) / cols;
    const yt = scarfTop(u, phase);
    for (let i = 0; i <= rows; i++) {
      const t = i / rows; // 0 at the bottom, 1 at the top edge
      const y = BOTTOM + (yt - BOTTOM) * Math.pow(t, 0.75);
      const fold = 0.0022 * Math.sin(y * 260 + u * 3 + phase) * smooth(0, 0.4, t) + 0.0014 * Math.sin(u * 23 + y * 40) * slack; // across, and down the drape
      const gather = 0.013 * smooth(-0.1, -0.17, y) * (1 - 0.4 * Math.cos(u)); // looser round the neck
      const lift = 0.003 + 0.006 * (1 - t) * gauss(u, 0.7); // standing off under the chin
      const rad = drapeAt(u, y, 0.18, 0.016) + 0.004 + fold + gather + lift;
      pos.set([Math.sin(u) * rad, y, -Math.cos(u) * rad], (j * (rows + 1) + i) * 3);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < cols; j++) for (let i = 0; i < rows; i++) {
    const a = j * (rows + 1) + i, b = (j + 1) * (rows + 1) + i;
    index.push(a, b + 1, b, a, a + 1, b + 1);
  }
  const g = toGeometry(pos, index);
  // Its rolled top edge
  const pts: THREE.Vector3[] = [];
  for (let j = 0; j < 64; j++) {
    const u = -Math.PI + (2 * Math.PI * j) / 64;
    const y = scarfTop(u, phase);
    const rad = drapeAt(u, y, 0.18, 0.016) + 0.0055;
    pts.push(new THREE.Vector3(Math.sin(u) * rad, y, -Math.cos(u) * rad));
  }
  return { cloth: g, hem: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.003, 6, true) };
}

// ---- The helmet -----------------------------------------------------------------------------

// A shell clear of the skull by about 2 cm, its centre a little above and behind the head's
const HC_Y = 0.018, HC_Z = 0.006, H_RX = 0.1, H_RY = 0.13, H_FRONT = 0.122, H_BACK = 0.118; // 7-9 mm clear of every face's forehead (and more elsewhere)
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

/**
 * Adds a head to `b`, centred at `c` (in the builder's space), dressed as `look` says. `hair`:
 * where hair grows on the head's layout (the hair texture for this soldier's facial hair).
 */
export function addHead(b: PartBuilder, m: HeadMaterials, look: HeadLook, c: V3, hair: HairAt) {
  const at = (p: V3): V3 => [c[0] + p[0], c[1] + p[1], c[2] + p[2]];
  const p = headPositions(look);
  const n = positionNormals(p);
  b.add(skinGeometry(p, n), m.face, c);
  b.add(lashGeometry(p), m.lash, c);

  // Eyes, looking ahead (eyeTexture: the iris round the pole, turned to face -z)
  eyeCentres(look).forEach(([x, y, z, r], i) => {
    const g = new THREE.SphereGeometry(r * 0.97, 24, 16);
    g.rotateX(-HALF_PI - 0.13); // looking ahead, a little down: the lids' opening is below the eyeball's middle
    g.userData.ownUVs = true;
    b.add(g, i === 0 ? m.eyeR : m.eyeL, at([x, y, z]));
  });

  // Hair as shells: a buzz cut at the sides and back, eyebrows, and a beard (unless the scarf hides it)
  const fur = (pick: (h: ReturnType<HairAt>) => number, layers: number, length: number, shown?: (k: number) => boolean) => {
    const g = furShells(p, n, (u, v) => pick(hair(u, v)), layers, length, shown);
    if (g) b.add(g, m.fur, c);
  };
  // (not under the helmet; the eyebrows are painted, hair by hair: withSkin)
  const belowRim = (k: number) => p[k + 1] < curve(RIM, Math.abs(Math.atan2(p[k], -(p[k + 2] - HC_Z)))) + 0.004;
  fur((h) => h.scalp, 3, 0.003, belowRim);
  if (!look.scarf && look.facialHair >= 2) fur((h) => h.beard, look.facialHair === 2 ? 5 : 7, look.facialHair === 2 ? 0.0035 : 0.007);

  if (look.scarf) {
    const s = scarfGeometry(look.face);
    b.add(s.cloth, m.scarf, c);
    b.add(s.hem, m.scarf, c);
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
  const onShell = (u: number, y: number, off: number): V3 => {
    const v = shellPoint(u, Math.acos((y - HC_Y) / H_RY), off, new THREE.Vector3());
    return at([v.x, v.y, v.z]);
  };
  b.add(rbox(0.042, 0.03, 0.014, 0.004), m.dark, onShell(0, 0.1, 0.002), [0.82, 0, 0]); // night-vision mount
  b.add(rbox(0.012, 0.012, 0.016, 0.003), m.dark, onShell(0, 0.094, 0.012), [0.82, 0, 0]);
  b.add(rbox(0.054, 0.034, 0.005, 0.002), m.gear, onShell(Math.PI, 0.1, 0.003), [-0.82, 0, 0]); // velcro on the back
  b.add(rbox(0.046, 0.005, 0.03, 0.002), m.gear, at([0, HC_Y + H_RY + 0.002, HC_Z]));

  // Chin strap: from the rails, down the cheeks (over any beard or scarf) and under the chin
  const out = look.scarf ? 0.013 : 0.004;
  for (const side of [-1, 1]) {
    const pts: V3[] = [onHead(side * 1.3, 0.04, 0.004), onHead(side * 1.2, -0.03, out), onHead(side * 0.85, -0.085, out), onHead(side * 0.35, -0.112, out)];
    for (let i = 0; i < pts.length - 1; i++) b.limb(at(pts[i]), at(pts[i + 1]), 0.0028, m.dark, 0, 1, 6);
  }
  b.add(rbox(0.016, 0.006, 0.012, 0.002), m.dark, at(onHead(0, -0.116, out + 0.001))); // its buckle

  if (look.headset) {
    // Ear cups hung from the rails, and a boom microphone on the left, in front of the mouth
    for (const side of [-1, 1]) {
      const x = side * 0.101; // clear of the ears
      b.add(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 20), m.headset, at([x, 0.002, 0.008]), [0, 0, Math.PI / 2]);
      b.add(new THREE.SphereGeometry(0.035, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2), m.headset, at([x + side * 0.014, 0.002, 0.008]), [0, 0, -side * HALF_PI], [1, 0.35, 1]);
      b.add(rbox(0.008, 0.05, 0.016, 0.003), m.gear, at([side * 0.107, 0.047, 0.008]), [0, 0, -side * 0.12]);
    }
    const mouth = onHead(-0.3, -0.062, out + 0.008);
    b.limb(at([-0.1, -0.012, -0.02]), at([-0.075, -0.05, -0.075]), 0.0026, m.dark, 0, 1, 6);
    b.limb(at([-0.075, -0.05, -0.079]), at([mouth[0] + 0.004, mouth[1], mouth[2]]), 0.0026, m.dark, 0, 1, 6);
    b.add(new THREE.SphereGeometry(0.0075, 10, 8), m.headset, at(mouth), [0, 0, 0], [1.3, 1, 1]);
  }

  if (look.glasses) {
    // Wraparound glasses: a curved lens over the eyes, following the brow, and thin arms
    const cols = 24, rows = 3;
    const pos = new Float32Array((cols + 1) * (rows + 1) * 3);
    for (let j = 0; j <= cols; j++) {
      const u = -1.25 + (2.5 * j) / cols;
      const au = Math.abs(u);
      // Tallest over the eyes, a notch over the nose, narrowing round to the temples
      const bottom = -0.006 + 0.009 * gauss(u, 0.12) + 0.008 * smooth(0.7, 1.25, au);
      const top = 0.029 - 0.006 * smooth(0.7, 1.25, au);
      for (let i = 0; i <= rows; i++) {
        const y = bottom + ((top - bottom) * i) / rows;
        const r = drapeAt(u, 0.012, 0.14, 0.02) + 0.009 + 0.003 * gauss(u, 0.5);
        pos.set([Math.sin(u) * r, y, -Math.cos(u) * r], (j * (rows + 1) + i) * 3);
      }
    }
    const index: number[] = [];
    for (let j = 0; j < cols; j++) for (let i = 0; i < rows; i++) {
      const a = j * (rows + 1) + i, b2 = (j + 1) * (rows + 1) + i;
      index.push(a, a + 1, b2 + 1, a, b2 + 1, b2);
    }
    b.add(toGeometry(pos, index), m.lens, c);
    for (const side of [-1, 1]) b.limb(at(onHead(side * 1.25, 0.024, 0.008)), at(onHead(side * 1.75, 0.026, 0.004)), 0.0022, m.dark, 0, 1, 6);
  }
}
