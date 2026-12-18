// The skin of the soldiers' faces, and their hair: textures painted on the head's own layout
// (soldierHead.ts, MakeHuman's UVs), from the neutral head's shape (each texel's place on it, and
// the creases' shadow baked per vertex by tools/head/build.ts), and the skin's and hair's shading.
//
//  - faceTint: the colour, a multiplier of the skin tone: the creases' shadow (warmer than the
//    light: it has gone through skin), redder nose, cheeks, ears and chin, a cooler beard zone,
//    darker lids, the lips, mottling and freckles.
//  - faceSurface: G the roughness (an oilier forehead and nose, drier cheeks, wet lips), R how much
//    shine the creases leave.
//  - hairTexture: where hair grows, per facial-hair style: R eyebrows, G short hair, B the beard
//    (a clean shave's shadow, stubble, a beard). The skin mixes the hair colour in by them; the fur
//    shells (withFur) grow from them.
//  - pores, strands (each hair's length, tiled), lashes, and the eyes (eyeTexture: per colour).
//
// The textures are made once, all together the first time a soldier is made (faceTextures: as the
// game starts, so no soldier joining later stalls a frame), and shared; each soldier's materials
// take a clone of a `map` (Soldier.dispose disposes maps), which shares its image.
//
// withSkin: light that wraps round into the shadow side, redder (light scattered under the skin),
// through thin parts lit from behind (the ears), a dimmer shine than plastic's (F0 0.025) with a
// second, sharper lobe. withFur: shells that keep a texel only where its hair reaches that high.
import * as THREE from 'three';
import { FUR_STEPS, gauss, headBase, IRIS_COLOURS, smooth, type HairAt } from './soldierHead';

const SIZE = 512;

// ---- Noise ----------------------------------------------------------------------------------

