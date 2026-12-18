// The first-person gun's motion (src/game/viewMotion.ts): bob, sway, landing dip and sprint carry
// on springs, and hand shapes that dissolve into each other during a reload.
import { describe, expect, it } from 'vitest';
import { handShapeAt, SPRINT_FIRE_READY, ViewMotion, type MotionInput } from '../src/game/viewMotion';

const still: MotionInput = { speed: 0, onGround: true, ads: 0, sprinting: false, lookDX: 0, lookDY: 0 };

/** Runs `secs` at `fps`, `input(t)` each frame; returns the motion after each frame. */
function run(secs: number, fps: number, input: (t: number) => Partial<MotionInput>, m = new ViewMotion()) {
  const out: { t: number; bx: number; by: number; swayX: number; dip: number; sprint: number; roll: number }[] = [];
  for (let i = 0; i < secs * fps; i++) {
    const t = i / fps;
    m.step(1 / fps, { ...still, ...input(t) });
    out.push({ t, bx: m.bx, by: m.by, swayX: m.swayX, dip: m.dip, sprint: m.sprint, roll: m.roll });
  }
  return out;
}

/** The largest change in speed from one frame to the next (m/s per frame) */
const maxJerk = (xs: number[], fps: number) => {
  let worst = 0;
  for (let i = 2; i < xs.length; i++) worst = Math.max(worst, Math.abs((xs[i] - 2 * xs[i - 1] + xs[i - 2]) * fps));
  return worst;
};

describe('the step bob', () => {
  it('is smooth at every footfall (the old |cos| had a sharp corner)', () => {
    const fps = 144;
    const ys = run(3, fps, () => ({ speed: 5.5 })).slice(fps).map((f) => f.by);
    // The old bob at the same speed and size
    let phase = 0;
    const old: number[] = [];
    for (let i = 0; i < 2 * fps; i++) {
      phase += (6 + 5.5 * 1.2) / fps;
      old.push(-Math.abs(Math.cos(phase)) * 0.012);
    }
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(0.012, 3); // as big as before
    expect(maxJerk(ys, fps)).toBeLessThan(maxJerk(old, fps) / 4);
  });

  it('fades out on leaving the ground instead of snapping', () => {
    const fps = 60;
    // Take off at the bottom of a step, where the old bob dropped its full 12 mm in one frame
    const walk = run(1.5, fps, () => ({ speed: 5.5 }));
    const low = walk.reduce((p, c, i) => (i > fps && c.by < walk[p].by ? i : p), fps);
    const f = run(2, fps, (t) => ({ speed: 5.5, onGround: t < (low + 1) / fps }));
    expect(f[low].by).toBeLessThan(-0.011);
    for (let i = 1; i < f.length; i++) expect(Math.abs(f[i].by - f[i - 1].by)).toBeLessThan(0.003); // walking itself moves it up to 2.5 mm a frame
  });
});

describe('the landing dip', () => {
  it('ignores a tiny step down, scales a short drop, and caps a long fall', () => {
    const peakAfter = (airTime: number) => {
      const m = new ViewMotion();
      for (let i = 0; i < airTime * 1000; i++) m.step(0.001, { ...still, onGround: false });
      return Math.max(...run(0.25, 240, () => ({}), m).map((f) => f.dip));
    };
    expect(peakAfter(0.02)).toBe(0);
    const jump = peakAfter(0.3);
    expect(jump).toBeGreaterThan(0.8);
    expect(peakAfter(0.17)).toBeCloseTo(jump / 2, 6);
    expect(peakAfter(1)).toBeCloseTo(jump, 6);
  });

  it('springs down and back up with a small rebound, never jumping in one frame', () => {
    const fps = 60;
    const f = run(1.5, fps, (t) => ({ onGround: t < 0.2 || t >= 0.5 }));
    const after = f.filter((x) => x.t >= 0.5);
    const peak = Math.max(...after.map((x) => x.dip));
    const peakAt = after.find((x) => x.dip === peak)!.t - 0.5;
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThan(1.1);
    expect(peakAt).toBeGreaterThan(0.04);
    expect(peakAt).toBeLessThan(0.12);
    for (let i = 1; i < f.length; i++) expect(Math.abs(f[i].dip - f[i - 1].dip)).toBeLessThan(0.45); // the old one went 0 → 1
    expect(Math.min(...after.map((x) => x.dip))).toBeGreaterThan(-0.2); // a small rebound
    expect(Math.abs(f.at(-1)!.dip)).toBeLessThan(0.01);
  });
});

