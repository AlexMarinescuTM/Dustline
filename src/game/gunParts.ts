// Shapes and surface detail for the first-person guns (Weapon.ts): bevelled boxes, side outlines
// with rounded corners and through-holes, turned parts, a Picatinny rail, slotted handguard
// panels, and procedural surface maps (normal and roughness) mapped through box-projected UVs, so
// every part gets the same texture scale whatever its size.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PartBuilder } from './parts';

/** A 2D point, with an optional corner radius as a third number. */
export type P2 = [number, number] | [number, number, number];

const CREASE = THREE.MathUtils.degToRad(40); // edges sharper than this stay crisp

/** A box with rounded edges (radius `r`), so its edges catch the light. */
export function rbox(w: number, h: number, d: number, r = 0.0012) {
  const rr = Math.min(r, w / 2 - 1e-5, h / 2 - 1e-5, d / 2 - 1e-5);
  return rr > 2e-5 ? new RoundedBoxGeometry(w, h, d, 1, rr) : new THREE.BoxGeometry(w, h, d);
}

/** An outline's points with its corners rounded (each point's third number: that corner's radius). */
function fillet(pts: P2[], steps = 4): THREE.Vector2[] {
  const out: THREE.Vector2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const r = p[2] ?? 0;
    const P = new THREE.Vector2(p[0], p[1]);
    if (r <= 0) {
      out.push(P);
      continue;
    }
    const k = r > 0.008 ? 2 * steps : steps; // a wide round needs more points to look round
    const da = new THREE.Vector2(a[0] - p[0], a[1] - p[1]), db = new THREE.Vector2(b[0] - p[0], b[1] - p[1]);
    const la = da.length(), lb = db.length();
    da.divideScalar(la);
    db.divideScalar(lb);
    const angle = Math.acos(THREE.MathUtils.clamp(da.dot(db), -1, 1));
    const d = Math.min(r / Math.tan(angle / 2), la / 2, lb / 2);
    const p1 = P.clone().addScaledVector(da, d), p2 = P.clone().addScaledVector(db, d);
    for (let s = 0; s <= k; s++) {
      const t = s / k, u = 1 - t;
      out.push(new THREE.Vector2(u * u * p1.x + 2 * u * t * P.x + t * t * p2.x, u * u * p1.y + 2 * u * t * P.y + t * t * p2.y));
    }
  }
  return out;
}

export interface ExtrudeOpts {
  bevel?: number; // rounded edge size (the outline keeps its size)
  segments?: number; // bevel segments
  holes?: P2[][]; // through-holes, in the outline's coordinates
  crease?: number; // edges sharper than this (radians) stay crisp; 40° unless given
}

/** The outline extruded `depth` along z, centred on z = 0, with bevelled edges. */
function extrude(pts: P2[], depth: number, o: ExtrudeOpts) {
  const bevel = Math.min(o.bevel ?? 0.001, depth / 2 - 1e-5);
  const shape = new THREE.Shape(fillet(pts));
  for (const h of o.holes ?? []) shape.holes.push(new THREE.Path(fillet(h)));
  const d = Math.max(1e-5, depth - 2 * bevel);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: bevel > 1e-5,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: o.segments ?? 3,
    curveSegments: 1,
  });
  geo.translate(0, 0, -d / 2);
  const out = toCreasedNormals(geo, o.crease ?? CREASE);
  geo.dispose();
  return out;
}

/** A part with this side outline (points [z, y], gun space), `w` wide across x, centred on x = 0. */
export const side = (pts: P2[], w: number, o: ExtrudeOpts = {}) => extrude(pts, w, o).rotateY(-Math.PI / 2);

/** A part with this cross-section (points [x, y]) running along z from z0 to z1. */
export const along = (pts: P2[], z0: number, z1: number, o: ExtrudeOpts = {}) =>
  extrude(pts, Math.abs(z1 - z0), o).translate(0, 0, (z0 + z1) / 2);

/** A plate lying flat (points [x, z], `t` thick, its top at y = 0), for decks and panels. */
const plate = (pts: P2[], t: number, o: ExtrudeOpts = {}) => extrude(pts, t, o).rotateX(Math.PI / 2).translate(0, -t / 2, 0);

