import { describe, expect, it } from 'vitest';
import { LIMITER_WORKLET, PeakLimiter } from '../src/game/peakLimiter';

// The master output's look-ahead limiter (peakLimiter.ts): nothing over its ceiling gets out,
// anything under it passes untouched (only late by the look-ahead), and it lets go after a peak.

const SR = 48000;
let seed = 3;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** Runs `chans` through a fresh limiter in blocks of 128 (as the audio thread does), returning the output. */
function run(chans: Float32Array[], lim = new PeakLimiter(SR, chans.length)) {
  const out = chans.map((c) => c.slice());
  for (let i = 0; i < out[0].length; i += 128) lim.process(out.map((c) => c.subarray(i, i + 128)));
  return { out, lim };
}

describe('PeakLimiter', () => {
  it('never lets a sample out over its ceiling, whatever comes in', () => {
    const n = SR;
    const l = new Float32Array(n), r = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const spike = rand() < 0.002 ? 6 * rand() : 0; // gunshot-like spikes on top of a loud bed
      l[i] = (rand() * 2 - 1) * 1.2 + spike;
      r[i] = (rand() * 2 - 1) * 0.6 - spike;
    }
    const { out } = run([l, r]);
    for (const c of out) for (const v of c) expect(Math.abs(v)).toBeLessThanOrEqual(0.89 + 1e-6);
  });

  it('passes anything under the ceiling unchanged, only late by the look-ahead', () => {
    const n = 4800;
    const x = Float32Array.from({ length: n }, (_, i) => 0.85 * Math.sin(i * 0.05));
    const { out, lim } = run([x, x.map((v) => -v)]);
    for (let i = lim.n; i < n; i++) {
      expect(out[0][i]).toBeCloseTo(x[i - lim.n], 6);
      expect(out[1][i]).toBeCloseTo(-x[i - lim.n], 6);
    }
  });

  it('turns down ahead of a peak, and lets go over its release', () => {
    const n = SR;
    const x = new Float32Array(n).fill(0.1);
    x[1000] = 3; // one sharp spike
    const { out, lim } = run([x]);
    const at = 1000 + lim.n; // where the spike comes out
    expect(Math.abs(out[0][at])).toBeCloseTo(0.89, 3);
    expect(out[0][at - 1]).toBeLessThan(0.1); // already turned down before it
    expect(out[0][at + Math.round(0.6 * SR)]).toBeCloseTo(0.1, 3); // back to full gain within 0.6 s
  });

  it('runs as the worklet module, standing alone', () => {
    let Processor: (new () => { process: (i: Float32Array[][], o: Float32Array[][]) => boolean }) | undefined;
    class AudioWorkletProcessor {}
    // The module's source as the audio thread would run it: no imports, only its globals
    new Function('registerProcessor', 'AudioWorkletProcessor', 'sampleRate', LIMITER_WORKLET)(
      (name: string, p: typeof Processor) => {
        expect(name).toBe('peak-limiter');
        Processor = p;
      },
      AudioWorkletProcessor,
      SR,
    );
    const node = new Processor!();
    const input = [Float32Array.from({ length: 128 }, () => 2)]; // mono in, as a mono source would come
    const output = [new Float32Array(128), new Float32Array(128)];
    for (let k = 0; k < 4; k++) expect(node.process([input], [output])).toBe(true);
    for (const c of output) for (const v of c) expect(Math.abs(v)).toBeLessThanOrEqual(0.89 + 1e-6);
    expect(output[1][127]).toBeCloseTo(0.89, 3); // both channels fed from the one input
    expect(node.process([[]], [output])).toBe(true); // nothing connected: silence, no error
  });
});