describe('camera and hands following the feet', () => {
  const moving = { ...still, speed: 5.5, stridePhase: 0.25 };
  const pose = (m: ViewMotion) => [m.bx, m.by, m.cameraY, m.roll];
  const warm = () => {
    const m = new ViewMotion();
    for (let i = 0; i < 240; i++) m.step(1 / 120, moving);
    return m;
  };

  it('follows the supplied stride phase without advancing an independent clock', () => {
    const m = warm();
    const before = pose(m);
    m.step(0.1, moving);
    pose(m).forEach((value, i) => expect(value).toBeCloseTo(before[i], 10));
    expect(m.bx).toBeGreaterThan(0.01);
    m.step(0, { ...moving, stridePhase: 0.75 });
    expect(m.bx).toBeLessThan(-0.01);
    expect(m.cameraY).toBeCloseTo(before[2], 10); // two footfalls per full stride
  });

  it('wraps the stride without a camera or weapon discontinuity', () => {
    const m = warm();
    m.step(0, { ...moving, stridePhase: 1 - 1e-6 });
    const before = pose(m);
    m.step(0, { ...moving, stridePhase: 1e-6 });
    pose(m).forEach((value, i) => expect(Math.abs(value - before[i])).toBeLessThan(1e-6));
  });

  it('settles the camera and hands after stopping or leaving the ground', () => {
    for (const input of [still, { ...moving, onGround: false }]) {
      const m = warm();
      expect(Math.abs(m.cameraY)).toBeGreaterThan(0.01);
      for (let i = 0; i < 120; i++) m.step(1 / 120, input);
      for (const value of pose(m)) expect(Math.abs(value)).toBeLessThan(1e-6);
    }
  });

  it('suppresses breathing and reduces camera movement while aiming', () => {
    const idle = new ViewMotion(), aimed = new ViewMotion();
    for (let i = 0; i < 60; i++) {
      idle.step(1 / 120, still);
      aimed.step(1 / 120, { ...still, ads: 1 });
    }
    expect(Math.abs(idle.breath)).toBeGreaterThan(0.5);
    expect(aimed.breath).toBe(0);
    const m = warm();
    const hipCamera = Math.abs(m.cameraY);
    m.step(0, { ...moving, ads: 1 });
    expect(Math.abs(m.cameraY)).toBeGreaterThan(0);
    expect(Math.abs(m.cameraY)).toBeLessThan(hipCamera / 3);
  });
});

describe('the sway behind the mouse', () => {
  it('is the same at any frame rate, and swings back past centre once when the mouse stops', () => {
    // A steady turn (mouse counts per second), then stop
    const at = (fps: number) => run(0.8, fps, (t) => ({ lookDX: t < 0.3 ? 600 / fps : 0 }));
    const a = at(60), b = at(240);
    const sample = (f: ReturnType<typeof at>, t: number) => f.reduce((p, c) => (Math.abs(c.t - t) < Math.abs(p.t - t) ? c : p)).swayX;
    for (const t of [0.15, 0.3, 0.45]) expect(sample(a, t)).toBeCloseTo(sample(b, t), 3);
    expect(sample(b, 0.3)).toBeLessThan(-0.003); // left behind a turn to the right
    expect(Math.max(...b.filter((f) => f.t > 0.3).map((f) => f.swayX))).toBeGreaterThan(0); // swings past
    expect(Math.abs(b.at(-1)!.swayX)).toBeLessThan(0.002);
    expect(Math.sign(b.find((f) => f.t >= 0.3)!.roll)).toBe(Math.sign(sample(b, 0.3))); // and tilts with it
  });
});

describe('the sprint carry', () => {
  it('eases in and out', () => {
    const fps = 144;
    const f = run(1, fps, (t) => ({ sprinting: t < 0.5, speed: 8 }));
    expect(f[0].sprint).toBeLessThan(0.01);
    expect(f[2].sprint - f[1].sprint).toBeGreaterThan(f[1].sprint - f[0].sprint);
    expect(f.find((x) => x.t >= 0.45)!.sprint).toBeGreaterThan(0.97);
    expect(f.at(-1)!.sprint).toBeLessThan(0.03);
  });

  // Firing ends a sprint, and the gun fires once the carry is below SPRINT_FIRE_READY: soon, but
  // not while the gun is still turned for running
  it('lets the gun fire about 0.11 s after a full sprint ends, at any frame rate', () => {
    for (const fps of [30, 60, 144, 240]) {
      const f = run(1.5, fps, (t) => ({ sprinting: t < 1, speed: 8 }));
      const ready = f.find((x) => x.t >= 1 && x.sprint < SPRINT_FIRE_READY)!.t - 1;
      expect(ready).toBeGreaterThan(0.08);
      expect(ready).toBeLessThan(0.14);
    }
  });
});

describe('hand shapes during a reload', () => {
  const spans: [number, number, number][] = [[0.2, 0.5, 2], [0.5, 0.6, 3]];
  it('shows the span’s shape, with the one before fading out on top for a moment', () => {
    expect(handShapeAt(spans, null, 0.05)).toEqual({ shape: 0, from: -1, w: 0 });
    expect(handShapeAt(spans, 0.1, 0.05)).toEqual({ shape: 0, from: -1, w: 0 });
    const a = handShapeAt(spans, 0.21, 0.05);
    expect(a.shape).toBe(2);
    expect(a.from).toBe(0);
    expect(a.w).toBeCloseTo(0.8, 6);
    expect(handShapeAt(spans, 0.3, 0.05).from).toBe(-1);
    const b = handShapeAt(spans, 0.52, 0.05); // one shape straight into another
    expect([b.shape, b.from]).toEqual([3, 2]);
    expect(b.w).toBeCloseTo(0.6, 6);
    const c = handShapeAt(spans, 0.62, 0.05); // back to the grip
    expect([c.shape, c.from]).toEqual([0, 3]);
  });
});
