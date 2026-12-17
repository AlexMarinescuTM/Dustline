// Set dressing that makes the level look used and abandoned, none of it solid (hits, movement and
// sight lines still come from MAP_BOXES alone):
// - On the ground: stones and gravel, broken concrete at the foot of the walls, tufts of dry grass,
//   and scraps of paper and cardboard. All low (under about 0.3 m) so walking through them isn't
//   noticed, and none inside a box. Instanced: one draw call each.
// - On the perimeter walls: a coil of barbed wire along the top, on posts.
// - Outside: leaning wooden power poles with sagging wires, and broken concrete ruins with blown-out
//   windows and jagged tops.
// Laid out the same for everyone (a fixed seed).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARENA, MAP_BOXES, SPAWN_POINTS, type Box } from '../../shared/map';
import { FINE_SHADOW_LAYER } from './shadowCascade';
import { grassTexture, ruinTexture } from './textures';
import { WEATHER, weather } from './weathering';

function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Whether a point on the ground is inside a box (grown by `margin`) or the perimeter walls. */
export function blocked(x: number, z: number, margin: number, boxes: Box[] = MAP_BOXES) {
  for (const b of boxes) {
    if (b.min[1] > 0.3) continue;
    if (x > b.min[0] - margin && x < b.max[0] + margin && z > b.min[2] - margin && z < b.max[2] + margin) return true;
  }
  return false;
}

/** One piece of ground clutter: where it is, how it is turned and sized, and its colour (linear RGB). */
export interface Piece {
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  color: [number, number, number];
}
export interface ClutterLayout {
  stones: Piece[]; // unit icosahedra
  rubble: Piece[]; // unit boxes
  grass: Piece[]; // crossed cards, 1 m tall at scale 1, standing on the ground
  litter: Piece[]; // flat unit squares
}

const hsl = (h: number, s: number, l: number): [number, number, number] => {
  const c = new THREE.Color().setHSL(h, s, l);
  return [c.r, c.g, c.b];
};

/** Where every piece of ground clutter goes (no three.js objects: the tests check it). */
export function clutterLayout(): ClutterLayout {
  const r = rng(1337);
  const out: ClutterLayout = { stones: [], rubble: [], grass: [], litter: [] };

  // Stones and gravel, all over the arena
  for (let tries = 0; out.stones.length < 900 && tries < 3600; tries++) {
    const x = (r() * 2 - 1) * (ARENA - 0.3), z = (r() * 2 - 1) * (ARENA - 0.3);
    const size = 0.025 + r() ** 3 * 0.13;
    if (blocked(x, z, size + 0.05)) continue;
    const rot: [number, number, number] = [r() * 6.3, r() * 6.3, r() * 6.3];
    const scale: [number, number, number] = [size * (0.8 + r() * 0.5), size * (0.45 + r() * 0.3), size * (0.8 + r() * 0.5)];
    const k = r();
    out.stones.push({ pos: [x, size * 0.25, z], rot, scale, color: hsl(0.08 + r() * 0.03, 0.14 + r() * 0.14, 0.2 + k * 0.17) }); // sandstone and darker flint
  }

  // Broken concrete at the foot of the walls, the concrete blocks and the barriers
  const sources = MAP_BOXES.filter((b) => b.kind === 'concrete' || b.kind === 'wall' || b.kind === 'barrier');
  for (let tries = 0; out.rubble.length < 520 && tries < 3120; tries++) {
    const b = sources[Math.floor(r() * sources.length)];
    // A point just outside one of the box's long sides, in a heap that thins out from the wall
    const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2];
    const alongX = w >= d;
    const side = r() < 0.5 ? -1 : 1;
    const away = 0.05 + r() ** 2 * 0.9;
    const t = r();
    const x = alongX ? b.min[0] + t * w : side < 0 ? b.min[0] - away : b.max[0] + away;
    const z = alongX ? (side < 0 ? b.min[2] - away : b.max[2] + away) : b.min[2] + t * d;
    if (Math.abs(x) > ARENA - 0.1 || Math.abs(z) > ARENA - 0.1) continue;
    const size = 0.04 + r() ** 2.5 * 0.18;
    if (blocked(x, z, size * 0.75)) continue;
    const rot: [number, number, number] = [(r() - 0.5) * 0.8, r() * 6.3, (r() - 0.5) * 0.8];
    const scale: [number, number, number] = [size * (0.7 + r() * 0.8), size * (0.4 + r() * 0.5), size * (0.7 + r() * 0.8)];
    const v = 0.75 + r() * 0.4;
    out.rubble.push({ pos: [x, size * 0.3, z], rot, scale, color: [0.5 * v, 0.49 * v, 0.45 * v] });
  }

  // Dry grass, in clumps, kept off the spawn points
  for (let tries = 0; out.grass.length < 380 && tries < 2280; tries++) {
    const cx = (r() * 2 - 1) * (ARENA - 0.5), cz = (r() * 2 - 1) * (ARENA - 0.5);
    const k = 1 + Math.floor(r() * 5);
    for (let i = 0; i < k && out.grass.length < 380; i++) {
      const x = cx + (r() - 0.5) * 1.2, z = cz + (r() - 0.5) * 1.2;
      if (Math.abs(x) > ARENA - 0.2 || Math.abs(z) > ARENA - 0.2 || blocked(x, z, 0.15)) continue;
      if (SPAWN_POINTS.some((sp) => Math.hypot(sp.pos[0] - x, sp.pos[2] - z) < 1.2)) continue;
      const h = 0.14 + r() * 0.2;
      const turn = r() * 6.3;
      const scale: [number, number, number] = [h * (0.9 + r() * 0.6), h, h * (0.9 + r() * 0.6)];
      const v = 0.7 + r() * 0.35;
      out.grass.push({ pos: [x, 0, z], rot: [0, turn, 0], scale, color: [v, v, v] });
    }
  }

  // Scraps of old newspaper and cardboard, flat on the ground
  for (let tries = 0; out.litter.length < 70 && tries < 420; tries++) {
    const x = (r() * 2 - 1) * (ARENA - 0.5), z = (r() * 2 - 1) * (ARENA - 0.5);
    if (blocked(x, z, 0.2)) continue;
    const size = 0.1 + r() * 0.22;
    const y = 0.004 + r() * 0.004;
    const rot: [number, number, number] = [(r() - 0.5) * 0.15, r() * 6.3, (r() - 0.5) * 0.15];
    const scale: [number, number, number] = [size, 0.002, size * (0.5 + r() * 0.8)]; // flat: the height is the paper's thickness
    out.litter.push({ pos: [x, y, z], rot, scale, color: r() < 0.5 ? [0.42, 0.4, 0.34] : [0.38, 0.3, 0.2] });
  }
  return out;
}

