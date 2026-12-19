import { beforeAll, describe, expect, it } from 'vitest';
import { synthesize, type SoundSamples } from '../src/game/audioSynth';

// The synthesized sounds are built from code (the recorded ones replace some once loaded: sound-files.test.ts), so a slip in the maths can leave one silent,
// clipped or full of NaN, which Web Audio plays as silence or a loud click. These check the whole bank.

/** Every buffer in the bank, with its path ("gunshot.rifle[2]"). */
function buffers(v: unknown, path = ''): [string, Float32Array][] {
  if (v instanceof Float32Array) return [[path, v]];
  if (Array.isArray(v)) return v.flatMap((x, i) => buffers(x, `${path}[${i}]`));
  if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => buffers(x, path ? `${path}.${k}` : k));
  return [];
}

function peak(x: Float32Array) {
  let p = 0;
  for (const s of x) p = Math.max(p, Math.abs(s));
  return p;
}

const SR = 48000;
let bank: SoundSamples;
let all: [string, Float32Array][];
beforeAll(() => {
  bank = synthesize(SR);
  all = buffers(bank);
});

describe('synthesize', () => {
  it('builds every sound', () => {
    expect(all.length).toBeGreaterThan(100);
    for (const [, x] of all) expect(x.length).toBeGreaterThan(0);
  });

  it('every sample is a real number', () => {
    const broken = all.filter(([, x]) => !x.every(Number.isFinite)).map(([p]) => p);
    expect(broken).toEqual([]);
  });

  it('nothing clips (every sample within ±1)', () => {
    const clipped = all.filter(([, x]) => peak(x) > 1).map(([p]) => p);
    expect(clipped).toEqual([]);
  });

  it('nothing is silent', () => {
    const silent = all.filter(([, x]) => peak(x) < 0.01).map(([p]) => p);
    expect(silent).toEqual([]);
  });

  it('variants of a sound differ, so repeats do not sound the same', () => {
    const [a, b] = bank.gunshot.rifle;
    expect(a.length === b.length && a.every((s, i) => s === b[i])).toBe(false);
  });

  it('fallback bursts have successive reports and fade to silence without a loop seam', () => {
    for (const x of bank.distantBurst) {
      const attack = peak(x.subarray(0, SR * 0.06));
      expect(attack).toBeGreaterThan(0.3);
      expect(peak(x.subarray(SR * 0.12, SR * 0.5))).toBeGreaterThan(attack * 0.5);
      expect(peak(x.subarray(-SR / 4))).toBeLessThan(attack * 0.05);
      expect(Math.abs(x[x.length - 1])).toBe(0);
    }
  });

  it('comes out exactly the same every time', () => {
    const again = buffers(synthesize(SR));
    expect(again.map(([p]) => p)).toEqual(all.map(([p]) => p));
    for (let i = 0; i < all.length; i++) expect(again[i][1], all[i][0]).toEqual(all[i][1]);
  });

  it('the reverb has two channels of the same length', () => {
    const [l, r] = bank.reverb;
    expect(l.length).toBe(r.length);
    expect(l.length).toBeGreaterThan(SR / 2);
  });
});