/**
 * A turned part around an axis (z by default): profile points [position along the axis, radius]
 * in order of increasing position (a hollow part: up the outside, then back down the inside).
 * Every corner is crisp unless `smooth`.
 */
export function lathe(pts: [number, number][], seg = 24, smooth = false, axis: 'x' | 'y' | 'z' = 'z') {
  const p = smooth ? pts : pts.flatMap((v, i) => (i === 0 || i === pts.length - 1 ? [v] : [v, v]));
  const geo = new THREE.LatheGeometry(
    p.map(([a, r]) => new THREE.Vector2(r, a)),
    seg,
  );
  if (axis === 'z') geo.rotateX(Math.PI / 2);
  else if (axis === 'x') geo.rotateZ(-Math.PI / 2);
  return geo;
}

/** A stadium (rounded slot) outline from a0 to a1 along the second axis, `w` wide, centred on `c` across. */
function stadium(c: number, a0: number, a1: number, w: number): P2[] {
  const r = w / 2 - 1e-5;
  return [
    [c - w / 2, a0, r],
    [c + w / 2, a0, r],
    [c + w / 2, a1, r],
    [c - w / 2, a1, r],
  ];
}

/**
 * A Picatinny rail on top of a part, its top at `top`, from z0 to z1: a dovetail spine with
 * cross-slotted teeth. `w`: its widest width; `depth`: how far its neck reaches down into the part.
 */
export function picatinny(b: PartBuilder, mat: THREE.Material, top: number, z0: number, z1: number, w = 0.022, pitch = 0.01, slot = 0.0048, depth = 0.0085) {
  const k = w / 0.0212;
  const x = (v: number) => v * k;
  // Below the slots: the lower flanks and the neck down into the part
  b.add(
    along(
      [
        [x(-0.0099), top - 0.003],
        [x(0.0099), top - 0.003],
        [x(0.0078), top - 0.0051],
        [x(0.0078), top - depth],
        [x(-0.0078), top - depth],
        [x(-0.0078), top - 0.0051],
      ],
      z0,
      z1,
      { bevel: 0.0003, segments: 1 },
    ),
    mat,
    [0, 0, 0],
  );
  // The teeth: the top of the dovetail, between the cross slots
  const tooth: P2[] = [
    [x(-0.0083), top],
    [x(0.0083), top],
    [x(0.0106), top - 0.0023],
    [x(0.0099), top - 0.0031],
    [x(-0.0099), top - 0.0031],
    [x(-0.0106), top - 0.0023],
  ];
  const len = pitch - slot;
  const n = Math.floor((Math.abs(z1 - z0) - len) / pitch) + 1;
  const start = Math.min(z0, z1) + (Math.abs(z1 - z0) - ((n - 1) * pitch + len)) / 2;
  for (let i = 0; i < n; i++) b.add(along(tooth, start + i * pitch, start + i * pitch + len, { bevel: 0.0004, segments: 1 }), mat, [0, 0, 0]);
}

/**
 * One flat side of a handguard, `width` across, from z0 to z1 and `t` thick, with stadium slots
 * cut through it ([zStart, zEnd] each, `slotW` wide). Its outer face is at y = 0, facing +y.
 */
export function slottedPanel(width: number, z0: number, z1: number, t: number, slots: [number, number][], slotW: number) {
  const outline: P2[] = [
    [-width / 2, z0],
    [width / 2, z0],
    [width / 2, z1],
    [-width / 2, z1],
  ];
  return plate(outline, t, { bevel: 0.0003, segments: 1, holes: slots.map(([a, b]) => stadium(0, a, b, slotW)) });
}

// ---- Box-projected UVs ---------------------------------------------------------------

/**
 * Replaces a geometry's UVs with a projection of its positions (in metres) onto the plane its
 * normal faces most, so a texture repeats at the same size on every part.
 */
export function projectUVs(geo: THREE.BufferGeometry) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ax >= ay && ax >= az) uv.set([z, y], i * 2);
    else if (ay >= az) uv.set([x, z], i * 2);
    else uv.set([x, y], i * 2);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// ---- Procedural surface maps -----------------------------------------------------------

const TEX = 256;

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

