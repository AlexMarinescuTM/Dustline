import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { Ellipsoid, RoundBox, RoundCone, SdfScene, meshSdf, smin, type Sdf, type V3 } from '../src/game/sdfMesh';

// The hands and boots are meshed from distance fields (sdfMesh.ts). A slip there shows as holes,
// flipped (dark) faces, seams or a surface off where it should be, so these check the mesher and
// the shapes on cases with known answers.

/** Edges used by one triangle only (holes), and triangles whose winding disagrees with their normals. */
function check(g: THREE.BufferGeometry) {
  const idx = g.index!.array;
  const p = g.attributes.position.array, n = g.attributes.normal.array;
  const edges = new Map<string, number>();
  let flipped = 0;
  for (let t = 0; t < idx.length; t += 3) {
    for (let s = 0; s < 3; s++) {
      const a = idx[t + s], b = idx[t + ((s + 1) % 3)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const m = [n[a] + n[b] + n[c], n[a + 1] + n[b + 1] + n[c + 1], n[a + 2] + n[b + 2] + n[c + 2]];
    if (f[0] * m[0] + f[1] * m[1] + f[2] * m[2] < 0) flipped++;
  }
  const open = [...edges.values()].filter((k) => k === 1).length;
  return { open, flipped, tris: idx.length / 3 };
}

/** The enclosed volume (divergence theorem over the triangles). */
function volume(g: THREE.BufferGeometry) {
  const idx = g.index!.array, p = g.attributes.position.array;
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

describe('meshSdf', () => {
  it('meshes a sphere closed, facing out, with the right volume and on its surface', () => {
    const r = 0.05;
    const sphere: Sdf = (x, y, z) => Math.hypot(x, y, z) - r;
    const g = meshSdf(sphere, { cell: 0.004, min: [-0.06, -0.06, -0.06], max: [0.06, 0.06, 0.06] })!;
    const c = check(g);
    expect(c.open).toBe(0);
    expect(c.flipped).toBe(0);
    expect(volume(g)).toBeCloseTo((4 / 3) * Math.PI * r ** 3, 5);
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) expect(Math.abs(Math.hypot(p[i], p[i + 1], p[i + 2]) - r)).toBeLessThan(0.0002);
  });

  it('meshes a blended scene closed (block culling keeps every shape that shapes the surface)', () => {
    // A palm and two fingers touching: the fingers blend into the palm but not into each other
    const up: [V3, V3, V3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const scene = new SdfScene({ shapes: [new RoundBox([0, 0, 0], up, [0.03, 0.03, 0.01], 0.008)], blend: 0.01 }, [
      { shapes: [new RoundCone([-0.01, 0.03, 0], [-0.01, 0.08, 0], 0.01, 0.008, 0.86, [0, 0, 1])], blend: 0.003, join: 0.008 },
      { shapes: [new RoundCone([0.01, 0.03, 0], [0.01, 0.08, 0], 0.01, 0.008, 0.86, [0, 0, 1])], blend: 0.003, join: 0.008 },
    ]);
    const g = meshSdf(scene, { cell: 0.0025 })!;
    const c = check(g);
    expect(c.open).toBe(0);
    expect(c.flipped).toBeLessThan(c.tris * 0.002); // only where the two fingers touch, at most
    // Every vertex on the surface: culled shapes must not move it
    const p = g.attributes.position.array;
    let off = 0;
    for (let i = 0; i < p.length; i += 3) if (Math.abs(scene.d(p[i], p[i + 1], p[i + 2])) > 0.0005) off++;
    expect(off).toBeLessThan(p.length / 3 / 100);
  });
});

describe('shapes', () => {
  it('a round cone is continuous where its side meets its caps (no seam at the joints)', () => {
    // Tapering both ways, and steeply, so a slip in the side's slope shows
    for (const [ra, rb] of [[0.012, 0.007], [0.006, 0.014]]) {
      const cone = new RoundCone([0, 0, 0], [0, 0.05, 0], ra, rb);
      // Walk lines across the shape at many heights and radii: neighbouring samples may differ by
      // no more than their spacing (a distance field changes no faster than the distance moved)
      const step = 0.0002;
      for (let x = 0; x <= 0.03; x += 0.0025) {
        let prev = cone.d(x, -0.03, 0);
        for (let y = -0.03 + step; y <= 0.08; y += step) {
          const d = cone.d(x, y, 0);
          expect(Math.abs(d - prev)).toBeLessThanOrEqual(step * 1.0001);
          prev = d;
        }
      }
      // And exact on its surface: the tip of either end, and where the side touches the first end's
      // sphere (the side is tangent to both spheres, at an angle set by the taper)
      expect(cone.d(0, 0.05 + rb, 0)).toBeCloseTo(0, 6);
      expect(cone.d(0, -ra, 0)).toBeCloseTo(0, 6);
      const slope = (ra - rb) / 0.05, side = Math.sqrt(1 - slope * slope);
      expect(cone.d(ra * side, ra * slope, 0)).toBeCloseTo(0, 6);
    }
  });

  it('an ellipsoid is zero on its surface and negative inside', () => {
    const e = new Ellipsoid([0.01, 0, 0], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.02, 0.01, 0.005]);
    expect(e.d(0.03, 0, 0)).toBeCloseTo(0, 6);
    expect(e.d(0.01, 0.01, 0)).toBeCloseTo(0, 6);
    expect(e.d(0.01, 0, 0.005)).toBeCloseTo(0, 6);
    expect(e.d(0.01, 0, 0)).toBeLessThan(0);
  });

  it('smin blends two shapes into one no further out than either', () => {
    expect(smin(0.01, 0.02, 0.005)).toBe(0.01); // far apart: just the nearer
    expect(smin(0.01, 0.01, 0.004)).toBeCloseTo(0.009, 9); // equal: pulled in by a quarter of the blend
  });
});
