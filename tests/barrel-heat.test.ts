import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../shared/constants';
import { BarrelHeat, WISPS } from '../src/game/barrelHeat';

const DT = 1 / 60;

/** Fires `shots` rounds from the rifle at its full rate, cooling between them; returns the barrel. */
function burst(shots: number, barrel = new BarrelHeat()) {
  for (let i = 0; i < shots; i++) {
    barrel.shot('rifle');
    barrel.cool(WEAPONS.rifle.fireInterval, 'rifle');
  }
  return barrel;
}

/** How long (s) wisps keep rising after the shooting stops, and how many rise in that time. */
function afterglow(barrel: BarrelHeat) {
  let t = 0, wisps = 0;
  while (barrel.smoke > 0 && t < 60) {
    wisps += barrel.wisps(DT);
    barrel.cool(DT, 'rifle');
    t += DT;
  }
  return { t, wisps };
}

describe('barrel heat and smoke', () => {
  it('single shots and short taps leave no wisps, only their small puffs', () => {
    expect(burst(1).smoke).toBe(0);
    expect(burst(3).smoke).toBe(0);
    expect(burst(5).wisps(1)).toBeLessThanOrEqual(1);
    // Aimed single shots, one every 3 s, never heat it up enough
    const aimed = new BarrelHeat();
    for (let i = 0; i < 20; i++) {
      aimed.shot('rifle');
      aimed.cool(3, 'rifle');
    }
    expect(aimed.heat).toBeLessThan(WISPS.start);
  });

  it('the more you shoot, the more smoke and the longer it stays', () => {
    const ten = afterglow(burst(10));
    const mag = afterglow(burst(30));
    const two = afterglow(burst(60));
    expect(ten.t).toBeGreaterThan(3);
    expect(ten.t).toBeLessThan(8);
    expect(mag.t).toBeGreaterThan(8);
    expect(mag.t).toBeLessThan(14);
    expect(mag.t).toBeGreaterThan(ten.t);
    expect(two.t).toBeGreaterThan(mag.t);
    expect(mag.wisps).toBeGreaterThan(ten.wisps);
    expect(two.wisps).toBeGreaterThan(mag.wisps);
  });

  it('stays discreet: the heat never reaches 1, and a full magazine gives at most about 20 faint wisps a second', () => {
    const b = burst(300);
    expect(b.heat).toBeLessThan(1);
    const hot = burst(30);
    let wisps = 0;
    for (let i = 0; i < 60; i++) wisps += hot.wisps(DT);
    expect(wisps).toBeLessThanOrEqual(20);
  });

  it('a barrel cools while put away (the pistol a little faster)', () => {
    const rifle = burst(30), pistol = new BarrelHeat();
    pistol.heat = rifle.heat;
    rifle.cool(5, 'rifle');
    pistol.cool(5, 'pistol');
    expect(pistol.heat).toBeLessThan(rifle.heat);
    rifle.cool(120, 'rifle');
    expect(rifle.heat).toBe(0);
  });
});
