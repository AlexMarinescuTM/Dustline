import { describe, expect, it } from 'vitest';
import type { Box } from '../shared/map';
import { MAP_BOXES } from '../shared/map';
import type { Vec3 } from '../shared/math';
import { reflections } from '../src/game/reflections';

// Echoes off the level (reflections.ts): the first-order reflections found by mirroring the sound's
// source in each upright face.

const wall = (x: number, kind: Box['kind'] = 'concrete'): Box => ({ min: [x, 0, -10], max: [x + 0.5, 3, 10], kind });

describe('reflections', () => {
  it('finds the slap off a wall beside you, from the right point and with the right delay', () => {
    const ears: Vec3 = [0, 1.6, 0];
    const [r, ...rest] = reflections(ears, ears, [wall(5)]);
    expect(rest).toEqual([]);
    expect(r.at[0]).toBeCloseTo(5);
    expect(r.at[1]).toBeCloseTo(1.6);
    expect(r.at[2]).toBeCloseTo(0);
    expect(r.path).toBeCloseTo(10); // there and back
    expect(r.extra).toBeCloseTo(10);
  });

  it('puts the reflection point where the angles of arrival and departure match', () => {
    const src: Vec3 = [0, 1.5, -4];
    const ears: Vec3 = [0, 1.5, 4];
    const [r] = reflections(src, ears, [wall(3)]);
    expect(r.at).toEqual([3, 1.5, 0].map((v, i) => expect.closeTo(v, 6) as unknown as number));
    expect(r.path).toBeCloseTo(2 * Math.hypot(3, 4));
    expect(r.extra).toBeCloseTo(10 - 8);
  });

  it('has no echo off the back of a face, past its edge, or around a blocking box', () => {
    const ears: Vec3 = [0, 1.6, 0];
    expect(reflections(ears, ears, [wall(-5.5)])).toHaveLength(1); // its face at x = -5 faces you
    // The wall between the source and the listener: neither face has both in front of it
    expect(reflections([0, 1.6, 0], [8, 1.6, 0], [wall(5)])).toEqual([]);
    // Over a 1 m sandbag line, the mirror point at head height is off the face
    expect(reflections(ears, ears, [{ min: [5, 0, -10], max: [5.8, 1, 10], kind: 'sandbag' }])).toEqual([]);
    // A tall box between you and the wall hides it
    const blocker: Box = { min: [2, 0, -1], max: [2.5, 3, 1], kind: 'concrete' };
    expect(reflections(ears, ears, [wall(5), blocker]).every((r) => r.at[0] < 2.1)).toBe(true);
  });

  it('a soft face sends back less, and duller, than a hard one', () => {
    const ears: Vec3 = [0, 1.6, 0];
    const [hard] = reflections(ears, ears, [wall(5, 'container')]);
    const [soft] = reflections(ears, ears, [{ ...wall(5), kind: 'sandbag' }]);
    expect(soft.level).toBeLessThan(hard.level);
    expect(soft.cutoff).toBeLessThan(hard.cutoff);
  });

  it('skips echoes that would merge with the sound itself, and keeps the strongest few', () => {
    const ears: Vec3 = [0, 1.6, 0];
    expect(reflections(ears, ears, [wall(0.5)])).toEqual([]); // 1 m round trip
    const many = Array.from({ length: 12 }, (_, i) => wall(4 + i * 3));
    // Only the nearest wall is in sight (each hides the ones behind it)
    expect(reflections(ears, ears, many)).toHaveLength(1);
  });

  it('keeps the strongest echoes in sight: a strong face hidden behind a box makes room for a weaker one', () => {
    const ears: Vec3 = [0, 1.6, 0];
    const blocker: Box = { min: [2, 0, -1], max: [2.5, 3, 1], kind: 'concrete' };
    // Strongest first: the blocker's own face (2 m off), the container behind it (hidden), the far sandbags
    const boxes = [wall(5, 'container'), blocker, wall(-9.5, 'sandbag')];
    const list = reflections(ears, ears, boxes, 2);
    expect(list.map((r) => r.at[0])).toEqual([expect.closeTo(2, 6), expect.closeTo(-9, 6)]);
  });

  it('asked for fewer, gives the first of the full list, in order', () => {
    // Visibility is checked strongest first and stops at `max`: the same as checking all and keeping the best
    const spots: Vec3[] = [[0, 1.6, -10], [-20, 1.6, -15], [12, 1.6, 25], [27, 1.6, 27], [-25, 1.2, 5], [8, 1.6, -22]];
    for (const a of spots) {
      for (const b of spots) {
        const all = reflections(a, b, MAP_BOXES, 1000, 1000);
        for (const max of [1, 2, 3, 6]) expect(reflections(a, b, MAP_BOXES, max, 1000)).toEqual(all.slice(0, max));
      }
    }
  });

  it('on the real map, finds echoes in sensible numbers and every echo is in the arena', () => {
    const spots: Vec3[] = [[0, 1.6, -10], [-20, 1.6, -15], [12, 1.6, 25], [27, 1.6, 27]];
    for (const a of spots) {
      for (const b of spots) {
        const list = reflections(a, b, MAP_BOXES);
        expect(list.length).toBeLessThanOrEqual(6);
        for (const r of list) {
          expect(Math.abs(r.at[0])).toBeLessThanOrEqual(31.5);
          expect(Math.abs(r.at[2])).toBeLessThanOrEqual(31.5);
          expect(r.path).toBeLessThanOrEqual(140);
          expect(r.level).toBeGreaterThan(0);
          expect(r.level).toBeLessThanOrEqual(1);
        }
        for (let i = 1; i < list.length; i++) expect(list[i - 1].level / Math.max(1, list[i - 1].path)).toBeGreaterThanOrEqual(list[i].level / Math.max(1, list[i].path) - 1e-12);
      }
    }
    // Standing in a corner of the perimeter walls: both walls slap back
    expect(reflections([28, 1.6, 28], [28, 1.6, 28], MAP_BOXES).length).toBeGreaterThanOrEqual(2);
  });
});
