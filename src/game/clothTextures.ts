// Procedural cloth surfaces for the soldiers: the uniform's ripstop, the Cordura nylon of the gear,
// and the plate carrier's MOLLE webbing. Each is a set of maps (normal, roughness and, for the gear,
// a colour map that the material's colour tints) made once from tileable noise and shared. They
// tile in metres, as the soldiers' parts have box-projected UVs in metres (PartBuilder, projectUVs).
// Pure arithmetic, no canvas, so the tests can check them in Node.
import * as THREE from 'three';
import { camoTexture, camoTileLoaded } from './soldierLook';

function hash(i: number, j: number, seed: number) {
  let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise over the unit square: `cu` × `cv` cells. */
function noise(u: number, v: number, cu: number, cv: number, seed: number) {
  const x = u * cu, y = v * cv;
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const w = (a: number, m: number) => ((a % m) + m) % m;
  const h = (di: number, dj: number) => hash(w(i + di, cu), w(j + dj, cv), seed);
  const top = h(0, 0) + (h(1, 0) - h(0, 0)) * sx;
  const bot = h(0, 1) + (h(1, 1) - h(0, 1)) * sx;
  return top + (bot - top) * sy;
}

function fbm(u: number, v: number, cu: number, cv: number, octaves: number, seed: number) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(u, v, cu << o, cv << o, seed + o * 17);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Ridged noise: sharp creases where the noise crosses its middle (folds and wrinkles). */
const ridge = (n: number) => 1 - Math.abs(2 * n - 1);

/** A square field of `size` samples a side, from f(u, v) over the unit square. */
export function field(size: number, f: (u: number, v: number) => number) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = f(x / size, y / size);
  return h;
}

function dataTexture(data: Uint8Array, size: number) {
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** A tangent-space normal map from a height field (`strength`: slope scale). */
export function normalMap(h: Float32Array, size: number, strength: number) {
  const d = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 4;
      d[o] = (-dx / len) * 127.5 + 127.5;
      d[o + 1] = (-dy / len) * 127.5 + 127.5;
      d[o + 2] = (1 / len) * 127.5 + 127.5;
      d[o + 3] = 255;
    }
  return dataTexture(d, size);
}

/** A grey map: a roughness map (the material's roughness times this) or, `colour`, a colour map. */
export function greyMap(v: Float32Array, size: number, colour = false) {
  const d = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const g = Math.round(THREE.MathUtils.clamp(v[i], 0, 1) * 255);
    d.set([g, g, g, 255], i * 4);
  }
  const t = dataTexture(d, size);
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export type Cloth = 'ripstop' | 'cordura' | 'molle';

export interface ClothMaps {
  normal: THREE.Texture;
  rough: THREE.Texture;
  tile: number; // metres per repeat of the normal and roughness maps
  /** A grey colour map (the material's colour times this): wear, fading and grime. */
  colour?: THREE.Texture;
  colourTile?: number; // metres per repeat of the colour map
}

const made = new Map<Cloth, ClothMaps>();

/**
 * The maps of a kind of cloth (made once, then shared):
 * - ripstop: the uniform. A square grid of heavier threads every 6 mm over a fine weave, with
 *   folds and creases, and a roughness that varies where it is worn and grimy.
 * - cordura: pouches, belt, pads and pack. A coarse basket weave of thick nylon threads, scuffed,
 *   with a colour map of faded and dirty patches.
 * - molle: the plate carrier. Rows of 25 mm webbing 25 mm apart, sewn down every 38 mm (bar
 *   tacks), on Cordura; the gaps between the rows are shaded in its colour map.
 */