function field(f: (u: number, v: number) => number) {
  const h = new Float32Array(TEX * TEX);
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) h[y * TEX + x] = f(x / TEX, y / TEX);
  return h;
}

function dataTexture(data: Uint8Array) {
  const t = new THREE.DataTexture(data, TEX, TEX);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** A tangent-space normal map from a height field (`strength`: slope scale). */
function normalMap(h: Float32Array, strength: number) {
  const d = new Uint8Array(TEX * TEX * 4);
  const at = (x: number, y: number) => h[((y + TEX) % TEX) * TEX + ((x + TEX) % TEX)];
  for (let y = 0; y < TEX; y++)
    for (let x = 0; x < TEX; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * TEX + x) * 4;
      d[o] = (-dx / len) * 127.5 + 127.5;
      d[o + 1] = (-dy / len) * 127.5 + 127.5;
      d[o + 2] = (1 / len) * 127.5 + 127.5;
      d[o + 3] = 255;
    }
  return dataTexture(d);
}

/** A grey map (a roughness map: the material's roughness times this). */
function greyMap(v: Float32Array) {
  const d = new Uint8Array(TEX * TEX * 4);
  for (let i = 0; i < TEX * TEX; i++) {
    const g = Math.round(THREE.MathUtils.clamp(v[i], 0, 1) * 255);
    d.set([g, g, g, 255], i * 4);
  }
  return dataTexture(d);
}

export type Surface = 'anodized' | 'steel' | 'polymer' | 'stipple' | 'fabric' | 'paint' | 'nitride' | 'dots';

/**
 * Raised dots, one in each of `cells` × `cells` cells at a random place in it (tileable): a height
 * field, 1 at a dot's top. Each dot is a round-topped bump `size` cells across.
 */
function dots(u: number, v: number, cells: number, size: number, seed: number) {
  const x = u * cells, y = v * cells;
  const i = Math.floor(x), j = Math.floor(y);
  let h = 0;
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const ci = i + di, cj = j + dj;
      const wi = ((ci % cells) + cells) % cells, wj = ((cj % cells) + cells) % cells;
      const cx = ci + 0.2 + 0.6 * hash(wi, wj, seed), cy = cj + 0.2 + 0.6 * hash(wi, wj, seed + 1);
      const r = (size / 2) * (0.8 + 0.4 * hash(wi, wj, seed + 2));
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d < 1) h = Math.max(h, Math.sqrt(1 - d * d));
    }
  return h;
}

export interface SurfaceMaps {
  normal: THREE.Texture;
  rough: THREE.Texture;
  tile: number; // metres per repeat
}

const made = new Map<Surface, SurfaceMaps>();

