// The town round the arena: a skyline of flat-roofed concrete blocks beyond the broken buildings
// (clutter.ts), with a few landmarks that stand out over the perimeter walls, and far hills.
//
// - Layout (townLayout, a fixed seed): a street grid of 15 m plots in a square ring 62–180 m from
//   the centre. Some plots are left empty (streets, yards); the rest get a building that fills
//   most of its plot. Buildings get taller further out, so that from inside the arena, over the
//   5 m walls, the far ones show as a skyline; a few are tower blocks. No plot is built where a
//   broken building or a power line stands, or where a landmark is.
// - Buildings: walls with rows of windows (townTexture, 3 m storeys) in a pale plaster tinted per
//   building, a flat roof with a parapet, and on top a stair hut, water tanks, AC units and dishes.
//   Some are unfinished (bare columns stand on the top slab, as on many houses in the region),
//   some are damaged (the top floors partly gone).
// - Landmarks: a water tower, a building crane over an unfinished tower block, a radio mast with a
//   red light, and a factory with chimneys and silos.
// - Cost: everything is merged into one mesh per material (4 draw calls), casts no shadows (it is
//   outside the sun's shadow maps) and is never hit by anything (hits come from MAP_BOXES).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { townTexture } from './textures';

export const TOWN = {
  inner: 62, // the nearest plots' centres, from the centre (along X or Z)
  outer: 180, // the furthest
  plot: 15, // the street grid
  built: 0.62, // the share of plots with a building
  storey: 3, // metres, as in townTexture
};
const TILE = 12; // metres one townTexture tile covers (4 storeys, 4 window bays)

export type BuildingKind = 'block' | 'unfinished' | 'damaged' | 'tower';
export interface Building {
  x: number;
  z: number;
  w: number; // along X before turning
  d: number;
  floors: number;
  turn: number;
  kind: BuildingKind;
  tint: number; // plaster colour (sRGB hex)
  seed: number; // for its rooftop details
}
export type LandmarkKind = 'waterTower' | 'crane' | 'mast' | 'factory';
export interface Landmark {
  kind: LandmarkKind;
  x: number;
  z: number;
  turn: number;
}
/** Ground already taken: a circle round a broken building (x, z, radius). */
export interface Site {
  x: number;
  z: number;
  r: number;
}

/** The landmarks, placed by hand where they show over the walls from most of the arena. */
export const LANDMARKS: Landmark[] = [
  { kind: 'waterTower', x: -112, z: 92, turn: 0.3 },
  { kind: 'crane', x: 124, z: -96, turn: 2.4 },
  { kind: 'mast', x: -150, z: -138, turn: 0 },
  { kind: 'factory', x: 140, z: 128, turn: 0.12 },
];
/** The tower block the crane is building, next to it. */
const CRANE_TOWER = { x: 112, z: -112, floors: 11 };

const PLASTER = [0xc4bba8, 0xbab09a, 0xcdc9bf, 0xada38f, 0xb6b2a8, 0xa89b82, 0xc0b7a3, 0x9b958b]; // dusty, faded

function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** The distance from a point to a segment on the ground. */
function segmentDistance(x: number, z: number, [ax, az]: [number, number], [bx, bz]: [number, number]) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
}

/**
 * Where the town's buildings stand (a fixed seed, so every player sees the same town). `taken`:
 * the broken buildings' ground; `lines`: the power lines' routes ([x, z] ends).
 */