function hash(x: number, y: number, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise, 0..1, smooth, with a feature about every unit. */
function noise(x: number, y: number, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const fbm = (x: number, y: number, seed = 0) => (noise(x, y, seed) * 4 + noise(x * 2.1, y * 2.1, seed + 1) * 2 + noise(x * 4.3, y * 4.3, seed + 2)) / 7;

// ---- The head's layout, baked from its shape -------------------------------------------------

interface Bake {
  covered: Uint8Array; // 1 where a triangle covers the texel, 2 filled in beside one
  u: Float32Array; // each texel's azimuth (0 ahead, + right) and height on the head
  y: Float32Array;
  z: Float32Array; // ...and depth (towards -z is the face)
  ao: Float32Array; // the creases' shadow (1 open)
  cavity: Float32Array; // + in a hollow
}

let baked: Bake | null = null;
/** Each texel of the head's layout: where it is on the neutral head, and its baked shadow (filled a few texels past each piece's edge, for the mipmaps). */
export function headBake(): Bake {
  if (baked) return baked;
  const hb = headBase();
  const N = SIZE * SIZE;
  const covered = new Uint8Array(N), u = new Float32Array(N), y = new Float32Array(N), z = new Float32Array(N), ao = new Float32Array(N), cavity = new Float32Array(N);
  const px = new Float32Array(N), pz = new Float32Array(N);
  const idx = hb.index, vp = hb.vertexPosition, uv = hb.uv, P = hb.positions;
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    const sx = v.map((i) => uv[i * 2] * SIZE - 0.5), sy = v.map((i) => uv[i * 2 + 1] * SIZE - 0.5);
    const x0 = Math.max(0, Math.floor(Math.min(...sx))), x1 = Math.min(SIZE - 1, Math.ceil(Math.max(...sx)));
    const y0 = Math.max(0, Math.floor(Math.min(...sy))), y1 = Math.min(SIZE - 1, Math.ceil(Math.max(...sy)));
    const det = (sx[1] - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (sy[1] - sy[0]);
    if (Math.abs(det) < 1e-9) continue;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const b1 = ((tx - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (ty - sy[0])) / det;
      const b2 = ((sx[1] - sx[0]) * (ty - sy[0]) - (tx - sx[0]) * (sy[1] - sy[0])) / det;
      const b0 = 1 - b1 - b2;
      if (b0 < -0.02 || b1 < -0.02 || b2 < -0.02) continue;
      const k = ty * SIZE + tx;
      const w = [b0, b1, b2];
      let X = 0, Y = 0, Z = 0, A = 0, C = 0;
      for (let j = 0; j < 3; j++) {
        const q = vp[v[j]];
        X += P[q * 3] * w[j];
        Y += P[q * 3 + 1] * w[j];
        Z += P[q * 3 + 2] * w[j];
        A += hb.ao[q] * w[j];
        C += hb.cavity[q] * w[j];
      }
      covered[k] = 1;
      px[k] = X;
      y[k] = Y;
      pz[k] = Z;
      ao[k] = A;
      cavity[k] = C;
    }
  }
  for (let k = 0; k < N; k++) {
    u[k] = Math.atan2(px[k], -pz[k]);
    z[k] = pz[k];
  }
  // Fill a few texels past each piece's edge from their neighbours
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let pass = 0; pass < 6; pass++) {
    const was = covered.slice();
    for (let ty = 0; ty < SIZE; ty++) for (let tx = 0; tx < SIZE; tx++) {
      const k = ty * SIZE + tx;
      if (was[k]) continue;
      for (const [dx, dy] of SIDES) {
        const x = tx + dx, yy = ty + dy;
        if (x < 0 || yy < 0 || x >= SIZE || yy >= SIZE) continue;
        const j = yy * SIZE + x;
        if (!was[j]) continue;
        covered[k] = 2;
        u[k] = u[j];
        y[k] = y[j];
        z[k] = z[j];
        ao[k] = ao[j];
        cavity[k] = cavity[j];
        break;
      }
    }
  }
  return (baked = { covered, u, y, z, ao, cavity });
}

// ---- Where things are on the face (the neutral head: tools/head/build.ts's landmarks) --------

const EYE_U = 0.366, EYE_Y = 0.011; // the eyes' azimuth and height
const MOUTH_Y = -0.062; // the line of the mouth
const MOUTH_U = 0.23; // its corners' azimuth

/** The lips: 1 on them, fading over their edge. */
export function lipMask(u: number, y: number) {
  const au = Math.abs(u);
  const mouth = MOUTH_Y - 0.0015 * smooth(0.12, MOUTH_U, au); // the corners turn a little down
  const wu = Math.max(0, 1 - (au / (MOUTH_U + 0.01)) ** 2), wl = Math.max(0, 1 - (au / (MOUTH_U - 0.01)) ** 2);
  const top = mouth + 0.0072 * Math.sqrt(wu) + 0.0012 * gauss(au - 0.05, 0.035) - 0.0009 * gauss(u, 0.02); // with a cupid's bow
  const bottom = mouth - 0.0092 * Math.pow(wl, 0.6);
  const edge = 0.0012;
  return smooth(top + edge, top - edge, y) * smooth(bottom - edge, bottom + edge, y) * smooth(MOUTH_U + 0.04, MOUTH_U - 0.01, au);
}

/** Where a beard grows: the jaw and under it, the cheeks below the cheekbones, the chin and above the lip, not on the lips. */
export function beardMask(u: number, y: number) {
  const au = Math.abs(u);
  if (au > 1.6) return 0;
  const edge = curveAt([[0, -0.042], [0.2, -0.044], [0.32, -0.047], [0.5, -0.036], [0.8, -0.024], [1.1, -0.008], [1.3, 0.012], [1.4, 0.016]], au);
  const low = curveAt([[0, -0.135], [0.6, -0.125], [1.0, -0.11], [1.3, -0.085], [1.45, -0.06]], au); // down the throat, and behind the jaw
  let m = smooth(edge + 0.007, edge - 0.006, y) * smooth(low - 0.012, low + 0.006, y) * smooth(1.5, 1.34, au);
  m *= 1 - Math.min(1, 1.5 * lipMask(u, y) + 0.8 * lipMask(u, y + 0.0025) + 0.8 * lipMask(u, y - 0.0025)); // the lips stay bare
  return m;
}

/** Short hair: the sides and back of the head, above and behind the ears, and the sideburns. */
export function hairMask(u: number, y: number) {
  const au = Math.abs(u);
  const low = curveAt([[1.2, 0.04], [1.3, 0.012], [1.38, 0.0], [1.46, 0.03], [1.62, 0.04], [1.8, 0.02], [2.1, -0.025], [2.6, -0.06], [Math.PI, -0.07]], au);
  return smooth(1.16, 1.32, au) * smooth(low - 0.006, low + 0.008, y);
}

/** The eyebrows: thick at their heads by the nose, tapering out to their tails. */
function browMask(u: number, y: number) {
  const au = Math.abs(u);
  const middle = 0.0255 + 0.0038 * gauss(au - 0.42, 0.18) - 0.0025 * smooth(0.52, 0.7, au); // an arch, highest two thirds out
  const half = 0.0036 * (1 - 0.6 * smooth(0.25, 0.66, au));
  const along = smooth(0.07, 0.14, au) * smooth(0.7, 0.6, au);
  return smooth(half, half * 0.45, Math.abs(y - middle - 0.0008 * smooth(0.25, 0.1, au))) * along;
}

function curveAt(keys: [number, number][], x: number) {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [x0, y0] = keys[i], [x1, y1] = keys[i + 1];
    if (x <= x1) {
      const t = (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t * t * (3 - 2 * t);
    }
  }
  return keys[keys.length - 1][1];
}

/** 0..1 to a texel's byte. */
const byte = (c: number) => Math.round(Math.max(0, Math.min(1, c)) * 255);

// ---- The face's zones, worked out once for every texture ----------------------------------------

interface Zones {
  beard: Float32Array; // beardMask
  lip: Float32Array; // lipMask
  brow: Float32Array; // browMask
  scalp: Float32Array; // hairMask, its density varying
  grain: Float32Array; // a soft variation, 0..1, about a centimetre across
}
let zoned: Zones | null = null;
function zones(): Zones {
  if (zoned) return zoned;
  const b = headBake();
  const N = SIZE * SIZE;
  const z: Zones = { beard: new Float32Array(N), lip: new Float32Array(N), brow: new Float32Array(N), scalp: new Float32Array(N), grain: new Float32Array(N) };
  for (let k = 0; k < N; k++) {
    if (!b.covered[k]) continue;
    const u = b.u[k], y = b.y[k], au = Math.abs(u), x = u * 0.09;
    z.grain[k] = fbm(x / 0.01, y / 0.01, 53);
    if (y < 0.03 && au < 1.7) {
      z.lip[k] = au < 0.4 ? lipMask(u, y) : 0;
      z.beard[k] = beardMask(u, y);
    }
    if (au < 0.75 && y > 0.012 && y < 0.04) z.brow[k] = browMask(u, y);
    if (au > 1.1) z.scalp[k] = hairMask(u, y) * (0.8 + 0.2 * z.grain[k]);
  }
  return (zoned = z);
}

// ---- The skin -------------------------------------------------------------------------------

let tint: THREE.DataTexture | null = null;
/** The face's colour, a multiplier of the skin tone (rgb, linear). */
export function faceTint() {
  if (tint) return tint;
  const b = headBake(), z = zones();
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let k = 0; k < SIZE * SIZE; k++) {
    if (!b.covered[k]) {
      data.set([200, 170, 160, 255], k * 4);
      continue;
    }
    const u = b.u[k], y = b.y[k], au = Math.abs(u);
    const x = u * 0.09; // metres round the face, about
    let r = 1, g = 1, bl = 1;
    // Redder where the blood is near the surface: nose, cheeks, ears, chin, the lids
    const ear = smooth(1.38, 1.5, au) * smooth(1.9, 1.75, au) * smooth(-0.045, -0.03, y) * smooth(0.05, 0.035, y);
    const red = Math.min(1.2, 0.9 * gauss(u, 0.1) * gauss(y + 0.026, 0.014) + 0.6 * gauss(au - 0.6, 0.22) * gauss(y + 0.02, 0.017) + 0.7 * ear + 0.35 * gauss(u, 0.25) * gauss(y + 0.092, 0.012) + 0.35 * gauss(au - EYE_U, 0.15) * gauss(y - EYE_Y, 0.009) + 0.45 * (fbm(x / 0.02, y / 0.02, 5) - 0.4));
    r *= 1 - 0.02 * Math.max(0, red);
    g *= 1 - 0.13 * Math.max(0, red);
    bl *= 1 - 0.14 * Math.max(0, red);
    // A yellower forehead; a cooler, greyer beard zone
    bl *= 1 - 0.05 * smooth(0.025, 0.045, y) * smooth(1.6, 0.8, au);
    const beard = z.beard[k];
    r *= 1 - 0.06 * beard;
    g *= 1 - 0.035 * beard;
    bl *= 1 - 0.01 * beard;
    // Mottling, freckles and small marks
    const m = 1 + 0.08 * (fbm(x / 0.008, y / 0.008, 9) - 0.5) + 0.04 * (noise(x / 0.0015, y / 0.0015, 3) - 0.5);
    const speck = noise(x / 0.0011, y / 0.0011, 13);
    const freckle = speck > 0.86 ? 0.06 * (speck - 0.86) / 0.14 : 0;
    r *= m * (1 - freckle * 0.6);
    g *= m * (1 - freckle);
    bl *= m * (1 - freckle * 1.1);
    // The lips: a muted rose, a little darker than the skin
    const lip = z.lip[k];
    r += (0.86 - r) * lip;
    g += (0.68 - g) * lip;
    bl += (0.69 - bl) * lip;
    // The creases' shadow, kept warmer (the light in them has gone through skin), and more in hollows
    const ao = Math.pow(b.ao[k], 1.3) * (1 - 0.25 * Math.max(0, b.cavity[k])) * (1 + 0.06 * Math.max(0, -b.cavity[k]));
    const o = Math.max(0.25, Math.min(1.04, ao));
    r *= Math.pow(o, 0.75);
    g *= Math.pow(o, 1.0);
    bl *= Math.pow(o, 1.1);
    // Under the helmet's brim, a little shade
    const brim = 1 - 0.2 * smooth(0.035, 0.055, y) * smooth(1.9, 1.2, au);
    data[k * 4] = byte(r * brim);
    data[k * 4 + 1] = byte(g * brim);
    data[k * 4 + 2] = byte(bl * brim);
    data[k * 4 + 3] = 255;
  }
  return (tint = texture(data, SIZE, SIZE));
}

