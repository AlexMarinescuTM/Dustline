// Soft shapes for the soldiers (Soldier.ts): padded gear and smooth limbs, in place of boxes with
// chamfered corners and stacked capsules, which read as blocks.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * A padded piece of gear (a pouch, a plate in its carrier, a pack, a strap): a box `w` x `h` x `d`
 * with well-rounded edges (radius `r`, at least a quarter of its thinnest side) and each face puffed
 * out in its middle by `puff` of its thinnest side, as stuffed nylon is. Smooth all over (shared
 * normals): a soft thing has no hard edge. No UVs: PartBuilder lays its own (metres).
 */
export function soft(w: number, h: number, d: number, r: number, puff = 0.1): THREE.BufferGeometry {
  return cached(`soft ${w} ${h} ${d} ${r} ${puff}`, () => makeSoft(w, h, d, r, puff));
}

/**
 * Each shape is made once and handed out as a copy: every soldier has the same pouches, pads and
 * belt, and making them (a rounded box, its seams welded, each face puffed out) cost about 15 ms a
 * soldier, a stutter whenever one joins. The caller owns the copy (PartBuilder moves and disposes it).
 */
const made = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geo = made.get(key);
  if (!geo) made.set(key, (geo = make()));
  return geo.clone();
}

function makeSoft(w: number, h: number, d: number, r: number, puff: number): THREE.BufferGeometry {
  const thin = Math.min(w, h, d);
  const rr = Math.min(Math.max(r, thin * 0.25), w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const box = new RoundedBoxGeometry(w, h, d, rr > 0.02 ? 3 : 2, rr); // enough to look round, at its size
  box.deleteAttribute('uv');
  box.deleteAttribute('normal');
  const geo = mergeVertices(box, 1e-6);
  box.dispose();
  const p = geo.attributes.position;
  const k = puff * thin;
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const bulge = (a: number, b: number) => (1 - Math.min(1, a * a)) * (1 - Math.min(1, b * b));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = x / hw, v = y / hh, t = z / hd;
    // each face's middle out by k, its edges where they were
    p.setXYZ(i, x + Math.sign(x) * k * bulge(v, t) * Math.abs(u), y + Math.sign(y) * k * bulge(u, t) * Math.abs(v), z + Math.sign(z) * k * bulge(u, v) * Math.abs(t));
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * A smooth limb down from a joint: turned round the y axis, from y = 0 down to y = -`length`, its
 * radius `radius(s)` along it (s: 0 at the top joint, 1 at the bottom one), each end closed by a
 * dome of the radius there centred on the joint, so the next limb's dome fills the joint as it
 * bends. `radial`: segments round it; `rings`: along it.
 */
export function smoothLimb(length: number, radius: (s: number) => number, radial = 20, rings = 16): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const rTop = radius(0), rBot = radius(1);
  const DOME = 6;
  // bottom pole up to the bottom joint's equator, the body, then up over the top dome to its pole
  for (let i = 0; i <= DOME; i++) {
    const a = (i / DOME) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(1e-5, rBot * Math.sin(a)), -length - rBot * Math.cos(a)));
  }
  for (let i = rings - 1; i >= 1; i--) {
    const s = i / rings;
    pts.push(new THREE.Vector2(radius(s), -length * s));
  }
  for (let i = DOME; i >= 0; i--) {
    const a = (i / DOME) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(1e-5, rTop * Math.sin(a)), rTop * Math.cos(a)));
  }
  const lathe = new THREE.LatheGeometry(pts, radial);
  lathe.deleteAttribute('uv');
  lathe.deleteAttribute('normal');
  const geo = mergeVertices(lathe, 1e-7); // close the seam where the turn meets itself
  lathe.dispose();
  geo.computeVertexNormals();
  return geo;
}

/**
 * A padded band round the body (the war belt): an oval ring `w` wide and `d` deep (outside), `h`
 * tall and `thick` thick, its edges rounded. Turned round y, then squashed to the oval.
 */
export function softBand(w: number, d: number, h: number, thick: number, radial = 32): THREE.BufferGeometry {
  return cached(`band ${w} ${d} ${h} ${thick} ${radial}`, () => makeBand(w, d, h, thick, radial));
}

function makeBand(w: number, d: number, h: number, thick: number, radial: number): THREE.BufferGeometry {
  const R = w / 2, ri = R - thick, c = Math.min(thick, h) * 0.45; // outer and inner radius, the edges' round
  const pts: THREE.Vector2[] = [];
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= 4; i++) {
      const a = a0 + (i / 4) * (Math.PI / 2);
      pts.push(new THREE.Vector2(cx + c * Math.cos(a), cy + c * Math.sin(a)));
    }
  };
  // the cross-section counter-clockwise (out along the bottom, up the outside), so its faces face out
  corner(ri + c, -h / 2 + c, Math.PI);
  corner(R - c, -h / 2 + c, -Math.PI / 2);
  corner(R - c, h / 2 - c, 0);
  corner(ri + c, h / 2 - c, Math.PI / 2);
  pts.push(pts[0].clone());
  const lathe = new THREE.LatheGeometry(pts, radial);
  lathe.deleteAttribute('uv');
  lathe.deleteAttribute('normal');
  const geo = mergeVertices(lathe, 1e-7);
  lathe.dispose();
  geo.scale(1, 1, d / w);
  geo.computeVertexNormals();
  return geo;
}

/** A smooth step from 0 (at or below `a`) to 1 (at or above `b`). */
export const ease = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