export function townLayout(taken: Site[], lines: [[number, number], [number, number]][]): Building[] {
  const r = rng(7);
  const { inner, outer, plot, built, storey } = TOWN;
  const out: Building[] = [];
  const reserved = [...LANDMARKS.map((l) => ({ x: l.x, z: l.z, r: l.kind === 'factory' ? 34 : 16 })), { x: CRANE_TOWER.x, z: CRANE_TOWER.z, r: 10 }];
  out.push({ x: CRANE_TOWER.x, z: CRANE_TOWER.z, w: 15, d: 12, floors: CRANE_TOWER.floors, turn: 0, kind: 'unfinished', tint: 0xb6b2a8, seed: 99 });
  const n = Math.ceil(outer / plot);
  for (let i = -n; i < n; i++) {
    for (let j = -n; j < n; j++) {
      const cx = (i + 0.5) * plot, cz = (j + 0.5) * plot;
      const ring = Math.max(Math.abs(cx), Math.abs(cz));
      // Every plot draws the same numbers, built or not, so a change to one rule moves nothing else
      const roll = r(), sw = r(), sd = r(), jx = r(), jz = r(), sf = r(), st = r(), sk = r(), stint = r(), sturn = r();
      if (ring < inner || ring > outer || roll > built) continue;
      if (taken.some((s) => Math.hypot(cx - s.x, cz - s.z) < s.r + plot * 0.6)) continue;
      if (reserved.some((s) => Math.hypot(cx - s.x, cz - s.z) < s.r + plot * 0.5)) continue;
      if (lines.some(([a, b]) => segmentDistance(cx, cz, a, b) < plot * 0.6)) continue;
      const far = (ring - inner) / (outer - inner); // 0 at the nearest plots, 1 at the furthest
      const tower = far > 0.35 && st < 0.1; // only further out, where the skyline rises
      // Widths in whole window bays (3 m), so the windows meet the corners
      let w = storey * Math.round((plot * (0.5 + sw * 0.35)) / storey);
      let d = storey * Math.round((plot * (0.5 + sd * 0.35)) / storey);
      if (tower) w = d = 12;
      const floors = tower ? 10 + Math.floor(sf * 5) : 2 + Math.floor(sf * 3 + far * 4);
      const kind: BuildingKind = tower ? 'tower' : sk < 0.17 ? 'unfinished' : sk < 0.17 + 0.2 * (1 - far) ? 'damaged' : 'block';
      out.push({
        x: cx + (jx - 0.5) * (plot - w) * 0.8,
        z: cz + (jz - 0.5) * (plot - d) * 0.8,
        w,
        d,
        floors,
        turn: (sturn - 0.5) * 0.08,
        kind,
        tint: PLASTER[Math.floor(stint * PLASTER.length)],
        seed: 1 + Math.floor(roll * 1e6) + i * 7919 + j * 104729,
      });
    }
  }
  return out;
}

/** The ground the broken buildings take (clutter.ts's ruinLayout), with room round them. */
export function ruinSites(ruins: { x: number; z: number; w: number; d: number }[]): Site[] {
  return ruins.map((ru) => ({ x: ru.x, z: ru.z, r: Math.hypot(ru.w, ru.d) / 2 + 3 }));
}

// --- Geometry ---------------------------------------------------------------------------------

const color = new THREE.Color();

/** Gives every vertex of `g` one colour (sRGB hex), times `shade`. */
function paint(g: THREE.BufferGeometry, hex: number, shade = 1) {
  color.setHex(hex).multiplyScalar(shade);
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** Only position, normal, uv and color, indexed, so all the town's pieces merge. */
function tidy(g: THREE.BufferGeometry) {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  return g;
}

/**
 * A building's four walls (no top or bottom), w × h × d, standing on y = 0, with UVs in townTexture
 * tiles: storeys from the ground, bays from `u0` metres along.
 */
function walls(w: number, h: number, d: number, u0: number) {
  const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
  const index = g.index!.array;
  // BoxGeometry's faces, 6 indices each: +X, -X, +Y, -Y, +Z, -Z; the top and bottom are dropped
  g.setIndex([...index.slice(0, 12), ...index.slice(24, 36)]);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const width = [d, d, w, w, w, w];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * width[f] + u0) / TILE, (uv.getY(i) * h) / TILE);
    }
  }
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const cylinder = (rt: number, rb: number, h: number, x: number, y: number, z: number, seg = 10) =>
  new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y + h / 2, z);