let surface: THREE.DataTexture | null = null;
/** G: the skin's roughness; R: its shine, less in the creases; B: how thin it is (light through it from behind): the ears, the nose's tip. */
export function faceSurface() {
  if (surface) return surface;
  const b = headBake(), z = zones();
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let k = 0; k < SIZE * SIZE; k++) {
    if (!b.covered[k]) {
      data.set([0, 184, 15, 255], k * 4); // (between the layout's pieces: as a cheek, for the mipmaps)
      continue;
    }
    const u = b.u[k], y = b.y[k], au = Math.abs(u);
    let rough = 0.72;
    rough -= 0.08 * Math.max(gauss(u, 0.6) * smooth(0.015, 0.035, y), gauss(u, 0.12) * gauss(y + 0.015, 0.025)); // the oily T: forehead and nose
    rough += 0.06 * gauss(au - 0.6, 0.22) * gauss(y + 0.02, 0.02); // drier cheeks
    rough += 0.08 * z.beard[k]; // stubble scatters the light
    rough += (0.36 - rough) * z.lip[k]; // wet lips
    rough += 0.08 * (z.grain[k] - 0.5);
    const shine = Math.pow(Math.max(0, b.ao[k]), 2) * (1 - 0.4 * Math.max(0, b.cavity[k]));
    const ear = smooth(1.36, 1.48, au) * smooth(1.95, 1.8, au) * smooth(-0.05, -0.035, y) * smooth(0.055, 0.04, y);
    const thin = Math.min(1, 0.06 + ear + 0.3 * gauss(u, 0.08) * gauss(y + 0.03, 0.008));
    data.set([Math.round(Math.min(1, shine) * 255), Math.round(Math.min(1, rough) * 255), Math.round(thin * 255), 255], k * 4);
  }
  return (surface = texture(data, SIZE, SIZE));
}

