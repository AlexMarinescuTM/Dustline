// Builds src/game/headMesh.ts, the soldiers' heads, from MakeHuman's base mesh and targets.
//
// MakeHuman's assets (the base mesh "hm08" and its targets) were released under CC0 1.0 in
// September 2020 (https://github.com/makehumancommunity/makehuman, LICENSE.ASSETS.md). This takes:
//  - the base mesh's head and neck (the body cut below the neck), its eyes and eyelashes,
//  - a young adult male's shape (the macro targets: male, young, a little more muscle than average),
//  - targets that change the face (nose, mouth, chin, cheeks, jaw, brows, eyes, the three ethnic
//    shapes), stored as morphs so each soldier's face can differ (soldierHead.ts mixes them by name),
//  - ambient occlusion and cavity baked per vertex from the shape (the creases' shadow),
//  - a map of the head's radius by azimuth and height, to fit the strap, glasses and scarf to it.
//
// Usage: npx tsx tools/head/build.ts <folder>
// where <folder> holds base.obj and targets/<part>_<name>.target (as in MakeHuman's
// makehuman/data: 3dobjs/base.obj and targets/<part>/<name>.target).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('usage: npx tsx tools/head/build.ts <folder with base.obj and targets/>');
const OUT = new URL('../../src/game/headMesh.ts', import.meta.url);

type V3 = [number, number, number];

// ---- The base mesh ----------------------------------------------------------------------------

const v: V3[] = [];
const vt: [number, number][] = [];
const faces: { g: string; v: number[]; t: number[] }[] = [];
let group = '';
for (const line of readFileSync(join(dir, 'base.obj'), 'utf8').split(/\r?\n/)) {
  if (line.startsWith('v ')) v.push(line.trim().split(/\s+/).slice(1, 4).map(Number) as V3);
  else if (line.startsWith('vt ')) vt.push(line.trim().split(/\s+/).slice(1, 3).map(Number) as [number, number]);
  else if (line.startsWith('g ')) group = line.slice(2).trim();
  else if (line.startsWith('f ')) {
    const ps = line.trim().split(/\s+/).slice(1);
    faces.push({ g: group, v: ps.map((p) => +p.split('/')[0] - 1), t: ps.map((p) => +p.split('/')[1] - 1) });
  }
}

function target(name: string) {
  const d = new Map<number, V3>();
  for (const line of readFileSync(join(dir, 'targets', name + '.target'), 'utf8').split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
    d.set(i, [x, y, z]);
  }
  return d;
}
const add = (to: V3[], t: Map<number, V3>, w: number) => {
  for (const [i, d] of t) for (let k = 0; k < 3; k++) to[i][k] += d[k] * w;
};

// A young adult male, a little more muscular than average, the mean of the three ethnic shapes
const ETHNIC = ['caucasian', 'african', 'asian'];
const MUSCLE = 0.35;
const neutral = v.map((p) => [...p] as V3);
add(neutral, target('macrodetails_universal-male-young-averagemuscle-averageweight'), 1 - MUSCLE);
add(neutral, target('macrodetails_universal-male-young-maxmuscle-averageweight'), MUSCLE);
for (const e of ETHNIC) add(neutral, target(`macrodetails_${e}-male-young`), 1 / 3);

// ---- The head: the body above the neck --------------------------------------------------------

const NECK_CUT = 5.8; // MakeHuman's units are decimetres, y up, the face towards +z
const head = faces.filter((f) => f.g === 'body' && f.v.every((i) => neutral[i][1] > NECK_CUT));
const eyeOf = (side: 'l' | 'r') => {
  const ids = [...new Set(faces.filter((f) => f.g === `helper-${side}-eye`).flatMap((f) => f.v))];
  const c: V3 = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) c[k] += neutral[i][k] / ids.length;
  const r = ids.reduce((s, i) => s + Math.hypot(neutral[i][0] - c[0], neutral[i][1] - c[1], neutral[i][2] - c[2]), 0) / ids.length;
  return { ids, c, r };
};
const eyeL = eyeOf('l'), eyeR = eyeOf('r');

