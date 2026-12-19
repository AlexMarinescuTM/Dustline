import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MuzzleFlash, MuzzleLight } from '../src/game/muzzleFlash';

afterEach(() => { vi.restoreAllMocks(); });

describe('muzzle flashes', () => {
  it('keeps ignition for one render even after a slow frame, then expires', () => {
    const flash = new MuzzleFlash();
    expect(flash.group.visible).toBe(false);
    const peak = flash.fire('rifle');
    expect(flash.update(0.1)).toBe(peak);
    expect(flash.group.visible).toBe(true);
    expect(flash.update(0.1)).toBe(0);
    expect(flash.group.visible).toBe(false);
    flash.dispose();
  });

  it('cools and expands over 30 ms, in sync with the light in the world', () => {
    const flash = new MuzzleFlash();
    const light = new MuzzleLight(new THREE.Scene());
    const eye = new THREE.Vector3();
    const peak = flash.fire('pistol');
    light.flash(eye, new THREE.Vector3(0, 0, -1), peak);
    light.update(0.05, eye);
    expect(flash.update(0.05)).toBe(peak);
    const brightness = light.light.intensity;
    expect(brightness).toBeGreaterThan(0);
    light.update(0.015, eye);
    expect(flash.update(0.015)).toBeCloseTo(peak / 4);
    expect(light.light.intensity).toBeCloseTo(brightness / 4);
    expect(flash.group.scale.x).toBeGreaterThan(1);
    light.update(0.015, eye);
    expect(flash.update(0.015)).toBe(0);
    expect(light.light.intensity).toBe(0);
    expect(flash.group.visible).toBe(false);
    flash.dispose();
  });

  it('varies the plume and light together across shots from the same gun', () => {
    const flash = new MuzzleFlash();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const dim = flash.fire('rifle');
    const length = flash.group.children[0].scale.z;
    random.mockReturnValue(0.9);
    expect(flash.fire('rifle')).toBeGreaterThan(dim);
    expect(flash.group.children[0].scale.z).toBeGreaterThan(length);
    flash.dispose();
  });

  it('hides immediately and reuses a soldier’s flash without carrying over the brake jets', () => {
    const flash = new MuzzleFlash();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const sniper = flash.fire('sniper');
    const jets = () => flash.group.children.filter(child => child.visible);
    expect(jets()).toHaveLength(3);
    flash.hide();
    expect(flash.update(0)).toBe(0);
    expect(flash.group.visible).toBe(false);
    expect(flash.fire('mp5')).toBeLessThan(sniper);
    expect(jets()).toHaveLength(1);
    expect(flash.group.visible).toBe(true);
    flash.fire('sniper');
    expect(jets()).toHaveLength(3);
    flash.dispose();
  });
});
