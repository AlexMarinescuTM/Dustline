import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MuzzleFlash } from '../src/game/muzzleFlash';

beforeEach(() => {
  // No rasterizer is needed to test the real flash's visibility and lifetime.
  const gradient = () => ({ addColorStop: () => {} });
  const context = {
    translate: () => {}, save: () => {}, restore: () => {}, rotate: () => {}, scale: () => {},
    beginPath: () => {}, moveTo: () => {}, quadraticCurveTo: () => {}, arc: () => {},
    fill: () => {}, fillRect: () => {}, createLinearGradient: gradient, createRadialGradient: gradient,
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('muzzle flash visibility', () => {
  it('survives the first slow frame, then expires instead of remaining lit', () => {
    // Exercise both ends of the random flash lifetime.
    for (const random of [0, 0.999]) {
      vi.spyOn(Math, 'random').mockReturnValue(random);
      const flash = new MuzzleFlash(0.2);
      expect(flash.group.visible).toBe(false);
      flash.fire();
      flash.update(0.1);
      expect(flash.group.visible).toBe(true);
      flash.update(0.1);
      expect(flash.group.visible).toBe(false);
      flash.dispose();
    }
  });

  it('expires at the shot lifetime during normal frames', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // 50 ms flame
    const flash = new MuzzleFlash(0.2);
    flash.fire();
    for (let i = 0; i < 11; i++) flash.update(1 / 240);
    expect(flash.group.visible).toBe(true);
    for (let i = 0; i < 2; i++) flash.update(1 / 240);
    expect(flash.group.visible).toBe(false);
    flash.dispose();
  });

  it('can be hidden immediately and re-fired after a weapon switch', () => {
    const flash = new MuzzleFlash(0.2);
    flash.fire();
    flash.hide();
    flash.update(0);
    expect(flash.group.visible).toBe(false);
    flash.fire();
    flash.update(0.1);
    expect(flash.group.visible).toBe(true);
    flash.dispose();
  });
});