// ---- Hair -----------------------------------------------------------------------------------

const hairTextures: THREE.DataTexture[] = [];
/**
 * Where hair grows, for a soldier with `facialHair` (0 clean-shaven .. 3 a full beard): R its
 * eyebrows, G short hair, B the beard zone (a clean shave's shadow, stubble's specks, a beard thick
 * inside and thinning over its edge). Each 0..1.
 */
export function hairTexture(facialHair: number) {
  if (hairTextures[facialHair]) return hairTextures[facialHair];
  const z = zones();
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let k = 0; k < SIZE * SIZE; k++) {
    const brow = Math.min(1, 1.05 * z.brow[k]), scalp = z.scalp[k], bm = z.beard[k];
    // Shaved: its shadow; stubble: denser (the specks are the strands, in the shader); a beard: thick inside, thinning over its edge, hair by hair (withFur)
    const beard = facialHair === 0 ? 0.22 * bm : facialHair === 1 ? 0.55 * bm * (0.85 + 0.15 * z.grain[k]) : smooth(0, facialHair === 2 ? 0.95 : 0.8, bm) * (0.8 + 0.2 * z.grain[k]);
    data[k * 4] = byte(brow);
    data[k * 4 + 1] = byte(scalp);
    data[k * 4 + 2] = byte(beard);
    data[k * 4 + 3] = 255;
  }
  return (hairTextures[facialHair] = texture(data, SIZE, SIZE));
}

