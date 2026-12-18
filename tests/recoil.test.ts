import { afterEach, describe, expect, it, vi } from 'vitest';
import { Recoil } from '../src/game/viewMotion';

afterEach(() => vi.restoreAllMocks());

describe('visible recoil', () => {
  it('starts without a pose jump, peaks shortly after the shot, then settles', () => {
    const r = new Recoil();
    r.fire();
    expect(r.kick).toBe(0);
    expect(r.yaw).toBe(0);
    const kicks: number[] = [];
    for (let i = 0; i < 240; i++) {
      r.update(1 / 240);
      kicks.push(r.kick);
    }
    const peak = Math.max(...kicks);
    const peakTime = (kicks.indexOf(peak) + 1) / 240;
    expect(peak).toBeGreaterThan(0.5);
    expect(peakTime).toBeGreaterThan(0.015);
    expect(peakTime).toBeLessThan(0.04);
    expect(Math.min(...kicks)).toBeGreaterThanOrEqual(0);
    expect(r.kick).toBeLessThan(1e-6);
    expect(Math.abs(r.yaw)).toBeLessThan(1e-6);
  });

  it('adds a burst shot without resetting the moving gun', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.75);
    const burst = new Recoil(), single = new Recoil(), extra = new Recoil();
    for (const r of [burst, single]) { r.fire(); r.update(0.03); }
    const before = [burst.kick, burst.yaw];
    burst.fire();
    extra.fire();
    expect([burst.kick, burst.yaw]).toEqual(before);
    burst.update(0.01);
    single.update(0.01);
    extra.update(0.01);
    expect(burst.kick).toBeGreaterThan(single.kick);
    expect(burst.yaw).toBeGreaterThan(single.yaw);
    expect(burst.kick).toBeCloseTo(single.kick + extra.kick, 10);
    expect(burst.yaw).toBeCloseTo(single.yaw + extra.yaw, 10);
  });

  it('gives the same burst recovery at 30, 60, 144 and 240 FPS', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.25);
    const simulate = (fps: number) => {
      const r = new Recoil();
      const samples: number[] = [];
      // Fire every 1/6 s: every frame rate lands on exactly the same shot times.
      for (let shot = 0; shot < 4; shot++) {
        r.fire();
        for (let frame = 0; frame < fps / 6; frame++) r.update(1 / fps);
        samples.push(r.kick, r.yaw);
      }
      return samples;
    };
    const reference = simulate(240);
    for (const fps of [30, 60, 144]) {
      simulate(fps).forEach((value, i) => expect(value).toBeCloseTo(reference[i], 10));
    }
  });

  it('scales the shot strength without changing its timing', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.75);
    const light = new Recoil(), heavy = new Recoil();
    light.fire(0.5);
    heavy.fire(2);
    for (let frame = 0; frame < 60; frame++) {
      light.update(1 / 240);
      heavy.update(1 / 240);
      expect(heavy.kick).toBeCloseTo(light.kick * 4, 10);
      expect(heavy.yaw).toBeCloseTo(light.yaw * 4, 10);
    }
  });

  it('clears both motion and stored momentum on reset', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.75);
    const r = new Recoil();
    r.fire();
    r.update(0.01);
    r.reset();
    expect([r.kick, r.yaw]).toEqual([0, 0]);
    r.update(0.02);
    expect([r.kick, r.yaw]).toEqual([0, 0]);
    const fresh = new Recoil();
    for (const recoil of [r, fresh]) { recoil.fire(); recoil.update(0.02); }
    expect([r.kick, r.yaw]).toEqual([fresh.kick, fresh.yaw]);
  });
});