/** An instanced mesh of `geo` with one instance per piece. */
function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, pieces: Piece[]) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, pieces.length));
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  pieces.forEach((p, i) => {
    o.position.set(...p.pos);
    o.rotation.set(...p.rot);
    o.scale.set(...p.scale);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, c.setRGB(...p.color));
  });
  mesh.count = pieces.length;
  mesh.receiveShadow = true;
  return mesh;
}

/** Pieces smaller than this (metres, their largest scale) cast the sun's shadow only in the fine map. */
const PEBBLE = 0.06;
const small = (p: Piece) => Math.max(...p.scale) < PEBBLE;

/** Puts `mesh` on the fine shadow map's layer only (FINE_SHADOW_LAYER): seen, and its shadow cast only there. */
function fineShadowOnly<T extends THREE.Object3D>(mesh: T): T {
  mesh.layers.set(FINE_SHADOW_LAYER);
  return mesh;
}

/**
 * One instance mesh per 30 m arena quadrant. Small groups have tighter bounds, so Three.js can
 * cull clutter outside the view instead of submitting every arena instance for every camera.
 */
function addChunkedInstances(
  scene: THREE.Scene,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pieces: Piece[],
  fineOnly = false,
  castShadow = true,
) {
  const chunks = new Map<string, Piece[]>();
  for (const piece of pieces) {
    const x = Math.min(1, Math.max(0, Math.floor((piece.pos[0] + ARENA) / ARENA)));
    const z = Math.min(1, Math.max(0, Math.floor((piece.pos[2] + ARENA) / ARENA)));
    const key = `${x},${z}`;
    let list = chunks.get(key);
    if (!list) chunks.set(key, (list = []));
    list.push(piece);
  }
  for (const list of chunks.values()) {
    const mesh = instanced(geo, mat, list);
    mesh.castShadow = castShadow;
    scene.add(fineOnly ? fineShadowOnly(mesh) : mesh);
  }
}

/** Everything above, added to `scene`. */
export function addClutter(scene: THREE.Scene) {
  const layout = clutterLayout();
  // Stones, rubble and grass cast the sun's shadow too: the pebbles, small rubble and tufts only in
  // the fine shadow map round the player (shadowCascade.ts), as the wide one's texels are about as
  // big as they are (each kind is two meshes: the small pieces on the fine map's layer). The paper
  // scraps lie flat, so they cast none.
  const stoneGeo = new THREE.IcosahedronGeometry(1, 0), stoneMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
  const rubbleGeo = new THREE.BoxGeometry(1, 1, 1), rubbleMat = weather(new THREE.MeshStandardMaterial({ roughness: 0.95 }), WEATHER.concrete, 'rubble');
  for (const fine of [false, true]) {
    addChunkedInstances(scene, stoneGeo, stoneMat, layout.stones.filter((p) => small(p) === fine), fine);
    addChunkedInstances(scene, rubbleGeo, rubbleMat, layout.rubble.filter((p) => small(p) === fine), fine);
  }
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const grassGeo = mergeGeometries([card.clone(), card.clone().rotateY(Math.PI / 2)]);
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1 });
  addChunkedInstances(
    scene,
    grassGeo,
    grassMat,
    layout.grass,
    true,
  );
  addChunkedInstances(
    scene,
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }),
    layout.litter,
    false,
    false,
  );
  addBarbedWire(scene);
  addPowerLines(scene, rng(7));
}