/** Reads a hair texture (CPU) at a point of the head's layout, for growing the fur shells (soldierHead.addHead). */
export function hairAt(t: THREE.DataTexture): HairAt {
  const d = t.image.data as Uint8Array;
  return (u, v) => {
    const x = Math.min(SIZE - 1, Math.max(0, Math.round(u * SIZE - 0.5))), y = Math.min(SIZE - 1, Math.max(0, Math.round(v * SIZE - 0.5)));
    const k = (y * SIZE + x) * 4;
    return { brow: d[k] / 255, scalp: d[k + 1] / 255, beard: d[k + 2] / 255 };
  };
}

/** How many times the strands are tiled over the head's layout (about a metre of skin): a hair about every 0.15 mm. */
export const SKIN_STRANDS = 52;

let strands: THREE.DataTexture | null = null;
/** Each hair at a point, tiled over the head's layout (withFur): R its length (0..1), in clumps; G its shade; B where it still grows as the hair thins out (it grows where the hair's density is above it). */
export function strandTexture() {
  if (strands) return strands;
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const clump = 0.5 + 0.5 * noise(((c / n) * 16) % 16, ((r / n) * 16) % 16, 93); // wraps every 16
    const len = hash(c, r, 91) < 0.82 ? 0.35 + 0.65 * hash(c, r, 92) * clump + 0.2 * clump : 0; // some gaps
    const shade = 0.55 + 0.6 * hash(c, r, 94); // some hairs lighter, some darker
    data.set([Math.round(Math.min(1, len) * 255), Math.round(shade * 255), Math.round(hash(c, r, 95) * 255), 255], (r * n + c) * 4);
  }
  strands = texture(data, n, n);
  strands.wrapS = strands.wrapT = THREE.RepeatWrapping;
  strands.minFilter = THREE.NearestMipmapLinearFilter;
  strands.magFilter = THREE.NearestFilter;
  return strands;
}

let brows: THREE.DataTexture | null = null;
/**
 * Eyebrow hairs (R: 0..1), tiled over the brows (withSkin): short strokes a texel thick, lying
 * along the brow and a little up, some crossing; wraps at its edges.
 */
export function browTexture() {
  if (brows) return brows;
  const n = 128;
  const v = new Float32Array(n * n);
  for (let i = 0; i < 900; i++) {
    const x0 = hash(i, 1, 111) * n, y0 = hash(i, 2, 111) * n, len = 7 + 9 * hash(i, 3, 111);
    const a = Math.PI / 2 + 0.3 + 0.35 * (hash(i, 4, 111) - 0.5); // (the layout runs up the brows: this lies along them)
    const bend = (hash(i, 5, 111) - 0.5) * 0.4, shade = 0.55 + 0.45 * hash(i, 6, 111);
    for (let t = 0; t <= len; t += 0.5) {
      const ang = a + bend * (t / len);
      const x = Math.round(x0 + Math.cos(ang) * t), y = Math.round(y0 + Math.sin(ang) * t);
      const k = (((y % n) + n) % n) * n + (((x % n) + n) % n);
      v[k] = Math.max(v[k], shade * (1 - 0.6 * (t / len)));
    }
  }
  const data = new Uint8Array(n * n * 4);
  for (let k = 0; k < n * n; k++) data.set([Math.round(v[k] * 255), 0, 0, 255], k * 4);
  brows = texture(data, n, n);
  brows.wrapS = brows.wrapT = THREE.RepeatWrapping;
  return brows;
}

