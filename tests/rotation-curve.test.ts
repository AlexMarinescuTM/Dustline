import { describe, expect, it } from 'vitest';
import { Euler, Quaternion, Vector3 } from 'three';
import { rotationAt } from '../src/game/rotationCurve';

const keys = [0, 0.13, 0.6, 1].map((t) => ({ t }));
const poses = [[0, 0, 0], [0.4, -0.3, 0.2], [0.8, 0.2, -0.1], [0.1, 0.5, 0.3]]
  .map(([x, y, z]) => new Quaternion().setFromEuler(new Euler(x, y, z)));
const at = (i: number, u: number, qs = poses) => rotationAt(keys, qs, i, u, new Quaternion());
const negate = (q: Quaternion) => new Quaternion(-q.x, -q.y, -q.z, -q.w);
// Small world-space angular displacement / elapsed time; independent of quaternion sign.
function velocity(a: Quaternion, b: Quaternion, dt: number) {
  let delta = b.clone().multiply(a.clone().invert());
  if (delta.w < 0) delta = negate(delta);
  return new Vector3(delta.x, delta.y, delta.z).multiplyScalar(2 / dt);
}

describe('timed wrist rotations', () => {
  it('passes through every keyed pose and stays normalized between them', () => {
    for (let i = 0; i < keys.length - 1; i++) {
      expect(at(i, 0).angleTo(poses[i])).toBeLessThan(1e-7);
      expect(at(i, 1).angleTo(poses[i + 1])).toBeLessThan(1e-7);
      for (let n = 0; n <= 20; n++) expect(at(i, n / 20).length()).toBeCloseTo(1, 12);
    }
  });

  it('takes the same path for every equivalent quaternion sign combination', () => {
    for (let mask = 0; mask < 16; mask++) {
      const signed = poses.map((q, i) => mask & (1 << i) ? negate(q) : q.clone());
      for (let i = 0; i < keys.length - 1; i++) {
        for (let n = 0; n <= 20; n++) {
          expect(at(i, n / 20, signed).angleTo(at(i, n / 20))).toBeLessThan(1e-7);
        }
      }
    }
  });

  it('carries angular velocity through unevenly spaced intermediate keys', () => {
    const dt = 1e-6;
    for (let i = 1; i < keys.length - 1; i++) {
      const incoming = velocity(at(i - 1, 1 - dt / (keys[i].t - keys[i - 1].t)), poses[i], dt);
      const outgoing = velocity(poses[i], at(i, dt / (keys[i + 1].t - keys[i].t)), dt);
      expect(incoming.length()).toBeGreaterThan(0.1); // no stop at each intermediate key
      expect(incoming.distanceTo(outgoing)).toBeLessThan(0.001);
    }
  });

  it('comes to rest at the start and end of an action', () => {
    const dt = 1e-6;
    expect(velocity(poses[0], at(0, dt / 0.13), dt).length()).toBeLessThan(0.001);
    expect(velocity(at(2, 1 - dt / 0.4), poses[3], dt).length()).toBeLessThan(0.001);
  });

  it('stops at a held pose, holds it exactly, then eases out', () => {
    const held = [poses[0], poses[1], negate(poses[1]), poses[3]];
    for (let n = 0; n <= 20; n++) expect(at(1, n / 20, held).angleTo(poses[1])).toBeLessThan(1e-7);
    const dt = 1e-6;
    expect(velocity(at(0, 1 - dt / 0.13, held), held[1], dt).length()).toBeLessThan(0.001);
    expect(velocity(held[2], at(2, dt / 0.4, held), dt).length()).toBeLessThan(0.001);
  });
});