/** The pieces of the town, gathered per material. */
class Parts {
  walls: THREE.BufferGeometry[] = [];
  roofs: THREE.BufferGeometry[] = [];
  metal: THREE.BufferGeometry[] = [];
  lights: THREE.BufferGeometry[] = [];

  /** Adds a piece made at the origin, turned by `turn` and moved to (x, z). */
  add(list: THREE.BufferGeometry[], g: THREE.BufferGeometry, hex: number, x: number, z: number, turn: number, shade = 1) {
    list.push(tidy(paint(g, hex, shade).rotateY(turn).translate(x, 0, z)));
  }
}

function addBuilding(p: Parts, b: Building) {
  const r = rng(b.seed);
  const { storey } = TOWN;
  const at = (list: THREE.BufferGeometry[], g: THREE.BufferGeometry, hex = b.tint, shade = 1) => p.add(list, g, hex, b.x, b.z, b.turn, shade);
  const u0 = storey * Math.floor(r() * 4);
  let h = b.floors * storey;
  if (b.kind === 'damaged') {
    // The top floors partly gone: a lower whole block, and broken walls on two sides above it
    const lost = 1 + Math.floor(r() * 2);
    h = Math.max(1, b.floors - lost) * storey;
    at(p.walls, walls(b.w, h, b.d, u0));
    at(p.roofs, box(b.w, 0.3, b.d, 0, h - 0.3, 0), b.tint, 0.8);
    const top = lost * storey;
    for (let k = 0; k < 3; k++) {
      const along = k !== 1;
      const pw = (along ? b.w : b.d) * (0.25 + r() * 0.4), ph = top * (0.35 + r() * 0.65);
      const off = (r() - 0.5) * ((along ? b.w : b.d) - pw);
      const g = along ? walls(pw, ph, 0.3, u0) : walls(0.3, ph, pw, u0);
      g.translate(along ? off : b.w / 2 - 0.15, h, along ? (k === 0 ? -1 : 1) * (b.d / 2 - 0.15) : off);
      at(p.walls, g);
    }
    // The shattered slab's edge: a heap of rubble on the roof
    at(p.roofs, new THREE.ConeGeometry(2 + r() * 2, 1 + r(), 6).translate((r() - 0.5) * b.w * 0.5, h + 0.5, (r() - 0.5) * b.d * 0.5), 0x8d867a);
    return;
  }
  at(p.walls, walls(b.w, h, b.d, u0));
  at(p.roofs, box(b.w, 0.3, b.d, 0, h - 0.3, 0), b.tint, 0.8);
  if (b.kind === 'unfinished') {
    // The next floor's columns, bare, with rebar sticking out of their tops
    const cols: [number, number][] = [];
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) if (sx || sz) cols.push([(sx * (b.w - 0.4)) / 2, (sz * (b.d - 0.4)) / 2]);
    for (const [cx, cz] of cols) {
      const ch = 1.2 + r() * 1.8;
      at(p.roofs, box(0.4, ch, 0.4, cx, h, cz), 0x9a948a);
      at(p.metal, box(0.04, 0.6, 0.04, cx, h + ch, cz), 0x4a3a2c);
    }
    return;
  }
  // A parapet round the roof
  const t = 0.25, ph = 0.9;
  at(p.roofs, box(b.w, ph, t, 0, h, (b.d - t) / 2));
  at(p.roofs, box(b.w, ph, t, 0, h, -(b.d - t) / 2));
  at(p.roofs, box(t, ph, b.d - 2 * t, (b.w - t) / 2, h, 0));
  at(p.roofs, box(t, ph, b.d - 2 * t, -(b.w - t) / 2, h, 0));
  const spot = (m: number) => [(r() - 0.5) * (b.w - m), (r() - 0.5) * (b.d - m)] as const;
  // The stair hut
  if (b.floors >= 3 && r() < 0.65) {
    const [x, z] = spot(4);
    at(p.walls, walls(3, 2.7, 3, storey * Math.floor(r() * 4)).translate(x, h, z));
    at(p.roofs, box(3.2, 0.2, 3.2, x, h + 2.7, z), b.tint, 0.8);
  }
  // Water tanks on short stands: black plastic or white
  const tanks = Math.floor(r() * 4);
  for (let k = 0; k < tanks; k++) {
    const [x, z] = spot(2);
    at(p.metal, box(1.1, 0.5, 1.1, x, h, z), 0x5a5650);
    at(p.metal, cylinder(0.55, 0.55, 1.2, x, h + 0.5, z), r() < 0.6 ? 0x2b2d30 : 0xd9d6cf);
  }
  // AC units and a dish or two
  const units = Math.floor(r() * 5);
  for (let k = 0; k < units; k++) {
    const [x, z] = spot(1.5);
    at(p.metal, box(0.9, 0.6, 0.6, x, h, z), 0xbdbab2);
  }
  if (r() < 0.35) {
    const [x, z] = spot(1.5);
    at(p.metal, cylinder(0.04, 0.04, 1, x, h, z, 5), 0x8a8a8a);
    at(p.metal, new THREE.CylinderGeometry(0.5, 0.35, 0.12, 12).rotateX(1.1).rotateY(r() * 6.28).translate(x, h + 1.15, z), 0xe2e0da);
  }
}

