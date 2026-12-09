import { describe, expect, it } from 'vitest';
import { angleDiff, applySpread, clamp, dirFromYawPitch, dist2D, dist3, isVec3, lerp, normalize, yawTowards, type Vec3 } from '../shared/math';

const len = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

/** A seeded random source, so a test that uses randomness gives the same numbers every run. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

describe('isVec3 (network input check)', () => {
  it('accepts exactly three finite numbers', () => {
    expect(isVec3([0, 1.5, -2])).toBe(true);
  });
  it.each([
    ['too short', [1, 2]],
    ['too long', [1, 2, 3, 4]],
    ['NaN', [0, NaN, 0]],
    ['Infinity', [Infinity, 0, 0]],
    ['strings', ['1', '2', '3']],
    ['an object', { 0: 1, 1: 2, 2: 3, length: 3 }],
    ['null', null],
  ])('rejects %s', (_, v) => {
    expect(isVec3(v)).toBe(false);
  });
});

describe('clamp and lerp', () => {
  it('clamp keeps a value within its limits', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.25, 0, 1)).toBe(0.25);
  });
  it('lerp blends between two values', () => {
    expect(lerp(2, 4, 0)).toBe(2);
    expect(lerp(2, 4, 1)).toBe(4);
    expect(lerp(2, 4, 0.5)).toBe(3);
  });
});

describe('angleDiff', () => {
  it('gives the short way round across ±π', () => {
    expect(angleDiff(3.1, -3.1)).toBeCloseTo(2 * Math.PI - 6.2, 9);
    expect(angleDiff(-3.1, 3.1)).toBeCloseTo(-(2 * Math.PI - 6.2), 9);
  });
  it('always stays within [-π, π]', () => {
    for (let a = -10; a <= 10; a += 0.37) {
      for (let b = -10; b <= 10; b += 0.53) {
        const d = angleDiff(a, b);
        expect(Math.abs(d)).toBeLessThanOrEqual(Math.PI + 1e-12);
        // And it really is the difference, up to whole turns
        expect(Math.cos(a + d)).toBeCloseTo(Math.cos(b), 9);
        expect(Math.sin(a + d)).toBeCloseTo(Math.sin(b), 9);
      }
    }
  });
});

describe('dirFromYawPitch and yawTowards', () => {
  it('yaw 0 looks down -Z, positive pitch looks up', () => {
    const fwd = dirFromYawPitch(0, 0);
    expect(fwd[0]).toBeCloseTo(0, 12);
    expect(fwd[1]).toBeCloseTo(0, 12);
    expect(fwd[2]).toBeCloseTo(-1, 12);
    expect(dirFromYawPitch(0, Math.PI / 2)[1]).toBeCloseTo(1, 12);
  });
  it('always gives a unit vector', () => {
    const rnd = seeded(7);
    for (let i = 0; i < 50; i++) {
      const d = dirFromYawPitch((rnd() - 0.5) * 20, (rnd() - 0.5) * Math.PI);
      expect(len(d)).toBeCloseTo(1, 12);
    }
  });
  it('yawTowards is the yaw that looks along a direction', () => {
    const rnd = seeded(11);
    for (let i = 0; i < 50; i++) {
      const yaw = (rnd() - 0.5) * 2 * Math.PI;
      const d = dirFromYawPitch(yaw, 0);
      expect(angleDiff(yawTowards(d[0], d[2]), yaw)).toBeCloseTo(0, 9);
    }
  });
});

describe('distances and normalize', () => {
  it('dist2D ignores height, dist3 does not', () => {
    expect(dist2D([0, 0, 0], [3, 10, 4])).toBe(5);
    expect(dist3([0, 0, 0], [2, 3, 6])).toBe(7);
  });
  it('normalize gives a unit vector', () => {
    expect(len(normalize([3, -4, 12]))).toBeCloseTo(1, 12);
  });
  it('normalize leaves a zero vector at zero instead of NaN', () => {
    expect(normalize([0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe('applySpread', () => {
  it('returns the direction untouched with no spread', () => {
    const d: Vec3 = [0, 0, -1];
    expect(applySpread(d, 0)).toBe(d);
  });
  it('stays a unit vector inside the cone, whatever the direction', () => {
    const rnd = seeded(3);
    const spread = 0.05;
    for (const d of [[0, 0, -1], [0, 1, 0], [0, -1, 0], normalize([1, 2, -3])] as Vec3[]) {
      for (let i = 0; i < 200; i++) {
        const out = applySpread(d, spread, rnd);
        expect(len(out)).toBeCloseTo(1, 9);
        const angle = Math.acos(Math.min(1, out[0] * d[0] + out[1] * d[1] + out[2] * d[2]));
        expect(angle).toBeLessThanOrEqual(spread + 1e-9);
      }
    }
  });
});