let lashes: THREE.DataTexture | null = null;
/**
 * Eyelashes (alpha) on MakeHuman's lash cards' layout: the upper lashes rooted at v 0.14 and
 * reaching up to 0.42, the lower ones, fewer, shorter and fainter, rooted at 0.9 and reaching down
 * to 0.76. Hairs a texel (about 0.2 mm) thick, curling, thinning to their tips.
 */
export function lashTexture() {
  if (lashes) return lashes;
  const w = 256, h = 128;
  const data = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) data.set([14, 11, 10, 0], k * 4);
  const hair = (i: number, root: number, tip: number, alpha: number, seed: number) => {
    const x0 = hash(i, 1, seed) * w, reach = 0.55 + 0.45 * hash(i, 2, seed), lean = (hash(i, 3, seed) - 0.5) * 10;
    const steps = Math.ceil(Math.abs(tip - root) * h * reach);
    for (let s2 = 0; s2 <= steps; s2++) {
      const t = s2 / Math.max(1, steps);
      const x = Math.round(x0 + lean * t * t), y = Math.round((root + (tip - root) * reach * t) * h);
      if (y < 0 || y >= h) continue;
      const k = (y * w + (((x % w) + w) % w)) * 4 + 3;
      data[k] = Math.max(data[k], Math.round(255 * alpha * (1 - 0.75 * t)));
    }
  };
  // Thicker towards the middle of the lid
  for (let i = 0; i < 110; i++) hair(i, 0.14, 0.4, 0.8, 101);
  for (let i = 0; i < 40; i++) hair(i, 0.9, 0.8, 0.45, 103);
  return (lashes = texture(data, w, h));
}

let pores: THREE.DataTexture | null = null;
/** A height map of pores and fine creases, to tile over the face (a bump map). */
export function poreTexture() {
  if (pores) return pores;
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const w = (x: number, y: number, p: number, seed: number) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const at = (i: number, j: number) => hash(((i % p) + p) % p, ((j % p) + p) % p, seed);
      const a = at(xi, yi), b = at(xi + 1, yi), cc = at(xi, yi + 1), d = at(xi + 1, yi + 1);
      return a + (b - a) * sx + (cc - a) * sy + (a - b - cc + d) * sx * sy;
    };
    const field = w((c / n) * 16, (r / n) * 16, 16, 61);
    const pit = Math.pow(w((c / n) * 64, (r / n) * 64, 64, 63), 3);
    const v = 0.55 + 0.25 * field - 0.5 * pit;
    const b = Math.round(Math.max(0, Math.min(1, v)) * 255);
    data.set([b, b, b, 255], (r * n + c) * 4);
  }
  pores = texture(data, n, n);
  pores.wrapS = pores.wrapT = THREE.RepeatWrapping;
  pores.repeat.set(14, 14);
  return pores;
}

/** Every shared texture of the head, made the first time it is asked for (see the top of the file). */
export function faceTextures() {
  return {
    tint: faceTint(),
    surface: faceSurface(),
    hair: [0, 1, 2, 3].map(hairTexture),
    pores: poreTexture(),
    strands: strandTexture(),
    lashes: lashTexture(),
    brows: browTexture(),
    eyes: IRIS_COLOURS.map(eyeTexture),
  };
}

// ---- Eyes -----------------------------------------------------------------------------------

const eyes = new Map<number, THREE.DataTexture>();
/**
 * An eyeball's colour (sRGB) on its sphere's UVs (the pole, the middle of the iris, looking
 * ahead): the pupil; the iris in `iris`, streaked out from the pupil with darker crypts, lighter
 * round it, a dark ring at its edge; the white, never quite white, pinker and veined towards the
 * corners; the upper lid's and lashes' shadow over the top.
 */