// Into the game's head space: metres, the face towards -z, +x to the soldier's right (MakeHuman's
// +x is the figure's left: turned half round about y), the eyes at EYE_Y above the middle, which
// is halfway between the brow and the back of the skull at the eyes' height
const EYE_Y = 0.011;
const yEye = (eyeL.c[1] + eyeR.c[1]) / 2;
const atEyes = head.flatMap((f) => f.v).filter((i) => Math.abs(neutral[i][1] - yEye) < 0.15 && Math.abs(neutral[i][0]) < 0.15);
const zFront = Math.max(...atEyes.map((i) => neutral[i][2])), zBack = Math.min(...atEyes.map((i) => neutral[i][2]));
const zMid = (zFront + zBack) / 2;
const toGame = (p: V3): V3 => [-p[0] * 0.1, (p[1] - yEye) * 0.1 + EYE_Y, -(p[2] - zMid) * 0.1];
const deltaToGame = (d: V3): V3 => [-d[0] * 0.1, d[1] * 0.1, -d[2] * 0.1];

// Positions (shared by the triangles round them, so morphs and normals stay whole) and the
// vertices drawn (a position with one UV; a position on a UV seam has several)
const posIds = [...new Set(head.flatMap((f) => f.v))];
const posOf = new Map(posIds.map((id, k) => [id, k]));
const positions = posIds.map((id) => toGame(neutral[id]));
const drawn = new Map<string, number>();
const drawPos: number[] = [], drawUV: [number, number][] = [];
const index: number[] = [];
const vertex = (vi: number, ti: number) => {
  const key = vi + '/' + ti;
  let k = drawn.get(key);
  if (k === undefined) {
    k = drawPos.length;
    drawn.set(key, k);
    drawPos.push(posOf.get(vi)!);
    drawUV.push(vt[ti]);
  }
  return k;
};
for (const f of head) {
  const ks = f.v.map((vi, j) => vertex(vi, f.t[j]));
  // Quads into two triangles, wound to face out once turned (the half turn keeps the winding)
  for (let j = 1; j < ks.length - 1; j++) index.push(ks[0], ks[j], ks[j + 1]);
}
// The UVs stretched over the whole texture (the head is a corner of MakeHuman's body layout)
const us = drawUV.map((t) => t[0]), vs = drawUV.map((t) => t[1]);
const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
const span = Math.max(u1 - u0, v1 - v0);
const uv = drawUV.map(([a, b]) => [0.01 + (0.98 * (a - u0)) / span, 0.01 + (0.98 * (b - v0)) / span]);

// ---- Normals, and which way the triangles face ------------------------------------------------

const P = positions.length;
const tris: [number, number, number][] = [];
for (let i = 0; i < index.length; i += 3) tris.push([drawPos[index[i]], drawPos[index[i + 1]], drawPos[index[i + 2]]]);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
// Outwards: most triangles at the face (towards -z) must face -z
let facing = 0;
for (const [a, b, c] of tris) {
  const n = cross(sub(positions[b], positions[a]), sub(positions[c], positions[a]));
  if (positions[a][2] < -0.07 && Math.abs(positions[a][0]) < 0.03) facing += Math.sign(-n[2]);
}
if (facing < 0) {
  for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  for (const t of tris) [t[1], t[2]] = [t[2], t[1]];
}
const normals: V3[] = positions.map(() => [0, 0, 0]);
for (const [a, b, c] of tris) {
  const n = cross(sub(positions[b], positions[a]), sub(positions[c], positions[a]));
  for (const k of [a, b, c]) for (let j = 0; j < 3; j++) normals[k][j] += n[j];
}
for (let k = 0; k < P; k++) normals[k] = norm(normals[k]);

// ---- Ambient occlusion and cavity, per position -----------------------------------------------

