import { describe, expect, it } from 'vitest';
import { smokeAtlasAlpha } from '../src/game/Effects';

// The smoke atlas the impact dust, a blast's cloud and the barrel wisps are drawn with
// (Effects.ts smokeAtlasAlpha): four ragged puffs, not round discs.

const CELL = 64;
const alpha = smokeAtlasAlpha(CELL);
const SIZE = CELL * 2;
/** A puff's alpha (0..1) at (u, v), -1..1 across its cell. */
const at = (k: number, u: number, v: number) => {
  const px = Math.min(CELL - 1, Math.floor(((u + 1) / 2) * CELL)), py = Math.min(CELL - 1, Math.floor(((v + 1) / 2) * CELL));
  return alpha[((k >> 1) * CELL + py) * SIZE + (k & 1) * CELL + px] / 255;
};
const ANGLES = 48;
/** How far out from the centre the puff reaches along each of ANGLES rays (where it thins below 0.05). */
const outline = (k: number) =>
  Array.from({ length: ANGLES }, (_, i) => {
    const a = (i / ANGLES) * Math.PI * 2;
    let reach = 0;
    for (let r = 0; r <= 1; r += 1 / CELL) if (at(k, Math.cos(a) * r, Math.sin(a) * r) > 0.05) reach = r;
    return reach;
  });

describe('smoke atlas', () => {
  it('is see-through at the edge of each cell, so a turned puff shows no square corner', () => {
    for (let k = 0; k < 4; k++)
      for (let i = 0; i < CELL; i++) {
        const e = (i + 0.5) / CELL * 2 - 1;
        for (const [u, v] of [[e, -1], [e, 0.99], [-1, e], [0.99, e]]) expect(at(k, u, v)).toBe(0);
      }
  });

  it('has a ragged outline, not a round one: how far a puff reaches varies a lot with direction', () => {
    for (let k = 0; k < 4; k++) {
      const reach = outline(k);
      const mean = reach.reduce((s, r) => s + r, 0) / ANGLES;
      expect(mean).toBeGreaterThan(0.3); // a puff, not a speck
      expect(Math.max(...reach) - Math.min(...reach)).toBeGreaterThan(0.3 * mean);
    }
  });

  it('is patchy inside: its alpha at the same distance from the centre is uneven', () => {
    for (let k = 0; k < 4; k++) {
      const ring = Array.from({ length: ANGLES }, (_, i) => at(k, Math.cos((i / ANGLES) * Math.PI * 2) * 0.3, Math.sin((i / ANGLES) * Math.PI * 2) * 0.3));
      expect(Math.max(...ring) - Math.min(...ring)).toBeGreaterThan(0.25);
    }
  });

  it('has four different shapes', () => {
    const outlines = [0, 1, 2, 3].map(outline);
    for (let a = 0; a < 4; a++)
      for (let b = a + 1; b < 4; b++) {
        const diff = outlines[a].reduce((s, r, i) => s + Math.abs(r - outlines[b][i]), 0) / ANGLES;
        expect(diff).toBeGreaterThan(0.03);
      }
  });
});
