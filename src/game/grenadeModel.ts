// The M67 fragmentation grenade: a steel sphere painted olive drab with a yellow band (high
// explosive), the M213 fuze screwed into its top, the safety lever ("spoon") running down its side,
// and the safety pin through the fuze with its pull ring. Built to the real sizes (64 mm across,
// about 90 mm tall) with the same detail as the guns. Used for the grenade in your hand, grenades in
// flight and the spoon that flies off.
import * as THREE from 'three';
import { GRENADE } from '../../shared/constants';
import { lathe, projectUVs, rbox, withSurface } from './gunParts';
import { PartBuilder, type V3 } from './parts';
import { bake, cylX } from './viewParts';

const R = GRENADE.radius;

export interface GrenadeMats {
  paint: THREE.MeshStandardMaterial; // olive drab painted steel
  band: THREE.MeshStandardMaterial; // the yellow marking band
  bare: THREE.MeshStandardMaterial; // paint chipped through to steel
  zinc: THREE.MeshStandardMaterial; // the fuze: zinc-plated steel
  wire: THREE.MeshStandardMaterial; // the pin and its ring: bright steel wire
}

let mats: GrenadeMats | null = null;
/** The grenade's materials (made once, shared by every grenade). */
export function grenadeMats(): GrenadeMats {
  if (mats) return mats;
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  mats = {
    paint: withSurface(std({ color: 0x4d5338, roughness: 0.68, metalness: 0.25 }), 'paint', 0.8),
    band: withSurface(std({ color: 0xc7a032, roughness: 0.66, metalness: 0.15 }), 'paint', 0.75),
    bare: withSurface(std({ color: 0x77796f, roughness: 0.56, metalness: 0.78 }), 'steel', 0.12),
    zinc: withSurface(std({ color: 0x8f918a, roughness: 0.42, metalness: 0.75 }), 'steel', 0.1),
    wire: std({ color: 0xc2c3bd, roughness: 0.28, metalness: 0.9 }),
  };
  mats.paint.name = 'M67 olive paint';
  mats.band.name = 'M67 yellow marking paint';
  mats.bare.name = 'M67 exposed steel';
  mats.zinc.name = 'M67 zinc plated fuze';
  mats.wire.name = 'M67 safety wire';
  return mats;
}