const eyes = [eyeR, eyeL].map((e) => ({ c: toGame(e.c), r: e.r * 0.1 })); // the soldier's right eye first
function rayHitsTriangle(o: V3, d: V3, a: V3, b: V3, c: V3, maxT: number) {
  const e1 = sub(b, a), e2 = sub(c, a);
  const p = cross(d, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return false;
  const inv = 1 / det;
  const s = sub(o, a);
  const u = dot(s, p) * inv;
  if (u < 0 || u > 1) return false;
  const q = cross(s, e1);
  const w = dot(d, q) * inv;
  if (w < 0 || u + w > 1) return false;
  const t = dot(e2, q) * inv;
  return t > 1e-5 && t < maxT;
}
const AO_RANGE = 0.035; // metres: the creases, not the whole head's shadow
const RAYS = 64;
const dirs: V3[] = [];
for (let i = 0; i < RAYS; i++) {
  // Cosine-weighted directions round +z (a Fibonacci spiral), turned to each normal below
  const r = Math.sqrt((i + 0.5) / RAYS), phi = i * 2.399963229728653;
  dirs.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - r * r)]);
}
// Triangles binned on a 1 cm grid
const CELL = 0.01;
const bins = new Map<string, number[]>();
tris.forEach(([a, b, c], ti) => {
  const lo = [0, 1, 2].map((k) => Math.min(positions[a][k], positions[b][k], positions[c][k]));
  const hi = [0, 1, 2].map((k) => Math.max(positions[a][k], positions[b][k], positions[c][k]));
  for (let x = Math.floor(lo[0] / CELL); x <= Math.floor(hi[0] / CELL); x++)
    for (let y = Math.floor(lo[1] / CELL); y <= Math.floor(hi[1] / CELL); y++)
      for (let z = Math.floor(lo[2] / CELL); z <= Math.floor(hi[2] / CELL); z++) {
        const key = `${x},${y},${z}`;
        const l = bins.get(key) ?? [];
        l.push(ti);
        bins.set(key, l);
      }
});
const ao = new Uint8Array(P), cavity = new Int8Array(P);
const neighbours: Set<number>[] = positions.map(() => new Set());
for (const [a, b, c] of tris) {
  neighbours[a].add(b).add(c);
  neighbours[b].add(a).add(c);
  neighbours[c].add(a).add(b);
}
for (let k = 0; k < P; k++) {
  const n = normals[k];
  const o: V3 = [positions[k][0] + n[0] * 2e-4, positions[k][1] + n[1] * 2e-4, positions[k][2] + n[2] * 2e-4];
  const cand = new Set<number>();
  const R = Math.ceil(AO_RANGE / CELL);
  const cx = Math.floor(o[0] / CELL), cy = Math.floor(o[1] / CELL), cz = Math.floor(o[2] / CELL);
  for (let x = cx - R; x <= cx + R; x++) for (let y = cy - R; y <= cy + R; y++) for (let z = cz - R; z <= cz + R; z++) for (const t of bins.get(`${x},${y},${z}`) ?? []) cand.add(t);
  const list = [...cand].filter((t) => !tris[t].includes(k));
  // A frame round the normal
  const tA = norm(Math.abs(n[1]) < 0.9 ? cross(n, [0, 1, 0]) : cross(n, [1, 0, 0]));
  const tB = cross(n, tA);
  let open = 0;
  for (const d0 of dirs) {
    const d: V3 = [tA[0] * d0[0] + tB[0] * d0[1] + n[0] * d0[2], tA[1] * d0[0] + tB[1] * d0[1] + n[1] * d0[2], tA[2] * d0[0] + tB[2] * d0[1] + n[2] * d0[2]];
    let hit = false;
    for (const e of eyes) {
      // the eyeballs shade their lids
      const oc = sub(o, e.c);
      const b = dot(oc, d), cc = dot(oc, oc) - e.r * e.r;
      const disc = b * b - cc;
      if (disc > 0 && -b - Math.sqrt(disc) > 0 && -b - Math.sqrt(disc) < AO_RANGE) hit = true;
    }
    for (let i = 0; !hit && i < list.length; i++) {
      const [a, b, c] = tris[list[i]];
      if (rayHitsTriangle(o, d, positions[a], positions[b], positions[c], AO_RANGE)) hit = true;
    }
    if (!hit) open++;
  }
  ao[k] = Math.round((open / RAYS) * 255);
  // Cavity: how far the neighbours stand out along the normal (+ in a hollow), per metre of distance
  let s = 0;
  for (const j of neighbours[k]) {
    const e = sub(positions[j], positions[k]);
    s += dot(n, e) / (Math.hypot(...e) || 1);
  }
  cavity[k] = Math.max(-127, Math.min(127, Math.round((s / Math.max(1, neighbours[k].size)) * 400)));
}

// ---- Eyelashes: cards round the lids, each vertex kept as an offset from the nearest skin -----