function addLandmark(p: Parts, l: Landmark) {
  const at = (list: THREE.BufferGeometry[], g: THREE.BufferGeometry, hex: number) => p.add(list, g, hex, l.x, l.z, l.turn);
  if (l.kind === 'waterTower') {
    // A tank on four splayed legs with cross braces, 27 m to the top of its roof
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const leg = new THREE.CylinderGeometry(0.25, 0.35, 21, 6).translate(0, 10.5, 0);
      leg.rotateZ(-sx * 0.06).rotateX(sz * 0.06).translate(sx * 3.4, 0, sz * 3.4);
      at(p.metal, leg, 0x8f948f);
    }
    for (const y of [6, 13, 19]) {
      const s = 3.4 - y * 0.055;
      at(p.metal, box(2 * s, 0.25, 0.25, 0, y, s), 0x8f948f);
      at(p.metal, box(2 * s, 0.25, 0.25, 0, y, -s), 0x8f948f);
      at(p.metal, box(0.25, 0.25, 2 * s, s, y, 0), 0x8f948f);
      at(p.metal, box(0.25, 0.25, 2 * s, -s, y, 0), 0x8f948f);
    }
    at(p.metal, cylinder(4.2, 4.2, 5, 0, 21, 0, 18), 0xa9b0ab);
    at(p.metal, new THREE.ConeGeometry(4.4, 1.6, 18).translate(0, 26.8, 0), 0x8c938e);
    at(p.metal, cylinder(0.5, 0.5, 21, 0, 0, 0, 8), 0x7d827d); // the riser pipe
    return;
  }
  if (l.kind === 'crane') {
    // A tower crane: a lattice mast (drawn solid), the slewing deck and cab, the jib reaching over
    // the tower block it builds, the counter-jib with its weights, and the hook hanging down
    const H = 46;
    const yellow = 0xc9a43a;
    at(p.metal, box(2, H, 2, 0, 0, 0), yellow);
    at(p.metal, box(2.4, 1.2, 2.4, 0, H, 0), 0x5a5650);
    at(p.metal, box(2, 2.2, 2.4, 1.8, H - 1.2, 0), 0xd9d6cf); // the cab
    at(p.metal, box(42, 1.6, 1.4, 21, H + 1.2, 0), yellow); // the jib
    at(p.metal, box(14, 1.2, 1.4, -7, H + 1.2, 0), yellow); // the counter-jib
    at(p.metal, box(3, 2.4, 2, -12, H - 1, 0), 0x8d867a); // its weights
    at(p.metal, new THREE.ConeGeometry(1.2, 7, 4).translate(0, H + 5.6, 0), yellow); // the top
    at(p.metal, box(0.06, 18, 0.06, 30, H - 16.8, 0), 0x2a2a2a); // the hook's cable
    at(p.metal, box(0.6, 0.8, 0.6, 30, H - 17.6, 0), 0x2a2a2a);
    return;
  }
  if (l.kind === 'mast') {
    // A radio mast in red and white bands, narrowing as it rises, with a red light on top
    const H = 58, bands = 8;
    for (let k = 0; k < bands; k++) {
      const y0 = (k / bands) * H, r0 = 1.1 - (k / bands) * 0.8, r1 = 1.1 - ((k + 1) / bands) * 0.8;
      at(p.metal, new THREE.CylinderGeometry(r1, r0, H / bands, 3).translate(0, y0 + H / bands / 2, 0), k % 2 ? 0xe0ddd5 : 0xc84a32);
    }
    for (const y of [20, 38]) at(p.metal, box(3.2, 0.2, 0.2, 0, y, 0), 0x9a9a9a); // aerial arms
    at(p.metal, box(5, 3, 4, 3.5, 0, 2), 0xbdb8ac); // the equipment hut
    at(p.lights, new THREE.SphereGeometry(0.45, 8, 6).translate(0, H + 0.4, 0), 0xffffff);
    return;
  }
  // The factory: a long shed with a saw-tooth roof, two chimneys and three silos
  const tint = 0xb3aa98;
  at(p.walls, walls(42, 9, 24, 0), tint);
  for (let k = 0; k < 6; k++) {
    // Each tooth: a sloping roof and, at its high end, a band of dark north-light glazing
    const x = -21 + 3.5 + k * 7;
    at(p.roofs, new THREE.BoxGeometry(7.6, 0.3, 24).rotateZ(0.4).translate(x, 9 + 1.4, 0), 0x8f8a80);
    at(p.metal, box(0.2, 2.8, 24, x + 3.4, 9, 0), 0x3a3d40);
  }
  for (const [x, z, h] of [[-14, -16, 34], [-7, -16, 28]]) {
    at(p.roofs, cylinder(1.3, 1.9, h, x, 0, z, 12), 0x8d8579);
    at(p.roofs, cylinder(1.35, 1.35, 1.4, x, h - 3, z, 12), 0xa24a34); // a red band near the top
  }
  for (let k = 0; k < 3; k++) {
    const x = 8 + k * 6.5;
    at(p.metal, cylinder(2.8, 2.8, 16, x, 0, -17, 14), 0xb9bab4);
    at(p.metal, new THREE.ConeGeometry(2.9, 2.2, 14).translate(x, 17.1, -17), 0x9fa09a);
  }
}

/** Builds the town round the arena. `taken`: ground the broken buildings stand on. */
export function addTown(scene: THREE.Scene, taken: Site[], lines: [[number, number], [number, number]][]) {
  const p = new Parts();
  for (const b of townLayout(taken, lines)) addBuilding(p, b);
  for (const l of LANDMARKS) addLandmark(p, l);
  const wallTex = townTexture();
  const meshes: [THREE.BufferGeometry[], THREE.Material][] = [
    [p.walls, new THREE.MeshStandardMaterial({ map: wallTex, vertexColors: true, roughness: 0.95 })],
    [p.roofs, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })],
    [p.metal, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 })],
    // The mast's warning light: unlit, so it glows through the haze a little
    [p.lights, new THREE.MeshBasicMaterial({ color: 0xff3a24 })],
  ];
  for (const [list, mat] of meshes) {
    if (!list.length) continue;
    const geo = mergeGeometries(list);
    for (const g of list) g.dispose();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
}