/** Small irregular paint chips that expose the steel shell; kept off the yellow band. */
function paintChips(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  let seed = 0x6d6731;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const up = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);
  const n = new THREE.Vector3(), tangent = new THREE.Vector3(), bitangent = new THREE.Vector3();
  const p = new THREE.Vector3(), center = new THREE.Vector3();

  for (let i = 0; i < 104; i++) {
    const y = random() * 2 - 1;
    if (y > 0.72 && y < 0.8) continue; // preserve the yellow identification band
    const a = random() * Math.PI * 2;
    const ring = Math.sqrt(1 - y * y);
    n.set(Math.cos(a) * ring, y, Math.sin(a) * ring);
    tangent.crossVectors(n, Math.abs(y) > 0.92 ? xAxis : up).normalize();
    bitangent.crossVectors(n, tangent).normalize();
    center.copy(n).multiplyScalar(R + 0.000045);

    const long = random() < 0.28;
    const length = (0.00028 + random() * 0.00105) * (long ? 1.65 : 1);
    const width = length * (long ? 0.12 + random() * 0.22 : 0.32 + random() * 0.68);
    const corners = 5 + Math.floor(random() * 3);
    const ringPoints: THREE.Vector3[] = [];
    const phase = random() * Math.PI * 2;
    for (let j = 0; j < corners; j++) {
      const t = phase + (j / corners) * Math.PI * 2;
      const wobble = 0.68 + random() * 0.58;
      p.copy(center)
        .addScaledVector(tangent, Math.cos(t) * length * wobble)
        .addScaledVector(bitangent, Math.sin(t) * width * wobble)
        .normalize()
        .multiplyScalar(R + 0.000045);
      ringPoints.push(p.clone());
    }
    for (let j = 0; j < corners; j++) {
      for (const point of [center, ringPoints[j], ringPoints[(j + 1) % corners]]) {
        positions.push(point.x, point.y, point.z);
        uvs.push(point.x, point.z);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/** A grenade's parts: the body with the fuze, and the spoon and the pin with its ring, which come off. */
export interface M67 {
  group: THREE.Group; // origin at the body's centre, +Y towards the fuze
  spoon: THREE.Group; // pivots where the lever hooks into the top of the fuze
  pin: THREE.Group; // pulled out along −X
}

/**
 * The safety lever's path down the grenade, in the plane x = 0 ([y, z] points): over the top of
 * the fuze, bent down past its head, then following the body 3.5 mm off it to just below the middle.
 */
function spoonPath(): [number, number][] {
  const pts: [number, number][] = [
    [0.0545, -0.006],
    [0.0565, 0.004],
    [0.0545, 0.0115],
    [0.046, 0.0158],
    [0.038, 0.0168],
  ];
  const rs = R + 0.0035;
  for (let a = 28; a <= 112; a += 7) {
    const t = (a * Math.PI) / 180;
    pts.push([rs * Math.cos(t), rs * Math.sin(t)]);
  }
  return pts;
}

/**
 * A strip of sheet metal `width` wide (along x, centred on `x`) and `thick` thick, bent along a path
 * in the plane x = `x`: one piece, smooth along its length, with crisp edges and closed ends.
 */
function strip(pts: [number, number][], width: number, thick: number, x = 0): THREE.BufferGeometry {
  const n = pts.length;
  // Each point's normal across the strip (in the y-z plane), from the path's direction there
  const normals = pts.map((_, i) => {
    const [ya, za] = pts[Math.max(0, i - 1)];
    const [yb, zb] = pts[Math.min(n - 1, i + 1)];
    const l = Math.hypot(yb - ya, zb - za);
    return [-(zb - za) / l, (yb - ya) / l] as const;
  });
  const pos: number[] = [];
  const index: number[] = [];
  const x0 = x - width / 2, x1 = x + width / 2;
  // The section's corners at point i: [x, offset along the normal]
  const corner = (i: number, cx: number, k: number) => {
    const [y, z] = pts[i];
    const [ny, nz] = normals[i];
    return [cx, y + ny * k, z + nz * k];
  };
  const h = thick / 2;
  // Four long faces, each its own band of vertices so the edges between them stay crisp
  const faces: [number, number, number, number][] = [
    [x0, h, x1, h], // one side
    [x1, h, x1, -h],
    [x1, -h, x0, -h], // the other side
    [x0, -h, x0, h],
  ];
  for (const [ax, ak, bx, bk] of faces) {
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) pos.push(...corner(i, ax, ak), ...corner(i, bx, bk));
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  // The two ends
  for (const [i, flip] of [[0, true], [n - 1, false]] as const) {
    const base = pos.length / 3;
    pos.push(...corner(i, x0, h), ...corner(i, x1, h), ...corner(i, x1, -h), ...corner(i, x0, -h));
    if (flip) index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // Faces wound the wrong way round for this path's turn: flip them all
  geo.computeBoundingSphere();
  const probe = new THREE.Vector3().fromBufferAttribute(geo.attributes.normal as THREE.BufferAttribute, 0);
  const [ny0, nz0] = normals[0];
  if (probe.y * ny0 + probe.z * nz0 < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
    geo.setIndex(index);
    geo.computeVertexNormals();
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return geo;
}

/** Builds an M67 (casting and receiving shadows). */
export function buildM67(): M67 {
  const m = grenadeMats();
  const group = new THREE.Group();

  // Body: the sphere, the weld seam round its middle, the yellow band, and the collar round the fuze
  const body = new PartBuilder();
  const sphere: [number, number][] = [];
  for (let a = -90; a <= 60; a += 5) {
    const t = (a * Math.PI) / 180;
    sphere.push([R * Math.sin(t), Math.max(1e-4, R * Math.cos(t))]);
  }
  body.add(lathe(sphere, 36, true, 'y'), m.paint, [0, 0, 0]);
  const chips = new THREE.Mesh(paintChips(), m.bare);
  chips.name = 'Paint chips';
  chips.castShadow = false;
  chips.receiveShadow = true;
  group.add(chips);
  body.add(new THREE.TorusGeometry(R, 0.0007, 6, 48).rotateX(Math.PI / 2), m.paint, [0, 0, 0]); // weld seam
  const band: [number, number][] = [];
  for (let a = 38; a <= 47; a += 3) {
    const t = (a * Math.PI) / 180;
    band.push([(R + 0.0002) * Math.sin(t), (R + 0.0002) * Math.cos(t)]);
  }
  body.add(lathe(band, 36, true, 'y'), m.band, [0, 0, 0]);
  body.add(lathe([[0.026, 0.0165], [0.0295, 0.0158], [0.0305, 0.0142], [0.0305, 0.0098]], 36, false, 'y'), m.paint, [0, 0, 0]); // collar

  // Fuze (M213): threaded neck, hex nut, body, the striker housing on top, and the lugs the
  // lever and pin pass through
  body.add(lathe([[0.0295, 0.0098], [0.034, 0.0098]], 24, false, 'y'), m.zinc, [0, 0, 0]);
  for (let i = 0; i < 4; i++) body.add(new THREE.TorusGeometry(0.0098, 0.0005, 4, 24).rotateX(Math.PI / 2), m.zinc, [0, 0.0302 + i * 0.001, 0]); // threads
  body.add(new THREE.CylinderGeometry(0.0122, 0.0122, 0.0048, 6), m.zinc, [0, 0.0364, 0]); // hex
  body.add(lathe([[0.0388, 0.0104], [0.0505, 0.0102], [0.0525, 0.0088], [0.0545, 0.0052], [0.0552, 0]], 24, true, 'y'), m.zinc, [0, 0, 0]);
  body.add(rbox(0.0072, 0.012, 0.016, 0.0012), m.zinc, [0.0062, 0.0468, 0.004]); // lugs, either side of the lever
  body.add(rbox(0.0072, 0.012, 0.016, 0.0012), m.zinc, [-0.0062, 0.0468, 0.004]);
  body.add(cylX(0.0024, 0.021, 12), m.zinc, [0, 0.0468, 0.0108]); // the lever's pivot
  bake(body, group);

  // The spoon: the lever with its folded edges, hooked under the fuze's lip
  const spoon = new THREE.Group();
  const pivot: V3 = [0, 0.0545, 0.0115];
  const sp = new PartBuilder();
  const path = spoonPath();
  sp.add(strip(path, 0.0148, 0.0011), m.paint, [0, 0, 0]);
  sp.add(strip(path.slice(4), 0.0011, 0.0034, 0.0072), m.paint, [0, 0, 0]); // folded edges, for stiffness
  sp.add(strip(path.slice(4), 0.0011, 0.0034, -0.0072), m.paint, [0, 0, 0]);
  sp.add(rbox(0.016, 0.0028, 0.0035, 0.0008), m.paint, [0, 0.0548, -0.0068]); // the hook over the fuze
  bake(sp, spoon);
  for (const c of spoon.children) (c as THREE.Mesh).geometry.translate(-pivot[0], -pivot[1], -pivot[2]);
  spoon.position.set(...pivot);
  group.add(spoon);

  // The pin through the lugs and lever, bent over on the far side, and its pull ring on this side
  const pin = new THREE.Group();
  const pb = new PartBuilder();
  pb.add(cylX(0.0011, 0.032, 8), m.wire, [-0.002, 0.0468, 0.0108]);
  pb.limb([0.014, 0.0468, 0.0108], [0.018, 0.041, 0.0135], 0.0011, m.wire, 0, 1, 8); // bent end
  pb.limb([-0.018, 0.0468, 0.0108], [-0.0205, 0.0475, 0.0108], 0.0012, m.wire, 0, 1, 8); // the loop to the ring
  pb.add(new THREE.TorusGeometry(0.0115, 0.0012, 8, 40), m.wire, [-0.0285, 0.0395, 0.0108], [0, 0, 0.3]);
  bake(pb, pin);
  group.add(pin);

  return { group, spoon, pin };
}

/** Just the spoon (for the one that flies off a thrown grenade), with its origin at its middle. */
export function spoonGeometry(): THREE.BufferGeometry {
  const m = grenadeMats();
  const sp = new PartBuilder();
  sp.add(strip(spoonPath(), 0.0148, 0.0011), m.paint, [0, 0, 0]);
  const g = new THREE.Group();
  sp.build(g, false);
  const geo = (g.children[0] as THREE.Mesh).geometry;
  geo.computeBoundingBox();
  const c = geo.boundingBox!.getCenter(new THREE.Vector3());
  geo.translate(-c.x, -c.y, -c.z);
  projectUVs(geo);
  return geo;
}