export function clothMaps(kind: Cloth): ClothMaps {
  const have = made.get(kind);
  if (have) return have;
  let maps: ClothMaps;
  switch (kind) {
    case 'ripstop': {
      const N = 512, TILE = 0.36, GRID = Math.round(TILE / 0.006); // 60 squares of 6 mm
      const line = (t: number) => Math.max(0, 1 - Math.abs(((t % 1) + 1) % 1 - 0.5) * 2 / 0.16); // a thread across the middle of a square
      maps = {
        normal: normalMap(
          field(N, (u, v) => {
            const grid = Math.max(line(u * GRID + 0.5), line(v * GRID + 0.5)); // the ripstop threads
            const weave = noise(u, v, 256, 256, 3); // the fine weave
            // Folds: long creases, mostly across the limbs (the parts are tall in v), and a few short ones
            const folds = ridge(fbm(u, v, 3, 7, 3, 5)) ** 3 * 2.2 + ridge(fbm(u, v, 9, 13, 2, 11)) ** 4 * 0.8;
            return 0.025 * grid + 0.04 * weave + folds * 0.22;
          }),
          N,
          4,
        ),
        rough: greyMap(field(N, (u, v) => 0.86 + 0.14 * fbm(u, v, 6, 6, 4, 21) - 0.08 * Math.max(0, fbm(u, v, 4, 4, 3, 23) - 0.6) * 4), N),
        tile: TILE,
      };
      break;
    }
    case 'cordura': {
      const N = 256, TILE = 0.04, THREADS = 32; // 1.25 mm threads, two by two
      maps = {
        normal: normalMap(
          field(N, (u, v) => {
            const iu = Math.floor(u * THREADS), iv = Math.floor(v * THREADS);
            const over = (Math.floor(iu / 2) + Math.floor(iv / 2)) % 2 === 0; // basket weave: pairs over, pairs under
            const fu = (u * THREADS) % 1, fv = (v * THREADS) % 1;
            const thread = over ? Math.sin(fu * Math.PI) : Math.sin(fv * Math.PI); // the thread on top, rounded
            return 0.5 * thread + 0.25 * (over ? 1 : 0) + 0.2 * noise(u, v, 64, 64, 7);
          }),
          N,
          3.2,
        ),
        rough: greyMap(field(N, (u, v) => 0.88 + 0.12 * fbm(u, v, 8, 8, 3, 13)), N),
        tile: TILE,
        ...wear(31),
      };
      break;
    }
    case 'molle': {
      // 3 rows (50.8 mm each: webbing and gap) by 4 bar tacks (38.1 mm apart)
      const N = 256, ROWS = 3, TACKS = 4, TILE = 0.1524;
      const band = (u: number, v: number) => {
        const f = (v * ROWS) % 1;
        const edge = 0.04;
        const on = THREE.MathUtils.smoothstep(f, 0.25 - edge, 0.25 + edge) * (1 - THREE.MathUtils.smoothstep(f, 0.75 - edge, 0.75 + edge));
        const g = (u * TACKS) % 1;
        const tack = Math.max(0, 1 - Math.min(g, 1 - g) / 0.035); // sewn down to the panel here
        return on * (1 - 0.6 * tack);
      };
      const weave = (u: number, v: number) => {
        const t = 96; // 1.6 mm threads
        return 0.5 + 0.25 * Math.sin(u * Math.PI * 2 * t) * Math.sin(v * Math.PI * 2 * t) + 0.25 * noise(u, v, 48, 48, 17);
      };
      maps = {
        normal: normalMap(field(N, (u, v) => band(u, v) * 0.9 + weave(u, v) * 0.12), N, 6),
        rough: greyMap(field(N, (u, v) => 0.86 + 0.1 * fbm(u, v, 6, 6, 3, 19) + 0.04 * band(u, v)), N),
        colour: greyMap(
          field(N, (u, v) => {
            const b = band(u, v);
            const f = (v * ROWS) % 1;
            const shade = 1 - 0.32 * Math.max(0, 1 - Math.abs(f - 0.75) / 0.09) - 0.18 * Math.max(0, 1 - Math.abs(f - 0.25) / 0.06); // the shadow under each row
            return (0.84 + 0.12 * b) * shade * (0.92 + 0.08 * fbm(u, v, 6, 6, 3, 29));
          }),
          N,
          true,
        ),
        colourTile: TILE,
        tile: TILE,
      };
      break;
    }
  }
  made.set(kind, maps);
  return maps;
}

/** A colour map of wear over a larger tile: faded, scuffed and dirty patches. */
function wear(seed: number): Pick<ClothMaps, 'colour' | 'colourTile'> {
  const N = 256;
  return {
    colour: greyMap(
      field(N, (u, v) => {
        const mottle = fbm(u, v, 5, 5, 4, seed);
        const dirt = Math.max(0, fbm(u, v, 3, 3, 3, seed + 5) - 0.55) * 1.6; // dark grime
        const faded = Math.max(0, fbm(u, v, 4, 4, 3, seed + 9) - 0.6) * 1.2; // sun-bleached and rubbed
        return 0.86 + 0.14 * mottle - dirt * 0.35 + faded * 0.3;
      }),
      N,
      true,
    ),
    colourTile: 0.3,
  };
}

/**
 * Gives a material a cloth's maps, each repeated at its size in metres. `map`: a colour map that
 * replaces the cloth's own (the uniform's camouflage), repeating every `mapTile` metres.
 */
export function withCloth<M extends THREE.MeshStandardMaterial>(m: M, kind: Cloth, normalScale: number, map?: THREE.Texture, mapTile = 1): M {
  const c = clothMaps(kind);
  const tiled = (t: THREE.Texture, metres: number) => {
    const k = t.clone(); // shares the image; its own repeat
    k.repeat.set(1 / metres, 1 / metres);
    k.needsUpdate = true;
    return k;
  };
  m.normalMap = tiled(c.normal, c.tile);
  m.normalScale.set(normalScale, normalScale);
  m.roughnessMap = tiled(c.rough, c.tile);
  if (map) m.map = tiled(map, mapTile);
  else if (c.colour) m.map = tiled(c.colour, c.colourTile ?? c.tile);
  return m;
}

/** The uniform's camouflage repeats every CAMO_TILE metres (camoTexture: 1024 px, soldierLook.ts). */
export const CAMO_TILE = 0.84;
const camo = new Map<number, THREE.Texture>();
/**
 * The uniform: the worn camouflage from Blender on ripstop (`dust` 0..1: how much sand is ground into
 * it; the trousers get more). The camouflage is drawn once per amount of dust and shared (drawn again
 * if it was drawn before its tile had loaded).
 */
export function withUniform<M extends THREE.MeshStandardMaterial>(m: M, dust = 0, normalScale = 0.9): M {
  let map = camo.get(dust);
  if (!map || (!map.userData.fromTile && camoTileLoaded())) camo.set(dust, (map = camoTexture(dust)));
  return withCloth(m, 'ripstop', normalScale, map, CAMO_TILE);
}