function lashes(side: 'l' | 'r') {
  const fs = faces.filter((f) => f.g === `helper-${side}-eyelashes-1` || f.g === `helper-${side}-eyelashes-2`);
  const ids = [...new Set(fs.flatMap((f) => f.v))];
  const local = new Map(ids.map((id, k) => [id, k]));
  const pos = ids.map((id) => toGame(neutral[id]));
  // Each card's UVs: along the lid (u) and out from it (v), from MakeHuman's
  const tuv = new Map<number, [number, number]>();
  for (const f of fs) f.v.forEach((vi, j) => tuv.set(vi, vt[f.t[j]]));
  const ts = ids.map((id) => tuv.get(id)!);
  const tu0 = Math.min(...ts.map((t) => t[0])), tu1 = Math.max(...ts.map((t) => t[0]));
  const tv0 = Math.min(...ts.map((t) => t[1])), tv1 = Math.max(...ts.map((t) => t[1]));
  const lashUV = ts.map(([a, b]) => [(a - tu0) / (tu1 - tu0 || 1), (b - tv0) / (tv1 - tv0 || 1)]);
  const idx: number[] = [];
  for (const f of fs) {
    const ks = f.v.map((vi) => local.get(vi)!);
    for (let j = 1; j < ks.length - 1; j++) idx.push(ks[0], ks[j], ks[j + 1]);
  }
  // The nearest skin position to each, so morphs of the lids carry the lashes
  const anchor = pos.map((p) => {
    let best = 0, bd = Infinity;
    for (let k = 0; k < P; k++) {
      const d = Math.hypot(...sub(positions[k], p));
      if (d < bd) [bd, best] = [d, k];
    }
    return best;
  });
  const offset = pos.map((p, i) => sub(p, positions[anchor[i]]));
  const upper = fs.map((f) => f.g.endsWith('-2'));
  return { anchor, offset, uv: lashUV, index: idx, upperFaces: upper };
}
const lashR = lashes('r'), lashL = lashes('l');

// ---- Morphs ------------------------------------------------------------------------------------

