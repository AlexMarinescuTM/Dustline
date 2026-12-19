import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../shared/constants';
import { MAP_BOXES } from '../shared/map';
import { lineOfSight } from '../shared/physics';
import { distanceMix } from '../src/game/Audio';
import { synthesize } from '../src/game/audioSynth';
import { SOUND_FILES, SOUND_GAINS, SOUND_LEADS } from '../src/game/soundFiles';
import { impactSoundPoint, surfaceAt } from '../src/game/surfaces';

// The recorded sounds (public/sounds/, listed in soundFiles.ts by tools/sounds/build.ts) replace
// synthesized ones by their place in the sound bank. These check the list, the files and the bank
// agree, that every recording's license lets it sit in a public repository, and the distance mix.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOUNDS = path.join(ROOT, 'public/sounds');
const recipe = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/sounds/recipe.json'), 'utf8')) as {
  sources: Record<string, { license: string; url: string }>;
  slots: Record<string, { src: string; dur: number }[]>;
};

describe('recorded sounds', () => {
  it('covers the five surfaces, movement, falling brass and bot vocals', () => {
    for (const surface of ['sand', 'stone', 'metal', 'wood', 'masonry']) {
      for (const slot of ['impact', 'magDrop', 'footstep', 'runStep', 'landing']) {
        expect(SOUND_FILES[`${slot}.${surface}`]).toBeGreaterThan(0);
      }
    }
    for (const slot of ['gear', 'casing.rifle', 'casing.pistol', 'casingSand', 'botDeath']) {
      expect(SOUND_FILES[slot]).toBeGreaterThan(1);
    }
  });

  it('has multiple takes for each weapon at every listening distance and for background bursts', () => {
    for (const weapon of Object.keys(WEAPONS)) {
      for (const slot of ['gunshotOwn', 'gunshot', 'gunshotMid', 'gunshotFar']) {
        expect(SOUND_FILES[`${slot}.${weapon}`]).toBeGreaterThanOrEqual(2);
      }
    }
    expect(SOUND_FILES.distantBurst).toBeGreaterThanOrEqual(2);
  });

  it('each replaces a list of variants in the synthesized bank', () => {
    const bank = synthesize(8000) as unknown as Record<string, unknown>;
    for (const slot of Object.keys(SOUND_FILES)) {
      let v: unknown = bank;
      for (const k of slot.split('.')) v = (v as Record<string, unknown> | undefined)?.[k];
      expect(Array.isArray(v), slot).toBe(true);
    }
  });

  it('every listed file is there, and nothing else, within the size budget', () => {
    const want = Object.entries(SOUND_FILES).flatMap(([slot, n]) => Array.from({ length: n }, (_, i) => `${slot}-${i}.m4a`));
    const have = fs.readdirSync(SOUNDS).filter((f) => f.endsWith('.m4a'));
    expect(have.sort()).toEqual(want.sort());
    const bytes = have.reduce((s, f) => s + fs.statSync(path.join(SOUNDS, f)).size, 0);
    expect(bytes).toBeLessThan(2 * 1024 * 1024);
  });

  it('the list matches the recipe, and gains and timings only name recorded sounds', () => {
    expect(Object.fromEntries(Object.entries(recipe.slots).map(([k, v]) => [k, v.length]))).toEqual(SOUND_FILES);
    for (const k of [...Object.keys(SOUND_GAINS), ...Object.keys(SOUND_LEADS)]) expect(SOUND_FILES[k], k).toBeGreaterThan(0);
  });

  it('each sound is timed by a moment inside every one of its takes', () => {
    for (const [slot, lead] of Object.entries(SOUND_LEADS)) {
      expect(lead, slot).toBeGreaterThan(0);
      for (const t of recipe.slots[slot]) expect(lead, slot).toBeLessThan(t.dur);
    }
  });

  it('every recording is public domain (CC0) and credited', () => {
    const credits = fs.readFileSync(path.join(SOUNDS, 'CREDITS.md'), 'utf8');
    const used = new Set(Object.values(recipe.slots).flatMap((takes) => takes.map((t) => t.src)));
    for (const src of used) {
      expect(recipe.sources[src]?.license, src).toMatch(/CC0/);
      expect(credits).toContain(recipe.sources[src].url);
    }
  });
});

describe('impact audio', () => {
  it('keeps a container strike clear on the exposed side and muffled on the other', () => {
    const box = MAP_BOXES.find((b) => b.kind === 'container')!;
    const [x, , z] = box.max;
    const face: [number, number, number] = [x - 1, 1, z];
    expect(surfaceAt(face, [0, 0, 1])).toBe('metal');
    const point = impactSoundPoint(face, [0, 0, 1]);
    expect(lineOfSight(point, [x - 1, 1.6, z + 2], [box])).toBe(true);
    expect(lineOfSight(point, [x - 1, 1.6, box.min[2] - 2], [box])).toBe(false);
  });
});

describe('distanceMix', () => {
  it('crossfades close → mid → far at equal power', () => {
    for (let d = 0; d <= 120; d += 0.5) {
      const [n, m, f] = distanceMix(d);
      expect(n * n + m * m + f * f).toBeCloseTo(1, 9);
      for (const w of [n, m, f]) expect(w).toBeGreaterThanOrEqual(-1e-12);
    }
    expect(distanceMix(5)).toEqual([1, 0, 0]);
    expect(distanceMix(35)[1]).toBeCloseTo(1);
    expect(distanceMix(90)[2]).toBeCloseTo(1);
  });

  it('the close share only falls and the far share only rises with distance', () => {
    let last = distanceMix(0);
    for (let d = 1; d <= 120; d++) {
      const now = distanceMix(d);
      expect(now[0]).toBeLessThanOrEqual(last[0] + 1e-12);
      expect(now[2]).toBeGreaterThanOrEqual(last[2] - 1e-12);
      last = now;
    }
  });
});