export function eyeTexture(iris: number) {
  const done = eyes.get(iris);
  if (done) return done;
  const n = 256;
  const ic = [((iris >> 16) & 255) / 255, ((iris >> 8) & 255) / 255, (iris & 255) / 255];
  const r0 = headBase().eyes[0][3] * 0.97;
  const IRIS = Math.asin(0.0059 / r0) / (Math.PI / 180), PUPIL = Math.asin(0.0017 / r0) / (Math.PI / 180); // degrees from the pole
  const data = new Uint8Array(n * n * 4);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const phi = ((c + 0.5) / n) * Math.PI * 2, theta = (1 - (r + 0.5) / n) * Math.PI;
    const deg = theta / (Math.PI / 180);
    const up = Math.sin(phi) * Math.sin(theta); // + towards the top of the eye
    let col: number[];
    if (deg < IRIS + 1) {
      const fibres = 0.68 + 0.32 * noise(phi * 30, deg * 0.4, 71) * (0.6 + 0.4 * noise(phi * 90, deg * 1.2, 73));
      const crypts = 1 - 0.3 * Math.max(0, noise(phi * 12, deg * 0.5, 75) - 0.6) / 0.4;
      const collar = 1 + 0.4 * gauss(deg - PUPIL * 1.9, PUPIL * 0.5); // lighter round the pupil
      const limbus = 1 - 0.7 * smooth(IRIS * 0.78, IRIS, deg); // the dark ring
      const k = fibres * crypts * collar * limbus;
      col = ic.map((v) => v * k);
      const pupil = smooth(PUPIL + 0.6, PUPIL - 0.4, deg);
      col = col.map((v) => v + (0.02 - v) * pupil);
    } else col = [0, 0, 0];
    const white = smooth(IRIS - 0.5, IRIS + 1, deg);
    if (white > 0) {
      const vein = 0.08 * smooth(IRIS + 8, 70, deg) * Math.max(0, noise(phi * 25, deg * 0.25, 79) - 0.4);
      const corner = Math.abs(Math.cos(phi)) * smooth(IRIS + 5, 55, deg);
      const w = [0.8 - 0.05 * corner, 0.76 - 0.14 * corner - vein, 0.72 - 0.15 * corner - vein];
      col = col.map((v, i) => v * (1 - white) + w[i] * white);
    }
    // The upper lid's shadow over the top, a little under the lower lid
    const shade = 1 - 0.5 * smooth(0.05, 0.42, up) - 0.12 * smooth(-0.2, -0.45, up);
    data.set([...col.map((v) => Math.round(Math.max(0, Math.min(1, v * shade)) * 255)), 255], (r * n + c) * 4);
  }
  const t = texture(data, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  eyes.set(iris, t);
  return t;
}

function texture(data: Uint8Array, w: number, h: number) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  t.userData.shared = true; // one for every soldier: Soldier.dispose leaves it alone
  return t;
}

// ---- The skin's shading ---------------------------------------------------------------------

// three's direct light, with the diffuse wrapped round into the shadow side (furthest in red,
// least in blue: the red light scattered under the skin), light through thin parts lit from
// behind, and a second, sharper lobe of shine
const skinLights = () =>
  THREE.ShaderChunk.lights_physical_pars_fragment // as it is when a material compiles
    .replace(
      'vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
      `PhysicalMaterial skinLobe = material;
	skinLobe.roughness = max( material.roughness * 0.5, 0.045 );
	vec3 specularBRDF = mix( BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material ), BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, skinLobe ), 0.2 );`,
    )
    .replace(
      'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
      `float skinNL = dot( geometryNormal, directLight.direction );
	vec3 skinWrap = vec3( 0.45, 0.2, 0.13 );
	vec3 skinIrradiance = saturate( ( vec3( skinNL ) + skinWrap ) / ( 1.0 + skinWrap ) ) * directLight.color;
	float skinBack = pow( saturate( dot( geometryViewDir, - directLight.direction ) ), 4.0 ) * skinThinHere;
	skinIrradiance += skinBack * directLight.color * vec3( 0.95, 0.3, 0.16 );
	reflectedLight.directDiffuse += skinIrradiance * diffuseBRDF * ( 1.0 - F );`,
    );
if (skinLights().split('skinWrap').length !== 4 || !skinLights().includes('skinLobe )')) throw new Error('skin shading: three.js lighting changed');

/**
 * Makes `m` shade as skin (see the top of the file). `thin`: how much light comes through it from
 * behind (0 none .. 1 an ear's; times the roughnessMap's blue, if it has one). `hair`: the hair texture and colour, mixed over the map. Use it
 * with a roughnessMap (faceSurface) for the shine's mask; without one it shines everywhere.
 */
