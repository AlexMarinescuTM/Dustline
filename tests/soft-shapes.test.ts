import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ease, smoothLimb, soft, softBand } from '../src/game/softShapes';

// The soldiers' soft shapes (softShapes.ts): padded gear, smooth limbs and the belt. Each is closed,
// faces outwards (or it would be lit from inside and culled from outside) and has the size asked for.

/** The volume a closed mesh holds: positive when its faces face outwards. */
function volume(g: THREE.BufferGeometry) {
  const p = g.attributes.position, idx = g.index!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(p, idx.getX(i));
    b.fromBufferAttribute(p, idx.getX(i + 1));
    c.fromBufferAttribute(p, idx.getX(i + 2));
    v += a.dot(b.clone().cross(c)) / 6;
  }
  return v;
}

const size = (g: THREE.BufferGeometry) => {
  g.computeBoundingBox();
  return g.boundingBox!.getSize(new THREE.Vector3());
};

describe("the soldiers' soft shapes", () => {
  it('pads a pouch: rounded, puffed out a little, closed and facing out', () => {
    const w = 0.08, h = 0.125, d = 0.05;
    const g = soft(w, h, d, 0.013, 0.1);
    const s = size(g);
    // as big as asked, and each face out in its middle by up to a tenth of the thinnest side
    expect(s.x).toBeGreaterThanOrEqual(w - 1e-6);
    expect(s.x).toBeLessThanOrEqual(w + 2 * 0.1 * d + 1e-6);
    expect(s.y).toBeLessThanOrEqual(h + 2 * 0.1 * d + 1e-6);
    expect(s.z).toBeGreaterThan(d);
    const v = volume(g);
    expect(v).toBeGreaterThan(0.8 * w * h * d); // the rounded corners take a little off
    expect(v).toBeLessThan(1.3 * w * h * d);
    // smooth: every corner shared, so one normal per point
    expect(g.attributes.uv).toBeUndefined();
    expect(g.index).not.toBeNull();
  });

  it('makes a limb one smooth shape with a dome over each joint, as wide as asked along it', () => {
    const len = 0.42, r = (s: number) => THREE.MathUtils.lerp(0.1, 0.083, ease(0.3, 0.85, s));
    const g = smoothLimb(len, r);
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.max.y).toBeCloseTo(r(0), 4); // the top dome over the hip
    expect(box.min.y).toBeCloseTo(-len - r(1), 4); // the bottom one under the knee
    expect(box.max.x).toBeCloseTo(0.1, 3);
    // half-way down, its radius is the profile's
    const p = g.attributes.position;
    let mid = 0;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) + len / 2) < 1e-6) mid = Math.max(mid, Math.hypot(p.getX(i), p.getZ(i)));
    expect(mid).toBeCloseTo(r(0.5), 3);
    // closed and facing out: about the volume of the tube and its two half-spheres
    const tube = Math.PI * r(0.5) ** 2 * len + (2 / 3) * Math.PI * (r(0) ** 3 + r(1) ** 3);
    expect(volume(g) / tube).toBeGreaterThan(0.9);
    expect(volume(g) / tube).toBeLessThan(1.1);
  });

  it('wraps the belt round the waist as an oval band, facing out', () => {
    const g = softBand(0.43, 0.29, 0.065, 0.035);
    const s = size(g);
    expect(s.x).toBeCloseTo(0.43, 3);
    expect(s.z).toBeCloseTo(0.29, 3);
    expect(s.y).toBeCloseTo(0.065, 3);
    // a ring, not a disc: the volume of the band (an oval ring 3.5 cm thick), less its rounded edges
    const ring = Math.PI * (0.215 * 0.145 - (0.215 - 0.035) * (0.145 - 0.035 * (0.29 / 0.43))) * 0.065;
    expect(volume(g) / ring).toBeGreaterThan(0.75);
    expect(volume(g) / ring).toBeLessThan(1.05);
  });
});