const MORPHS: Record<string, string[]> = {
  caucasian: ['macrodetails_caucasian-male-young'],
  african: ['macrodetails_african-male-young'],
  asian: ['macrodetails_asian-male-young'],
  noseWide: ['nose_nose-scale-horiz-incr'],
  noseNarrow: ['nose_nose-scale-horiz-decr'],
  noseHump: ['nose_nose-hump-incr'],
  noseStraight: ['nose_nose-hump-decr'],
  noseTipWide: ['nose_nose-point-width-incr'],
  noseTipNarrow: ['nose_nose-point-width-decr'],
  noseLong: ['nose_nose-scale-depth-incr'],
  noseShort: ['nose_nose-scale-depth-decr'],
  noseFlare: ['nose_nose-flaring-incr'],
  noseTall: ['nose_nose-scale-vert-incr'],
  chinOut: ['chin_chin-prominent-incr'],
  chinIn: ['chin_chin-prominent-decr'],
  chinWide: ['chin_chin-width-incr'],
  chinNarrow: ['chin_chin-width-decr'],
  chinBones: ['chin_chin-bones-incr'],
  headSquare: ['head_head-square'],
  headOval: ['head_head-oval'],
  headRound: ['head_head-round'],
  headLean: ['head_head-fat-decr'],
  headFull: ['head_head-fat-incr'],
  mouthWide: ['mouth_mouth-scale-horiz-incr'],
  mouthNarrow: ['mouth_mouth-scale-horiz-decr'],
  lowerLipFull: ['mouth_mouth-lowerlip-volume-incr'],
  lowerLipThin: ['mouth_mouth-lowerlip-volume-decr'],
  upperLipFull: ['mouth_mouth-upperlip-volume-incr'],
  upperLipThin: ['mouth_mouth-upperlip-volume-decr'],
  cheekBones: ['cheek_l-cheek-bones-incr', 'cheek_r-cheek-bones-incr'],
  cheekFlat: ['cheek_l-cheek-bones-decr', 'cheek_r-cheek-bones-decr'],
  cheekHollow: ['cheek_l-cheek-volume-decr', 'cheek_r-cheek-volume-decr'],
  browsDown: ['eyebrows_eyebrows-angle-down'],
  browsUp: ['eyebrows_eyebrows-angle-up'],
  browsLow: ['eyebrows_eyebrows-trans-down'],
  eyesNarrow: ['eyes_l-eye-height2-decr', 'eyes_r-eye-height2-decr'],
  eyeBags: ['eyes_l-eye-bag-incr', 'eyes_r-eye-bag-incr'],
  foreheadOut: ['forehead_forehead-trans-forward'],
  muscle: ['macrodetails_universal-male-young-maxmuscle-averageweight'],
};
const morphs: Record<string, { index: number[]; delta: number[]; eyes: number[][] }> = {};
let caucasian: { sum: Map<number, V3>; eyes: V3[] } | null = null;
for (const [name, files] of Object.entries(MORPHS)) {
  const sum = new Map<number, V3>();
  // How far the shape moves each eyeball (the mean of its helper's offsets): the lids move with it
  const eyeMove = [eyeR, eyeL].map(() => [0, 0, 0] as V3);
  for (const f of files) for (const [i, d] of target(f)) {
    [eyeR, eyeL].forEach((e, side) => {
      if (!e.ids.includes(i)) return;
      const g = deltaToGame(d);
      for (let k = 0; k < 3; k++) eyeMove[side][k] += g[k] / e.ids.length;
    });
    const k = posOf.get(i);
    if (k === undefined) continue;
    const g = deltaToGame(d);
    const s = sum.get(k) ?? [0, 0, 0];
    sum.set(k, [s[0] + g[0], s[1] + g[1], s[2] + g[2]]);
  }
  // Anchored at the eyes: the macro shapes (ethnic, muscle) change the body's height too, moving
  // the whole head; take that away, so that a face never slides under its helmet
  const shift: V3 = [0, 1, 2].map((k) => (eyeMove[0][k] + eyeMove[1][k]) / 2) as V3;
  for (const [k, d] of sum) sum.set(k, [d[0] - shift[0], d[1] - shift[1], d[2] - shift[2]]);
  for (const m of eyeMove) for (let k = 0; k < 3; k++) m[k] -= shift[k];
  // The ethnic shapes' weights always add up to nothing (the neutral head has a third of each), so
  // two differences from the first carry them all
  if (name === 'caucasian') {
    caucasian = { sum, eyes: eyeMove };
    continue;
  }
  if (name === 'african' || name === 'asian') {
    for (const [k, d] of caucasian!.sum) {
      const s2 = sum.get(k) ?? [0, 0, 0];
      sum.set(k, [s2[0] - d[0], s2[1] - d[1], s2[2] - d[2]]);
    }
    eyeMove.forEach((m, side) => { for (let k = 0; k < 3; k++) m[k] -= caucasian!.eyes[side][k]; });
  }
  const index: number[] = [], delta: number[] = [];
  for (const [k, d] of [...sum].sort((a, b) => a[0] - b[0])) {
    if (Math.hypot(...d) < 1e-4) continue; // (under a tenth of a millimetre: nothing you could see)
    index.push(k);
    delta.push(...d);
  }
  morphs[name] = { index, delta, eyes: eyeMove.map((m) => m.map((x) => +x.toFixed(5))) };
}

// ---- The head's radius by azimuth and height --------------------------------------------------

const RU = 72, RY = 56;
const yLo = Math.min(...positions.map((p) => p[1])), yHi = Math.max(...positions.map((p) => p[1]));
const radius = new Int16Array(RU * RY);
for (let j = 0; j < RY; j++) {
  const y = yLo + ((yHi - yLo) * (j + 0.5)) / RY;
  for (let i = 0; i < RU; i++) {
    const u = -Math.PI + (2 * Math.PI * i) / RU;
    const d: V3 = [Math.sin(u), 0, -Math.cos(u)];
    let far = 0;
    for (const [a, b, c] of tris) {
      // the outermost crossing of a ray out from the head's axis
      const A = positions[a], B = positions[b], C = positions[c];
      if (Math.max(A[1], B[1], C[1]) < y || Math.min(A[1], B[1], C[1]) > y) continue;
      const e1 = sub(B, A), e2 = sub(C, A), p = cross(d, e2), det = dot(e1, p);
      if (Math.abs(det) < 1e-12) continue;
      const s = sub([0, y, 0], A), uu = dot(s, p) / det;
      if (uu < 0 || uu > 1) continue;
      const q = cross(s, e1), w = dot(d, q) / det;
      if (w < 0 || uu + w > 1) continue;
      const t = dot(e2, q) / det;
      if (t > far) far = t;
    }
    radius[j * RU + i] = Math.round(far * 1e4); // tenths of a millimetre
  }
}