/** A coil of barbed wire along the top of the perimeter walls (5 m), on angled posts. */
function addBarbedWire(scene: THREE.Scene) {
  const TOP = 5, RAD = 0.24, PITCH = 0.22, SEG = 10;
  const pts: number[] = [];
  const posts: THREE.BufferGeometry[] = [];
  const half = ARENA + 1;
  // Each wall's middle line, from one end to the other
  const runs: [number, number, number, number][] = [
    [-half, -ARENA - 0.5, half, -ARENA - 0.5],
    [-half, ARENA + 0.5, half, ARENA + 0.5],
    [-ARENA - 0.5, -half, -ARENA - 0.5, half],
    [ARENA + 0.5, -half, ARENA + 0.5, half],
  ];
  for (const [x0, z0, x1, z1] of runs) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len; // along the wall
    const sx = -uz, sz = ux; // across it
    const steps = Math.floor((len / PITCH) * SEG);
    let prev: THREE.Vector3 | null = null;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * len;
      const a = (i / SEG) * Math.PI * 2;
      // The coil sags a little between posts, and is a little uneven
      const sag = 0.06 * Math.sin((t / 3) * Math.PI) ** 2;
      const p = new THREE.Vector3(
        x0 + ux * (t + Math.sin(a) * 0.05) + sx * Math.cos(a) * RAD,
        TOP + RAD + 0.02 + Math.sin(a) * RAD - sag,
        z0 + uz * (t + Math.sin(a) * 0.05) + sz * Math.cos(a) * RAD,
      );
      if (prev) pts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
      prev = p;
    }
    // A straight wire each side, and posts every 3 m
    for (const off of [-0.18, 0.18]) pts.push(x0 + sx * off, TOP + 0.05, z0 + sz * off, x1 + sx * off, TOP + 0.05, z1 + sz * off);
    for (let t = 0; t <= len; t += 3) {
      const post = new THREE.BoxGeometry(0.04, 0.62, 0.04).translate(0, 0.31, 0);
      post.rotateX(0.2);
      post.rotateY(Math.atan2(ux, uz));
      posts.push(post.translate(x0 + ux * t, TOP, z0 + uz * t));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x2b2722 })));
  const postMesh = new THREE.Mesh(mergeGeometries(posts), new THREE.MeshStandardMaterial({ color: 0x3a332b, roughness: 0.8, metalness: 0.4 }));
  postMesh.castShadow = true;
  scene.add(postMesh);
}

/** Wooden power poles outside the walls, some leaning, with wires sagging between them. */
/** The power lines' routes on the ground ([x, z] ends): one along the north side, one along the east, each a little crooked. */
export const POWER_LINES: [[number, number], [number, number]][] = [
  [[-70, -39], [70, -43]],
  [[41, -60], [37, 70]],
];

function addPowerLines(scene: THREE.Scene, r: () => number) {
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a3f33, roughness: 0.95 });
  const poles: THREE.BufferGeometry[] = [];
  const wires: number[] = [];
  const lines = POWER_LINES.map(([a, b]) => [new THREE.Vector3(a[0], 0, a[1]), new THREE.Vector3(b[0], 0, b[1])]);
  for (const [a, b] of lines) {
    const len = a.distanceTo(b);
    const count = Math.round(len / 24);
    let prevTops: THREE.Vector3[] | null = null;
    for (let i = 0; i <= count; i++) {
      const base = a.clone().lerp(b, i / count);
      const h = 9 + r() * 1.5;
      const lean = new THREE.Euler((r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.12);
      const dir = new THREE.Vector3().subVectors(b, a).normalize();
      const turn = Math.atan2(dir.x, dir.z);
      const m = new THREE.Matrix4().compose(base, new THREE.Quaternion().setFromEuler(lean), new THREE.Vector3(1, 1, 1));
      const pole = new THREE.CylinderGeometry(0.11, 0.15, h, 7).translate(0, h / 2, 0);
      const arm = new THREE.BoxGeometry(1.8, 0.12, 0.12).rotateY(turn + Math.PI / 2).translate(0, h - 0.6, 0);
      poles.push(pole.applyMatrix4(m), arm.applyMatrix4(m));
      // Where the three wires hang from: the arm's ends and the top
      const across = new THREE.Vector3(dir.z, 0, -dir.x);
      const tops = [-0.8, 0, 0.8].map((o) => new THREE.Vector3(0, h - (o === 0 ? 0.05 : 0.5), 0).addScaledVector(across, o).applyMatrix4(m));
      if (prevTops) {
        for (let k = 0; k < 3; k++) {
          const p = prevTops[k], q = tops[k];
          const span = p.distanceTo(q);
          const sag = span * (0.035 + r() * 0.02);
          let last = p.clone();
          for (let s = 1; s <= 16; s++) {
            const t = s / 16;
            const pt = p.clone().lerp(q, t);
            pt.y -= sag * 4 * t * (1 - t);
            wires.push(last.x, last.y, last.z, pt.x, pt.y, pt.z);
            last = pt;
          }
        }
      }
      prevTops = tops;
    }
  }
  const poleMesh = new THREE.Mesh(mergeGeometries(poles), wood);
  poleMesh.castShadow = true;
  scene.add(poleMesh);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x24211d })));
}