export function withSkin<M extends THREE.MeshStandardMaterial>(m: M, thin: number, hair?: { texture: THREE.Texture; colour: THREE.Color; strands: THREE.Texture; brows: THREE.Texture }) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.skinThin = { value: thin };
    if (hair) {
      shader.uniforms.hairDensity = { value: hair.texture };
      shader.uniforms.hairColour = { value: hair.colour };
      shader.uniforms.hairStrands = { value: hair.strands };
      shader.uniforms.hairBrows = { value: hair.brows };
    }
    let f = shader.fragmentShader;
    f = f.replace('#include <common>', `#include <common>\nuniform float skinThin;\nfloat skinThinHere;${hair ? '\nuniform sampler2D hairDensity;\nuniform sampler2D hairStrands;\nuniform sampler2D hairBrows;\nuniform vec3 hairColour;' : ''}`);
    if (hair)
      f = f.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
	vec3 skinHair = texture2D( hairDensity, vMapUv ).rgb;
	float skinFine = texture2D( hairStrands, vMapUv * ${SKIN_STRANDS.toFixed(1)} ).r; // single hairs, about 0.2 mm apart
	float skinBrow = texture2D( hairBrows, vMapUv * ${(SKIN_STRANDS * 0.55).toFixed(1)} ).r; // the brows' hairs, along them
	float skinHairs = skinHair.r * mix( 0.5, 1.35, skinBrow ) + skinHair.g * mix( 0.45, 1.0, skinFine ) + skinHair.b * ( 0.3 + 0.45 * smoothstep( 0.45, 0.8, skinFine ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, hairColour, min( 0.92, skinHairs ) );`,
      );
    f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\tfloat skinShine = 1.0;\n\tskinThinHere = skinThin;\n\t#ifdef USE_ROUGHNESSMAP\n\t\tskinShine = texelRoughness.r;\n\t\tskinThinHere *= texelRoughness.b;\n\t#endif');
    f = f.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n\tmaterial.specularColor = vec3( 0.025 ) * skinShine;\n\tmaterial.specularColorBlended = material.specularColor;');
    f = f.replace('#include <lights_physical_pars_fragment>', skinLights());
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => (hair ? 'skin-hair' : 'skin');
  return m;
}

/**
 * Makes `m` (its colour the hair's) draw fur shells (soldierHead.furShells): a shell's height is
 * its UV's x / 2, rounded down, of FUR_STEPS; a texel stays only where a hair (strandTexture,
 * tiled `repeat` times over the head's layout) grows, fewer where `density` thins out, and reaches
 * that high. Darker towards the roots.
 */
export function withFur<M extends THREE.MeshStandardMaterial>(m: M, density: THREE.Texture, strandTex: THREE.Texture, repeat: number) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.furDensity = { value: density };
    shader.uniforms.furStrands = { value: strandTex };
    shader.uniforms.furRepeat = { value: repeat };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFurUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n\tvFurUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFurUv;\nuniform sampler2D furDensity;\nuniform sampler2D furStrands;\nuniform float furRepeat;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
	float furStep = floor( vFurUv.x * 0.5 );
	vec2 furUv = vec2( vFurUv.x - 2.0 * furStep, vFurUv.y );
	float furHeight = furStep / ${FUR_STEPS.toFixed(1)};
	vec3 furHas = texture2D( furDensity, furUv ).rgb;
	float furDense = max( furHas.r, max( furHas.g, furHas.b ) );
	vec3 furHair = texture2D( furStrands, furUv * furRepeat ).rgb;
	// Fewer hairs, and shorter, where it thins out. Far off, the strands' mipmaps average out to
	// grey: a dither in the screen's pixels keeps the edge thinning out there too
	float furDither = fract( sin( dot( gl_FragCoord.xy + furHeight * 17.0, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
	vec2 furTexels = fwidth( furUv ) * furRepeat * 128.0; // the strands' texels per pixel: over one, they blur together
	float furBlur = 0.7 * smoothstep( 0.6, 2.5, max( furTexels.x, furTexels.y ) );
	if ( furHair.r * mix( 0.6, 1.0, furDense ) < furHeight || mix( furHair.b, furDither, furBlur ) > furDense * 1.1 ) discard;
	diffuseColor.rgb *= mix( 0.4, 1.35, furHeight ) * furHair.g; // dark at the roots, lighter tips`,
      );
  };
  m.customProgramCacheKey = () => 'fur';
  return m;
}