// ---- Write ------------------------------------------------------------------------------------

const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const q16 = (xs: number[], scale: number) => Int16Array.from(xs, (x) => Math.round(x * scale));
const flat = (xs: number[][]) => xs.flat();
const POS = 1e5; // positions and deltas in hundredths of a millimetre
const out = `// Generated by tools/head/build.ts from MakeHuman's base mesh and targets (hm08), released under
// CC0 1.0 by the MakeHuman project (https://github.com/makehumancommunity/makehuman). Do not edit:
// run the tool again. The soldiers' heads (soldierHead.ts): base64 of little-endian arrays.
/* eslint-disable */
export const HEAD_DATA = {
  /** Positions (Int16 x 3, 1/${POS} m) in the head's space: metres, the face towards -z, +x right. */
  positions: '${b64(q16(flat(positions), POS))}',
  /** Per drawn vertex: its position (Uint16) and UV (Uint16 x 2, /65535) on the head's own layout. */
  vertexPosition: '${b64(Uint16Array.from(drawPos))}',
  uv: '${b64(Uint16Array.from(flat(uv), (x) => Math.round(x * 65535)))}',
  /** Triangles (Uint16 x 3, drawn vertices), wound to face out. */
  index: '${b64(Uint16Array.from(index))}',
  /** Per position: ambient occlusion (Uint8, 255 open) within ${AO_RANGE * 100} cm, and cavity (Int8, + hollow). */
  ao: '${b64(ao)}',
  cavity: '${b64(cavity)}',
  /** Shape changes (african and asian: as differences from caucasian): positions (Uint16; none: all of them) and their offsets (Int8 x 3, times scale: metres), and how far each moves the eyeballs (metres, the right's first). */
  morphs: {
${Object.entries(morphs)
  .map(([n, m]) => {
    const scale = Math.max(...m.delta.map(Math.abs)) / 127;
    const all = m.index.length === P && m.index.every((k, i) => k === i); // every position, in order: left out
    return `    ${n}: { index: '${all ? '' : b64(Uint16Array.from(m.index))}', scale: ${scale.toExponential(4)}, delta: '${b64(Int8Array.from(m.delta, (x) => Math.round(x / scale)))}', eyes: ${JSON.stringify(m.eyes)} },`;
  })
  .join('\n')}
  },
  /** The eyeballs' centres and radii, the right eye's first (metres). */
  eyes: ${JSON.stringify(eyes.map((e) => [...e.c.map((x) => +x.toFixed(5)), +e.r.toFixed(5)]))},
  /** Eyelash cards, right then left: each vertex an offset (Int16 x 3, 1/${POS} m) from a skin position (Uint16), its UV (along the lid, out from it; Uint8 x 2) and triangles (Uint16 x 3). */
  lashes: [${[lashR, lashL].map((l) => `{ anchor: '${b64(Uint16Array.from(l.anchor))}', offset: '${b64(q16(flat(l.offset), POS))}', uv: '${b64(Uint8Array.from(flat(l.uv), (x) => Math.round(x * 255)))}', index: '${b64(Uint16Array.from(l.index))}' }`).join(', ')}],
  /** The head's outermost radius (Int16, 1/10 mm) from its vertical axis, by azimuth (${RU} from -π, 0 ahead, + right) and height (${RY} from ${yLo.toFixed(4)} to ${yHi.toFixed(4)} m). */
  radius: { u: ${RU}, y: ${RY}, y0: ${yLo.toFixed(5)}, y1: ${yHi.toFixed(5)}, data: '${b64(radius)}' },
};
`;
writeFileSync(OUT, out);
console.log(`head: ${P} positions, ${drawPos.length} vertices, ${index.length / 3} triangles; uv span ${span.toFixed(3)}; eyes ${JSON.stringify(eyes)}; ${(out.length / 1024).toFixed(0)} KB`);
console.log('morphs', Object.entries(morphs).map(([n, m]) => `${n}:${m.index.length}`).join(' '));
console.log('z front/back', zFront, zBack, 'y range', yLo, yHi);