/** One broken building outside the arena (ruinLayout): where it stands and what is left of it. */
export interface Ruin {
  x: number;
  z: number;
  w: number;
  d: number;
  turn: number;
  body: number; // the height of the main block
  pieces: { along: boolean; pw: number; ph: number; px: number; pz: number }[]; // wall pieces on top
  heap: { r: number; h: number; sz: number; x: number }; // the rubble at its foot
}

/** The broken buildings' layout (a fixed seed): the same every time, and readable without a renderer. */
export function ruinLayout(): Ruin[] {
  const r = rng(42);
  const ruins: Ruin[] = [];
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2;
    const dist = 48 + r() * 40;
    const w = 6 + r() * 10, d = 6 + r() * 10, h = 6 + r() * 9;
    const turn = r() * Math.PI;
    // The main block, lower than the building was
    const body = h * (0.55 + r() * 0.2);
    // What is left of the upper floors: wall pieces at different heights along the edges
    const pieces: Ruin['pieces'] = [];
    const count = 3 + Math.floor(r() * 4);
    for (let k = 0; k < count; k++) {
      const along = r() < 0.5;
      const pw = (along ? w : d) * (0.15 + r() * 0.35), ph = (h - body) * (0.3 + r() * 0.9), t = 0.35;
      const px = along ? (r() - 0.5) * (w - pw) : (r() < 0.5 ? -1 : 1) * (w / 2 - t / 2);
      const pz = along ? (r() < 0.5 ? -1 : 1) * (d / 2 - t / 2) : (r() - 0.5) * (d - pw);
      pieces.push({ along, pw, ph, px, pz });
    }
    // Rubble heaped against one side
    const heap = { r: 2 + r() * 3, h: 1.2 + r() * 1.6, sz: 0.6 + r() * 0.5, x: (r() - 0.5) * w };
    ruins.push({ x: Math.cos(a) * dist, z: Math.sin(a) * dist, w, d, turn, body, pieces, heap });
  }
  return ruins;
}

/**
 * Broken concrete buildings outside the arena: a shell with blown-out windows, a jagged top of
 * walls at different heights, and a heap of rubble at the foot.
 */
export function addRuins(scene: THREE.Scene, tiledBox: (w: number, h: number, d: number, tile: number | null) => THREE.BufferGeometry) {
  const tex = ruinTexture();
  const mat = weather(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }), WEATHER.ruin, 'ruin');
  const heapMat = weather(new THREE.MeshStandardMaterial({ color: 0x77726a, roughness: 1, flatShading: true }), WEATHER.ruin, 'ruin-heap');
  const parts: THREE.BufferGeometry[] = [];
  const heaps: THREE.BufferGeometry[] = [];
  for (const ru of ruinLayout()) {
    const place = (g: THREE.BufferGeometry) => g.rotateY(ru.turn).translate(ru.x, 0, ru.z);
    parts.push(place(tiledBox(ru.w, ru.body, ru.d, 6).translate(0, ru.body / 2, 0)));
    for (const p of ru.pieces) {
      const t = 0.35;
      parts.push(place(tiledBox(p.along ? p.pw : t, p.ph, p.along ? t : p.pw, 6).translate(p.px, ru.body + p.ph / 2, p.pz)));
    }
    const heap = new THREE.ConeGeometry(ru.heap.r, ru.heap.h, 7, 1).scale(1, 1, ru.heap.sz);
    heaps.push(place(heap.translate(ru.heap.x, 0.5, ru.d / 2 + 0.8)));
  }
  const ruins = new THREE.Mesh(mergeGeometries(parts), mat);
  ruins.castShadow = ruins.receiveShadow = true;
  scene.add(ruins);
  scene.add(new THREE.Mesh(mergeGeometries(heaps), heapMat));
}