/** Normal and roughness maps for a kind of surface (made once, then shared). */
function surface(kind: Surface): SurfaceMaps {
  const have = made.get(kind);
  if (have) return have;
  let maps: SurfaceMaps;
  switch (kind) {
    case 'anodized': // a very fine grain; faint handling marks in the roughness
      maps = {
        normal: normalMap(field((u, v) => fbm(u, v, 128, 128, 1, 3)), 0.5),
        rough: greyMap(field((u, v) => 0.8 + 0.2 * fbm(u, v, 4, 4, 4, 7))),
        tile: 0.05,
      };
      break;
    case 'steel': // brushed: streaks along one direction
      maps = {
        normal: normalMap(field((u, v) => fbm(u, v, 2, 96, 2, 11)), 1.2),
        rough: greyMap(field((u, v) => 0.8 + 0.2 * fbm(u, v, 2, 48, 3, 13))),
        tile: 0.05,
      };
      break;
    case 'polymer': // a light texture moulded into the plastic
      maps = {
        normal: normalMap(field((u, v) => fbm(u, v, 96, 96, 1, 17)), 1.2),
        rough: greyMap(field((u, v) => 0.88 + 0.12 * fbm(u, v, 6, 6, 3, 19))),
        tile: 0.04,
      };
      break;
    case 'stipple': // grip texture: dense raised bumps
      maps = {
        normal: normalMap(
          field((u, v) => {
            const n = noise(u, v, 48, 48, 23);
            return THREE.MathUtils.smoothstep(n, 0.45, 0.75) + 0.3 * noise(u, v, 96, 96, 29);
          }),
          5,
        ),
        rough: greyMap(field((u, v) => 0.92 + 0.08 * noise(u, v, 24, 24, 31))),
        tile: 0.02,
      };
      break;
    case 'fabric': // a woven glove and sleeve
      maps = {
        normal: normalMap(
          field((u, v) => {
            const warp = Math.sin(u * Math.PI * 2 * 32) * (Math.floor(v * 32) % 2 ? 1 : -1);
            const weft = Math.sin(v * Math.PI * 2 * 32) * (Math.floor(u * 32) % 2 ? 1 : -1);
            return 0.5 + 0.18 * (warp + weft) + 0.25 * fbm(u, v, 16, 16, 2, 37);
          }),
          2.4,
        ),
        rough: greyMap(field((u, v) => 0.9 + 0.1 * fbm(u, v, 8, 8, 2, 41))),
        tile: 0.03,
      };
      break;
    case 'nitride': // a nitrided, bead-blasted slide: a fine even grain, rubbed shinier where it is handled
      maps = {
        normal: normalMap(field((u, v) => fbm(u, v, 128, 128, 2, 61) + 0.4 * noise(u, v, 32, 32, 67)), 0.9),
        rough: greyMap(
          field((u, v) => {
            const worn = THREE.MathUtils.smoothstep(fbm(u, v, 3, 3, 4, 71), 0.6, 0.78);
            return 0.95 - 0.3 * worn + 0.05 * fbm(u, v, 64, 64, 1, 73);
          }),
        ),
        tile: 0.06,
      };
      break;
    case 'dots': // a pistol grip's stippling: close, hard dots moulded into the polymer, a little uneven
      maps = {
        normal: normalMap(field((u, v) => dots(u, v, 24, 0.75, 79) + 0.15 * noise(u, v, 64, 64, 83)), 7),
        rough: greyMap(field((u, v) => 0.85 + 0.15 * (1 - dots(u, v, 24, 0.75, 79)))),
        tile: 0.024,
      };
      break;
    case 'paint': // painted steel (the grenade): a slight orange peel, and worn, shinier spots
      maps = {
        normal: normalMap(field((u, v) => fbm(u, v, 24, 24, 3, 43) + 0.15 * noise(u, v, 128, 128, 47)), 0.8),
        rough: greyMap(
          field((u, v) => {
            const wear = THREE.MathUtils.smoothstep(fbm(u, v, 6, 6, 4, 53), 0.62, 0.78); // rubbed bare
            return 0.92 - 0.35 * wear + 0.08 * fbm(u, v, 32, 32, 2, 59);
          }),
        ),
        tile: 0.04,
      };
      break;
  }
  made.set(kind, maps);
  return maps;
}

/** Gives a material a surface's maps, repeated at the surface's size (in metres, through projectUVs). */
export function withSurface<M extends THREE.MeshStandardMaterial>(m: M, kind: Surface, normalScale: number): M {
  const s = surface(kind);
  const rep = 1 / s.tile;
  m.normalMap = tiledShared(s.normal, rep);
  m.normalScale.set(normalScale, normalScale);
  m.roughnessMap = tiledShared(s.rough, rep);
  return m;
}

const tiles = new WeakMap<THREE.Texture, Map<number, THREE.Texture>>();
/**
 * `t` repeated `repeat` times per unit of UV: made once, then the same texture for every material
 * that asks (marked `userData.shared`, so Soldier.dispose leaves it alone). A copy for each material
 * would cost a re-upload each time: three.js's Texture.clone() flags the image they share as changed,
 * so the whole image (and its mipmaps) goes to the graphics card again, on every new soldier.
 */
export function tiledShared(t: THREE.Texture, repeat: number): THREE.Texture {
  let byRepeat = tiles.get(t);
  if (!byRepeat) tiles.set(t, (byRepeat = new Map()));
  let k = byRepeat.get(repeat);
  if (!k) {
    k = t.clone(); // shares the image; its own repeat
    k.repeat.set(repeat, repeat);
    k.userData.shared = true;
    byRepeat.set(repeat, k);
  }
  return k;
}
