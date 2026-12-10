// Soldiers' footwork (src/game/footwork.ts): springs that ease a change in and out, and feet that
// stay planted while a standing soldier turns, stepping to catch up.
import { describe, expect, it } from 'vitest';
import { angleDiff } from '../shared/math';
import { Footwork, MAX_TWIST, spring, STEP_TWIST, type FootOut, type FootXZ } from '../src/game/footwork';

describe('spring', () => {
  it('eases in and out: no jump in speed at the start, no overshoot at the end', () => {
    const s = { x: 0, v: 0 };
    const dt = 1 / 144;
    let last = 0, maxStep = 0;
    const firstSteps: number[] = [];
    for (let i = 0; i < 144; i++) {
      spring(s, 1, 0.065, dt);
      const step = s.x - last;
      if (i < 3) firstSteps.push(step);
      maxStep = Math.max(maxStep, step);
      expect(s.x).toBeLessThanOrEqual(1 + 1e-9);
      last = s.x;
    }
    expect(s.x).toBeGreaterThan(0.999);
    expect(firstSteps[0]).toBeLessThan(maxStep * 0.25); // starts slowly...
    expect(firstSteps[2]).toBeGreaterThan(firstSteps[0]); // ...and speeds up
    // The old exponential chase (e^-14t) moved fastest on the very first frame
    expect(1 - Math.exp(-14 * dt)).toBeGreaterThan(firstSteps[0] * 5);
  });

  it('is the same at any frame rate', () => {
    const at = (fps: number) => {
      const s = { x: 0, v: 0 };
      for (let i = 0; i < 0.2 * fps; i++) spring(s, 1, 0.1, 1 / fps);
      return s.x;
    };
    expect(at(30)).toBeCloseTo(at(240), 3);
  });
});

const REST: FootXZ[] = [{ x: -0.115, z: 0.02 }, { x: 0.115, z: 0.02 }];
const out = (): FootOut[] => [{ x: 0, z: 0, lift: 0, twist: 0 }, { x: 0, z: 0, lift: 0, twist: 0 }];
const world = (p: FootOut, x: number, z: number, yaw: number) => ({
  x: x + p.x * Math.cos(yaw) + p.z * Math.sin(yaw),
  z: z - p.x * Math.sin(yaw) + p.z * Math.cos(yaw),
});

/** A soldier standing at the origin, turning at `rate` (rad/s) for `turn` seconds, then still. */
function turnOnTheSpot(rate: number, turn: number) {
  const fw = new Footwork();
  const o = out();
  const dt = 1 / 120;
  let yaw = 0;
  const frames: { yaw: number; feet: { x: number; z: number; lift: number; twist: number }[] }[] = [];
  for (let t = 0; t < turn + 1; t += dt) {
    if (t < turn) yaw += rate * dt;
    fw.update(dt, true, 0, 0, yaw, REST, REST, o);
    frames.push({ yaw, feet: o.map((p) => ({ ...world(p, 0, 0, yaw), lift: p.lift, twist: p.twist })) });
  }
  return { fw, frames, yaw };
}

describe('feet planted while turning on the spot', () => {
  it('stay put on the ground, and only move when they step', () => {
    const { frames } = turnOnTheSpot(1.5, 1);
    for (let i = 1; i < frames.length; i++) {
      for (const k of [0, 1]) {
        const a = frames[i - 1].feet[k], b = frames[i].feet[k];
        const moved = Math.hypot(b.x - a.x, b.z - a.z) > 1e-9 || Math.abs(angleDiff(a.twist + frames[i - 1].yaw, b.twist + frames[i].yaw)) > 1e-9;
        if (moved) expect(a.lift > 0 || b.lift > 0).toBe(true);
      }
    }
  });

  it('step to catch up, both feet, and end square under the body', () => {
    const { frames, fw } = turnOnTheSpot(1.5, 1);
    const steps = [0, 1].map((k) => frames.filter((f, i) => f.feet[k].lift > 0 && !(frames[i - 1]?.feet[k].lift > 0)).length);
    expect(steps[0]).toBeGreaterThanOrEqual(1);
    expect(steps[1]).toBeGreaterThanOrEqual(1);
    expect(steps[0] + steps[1]).toBeLessThanOrEqual(8); // a shuffle, not a dance
    for (const f of frames) for (const p of f.feet) expect(Math.abs(p.twist)).toBeLessThanOrEqual(MAX_TWIST + 1e-9);
    const end = frames.at(-1)!;
    expect(fw.stepping).toBe(false);
    for (const p of end.feet) expect(Math.abs(p.twist)).toBeLessThan(0.15);
  });

  it('a small turn needs no step', () => {
    const { frames } = turnOnTheSpot(1, STEP_TWIST * 0.6);
    expect(frames.every((f) => f.feet.every((p) => p.lift === 0))).toBe(true);
    expect(frames.at(-1)!.feet[0].twist).toBeCloseTo(-STEP_TWIST * 0.6, 1); // the leg turned instead
  });

  it('hand back to the gait quickly when the soldier walks off', () => {
    const fw = new Footwork();
    const o = out();
    fw.update(1 / 60, true, 0, 0, 0, REST, REST, o);
    expect(fw.weight).toBe(1);
    for (let i = 0; i < 18; i++) fw.update(1 / 60, false, 0, -i * 0.02, 0, REST, REST, o);
    expect(fw.weight).toBeLessThan(0.05);
  });

  it('stand where a respawn puts the soldier, without trailing back', () => {
    const fw = new Footwork();
    const o = out();
    fw.update(1 / 60, true, 0, 0, 0, REST, REST, o);
    fw.update(1 / 60, true, 30, 10, 0, REST, REST, o);
    expect(o[0].x).toBeCloseTo(REST[0].x, 6);
    expect(o[1].z).toBeCloseTo(REST[1].z, 6);
  });
});
