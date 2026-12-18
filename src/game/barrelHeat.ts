// Barrel heat, and the smoke it gives off: a cold barrel barely smokes, a hot one does, and keeps
// smoking for a while after the shooting stops.
//
// Real guns smoke after sustained fire mostly from oil and fouling burning off the hot barrel, so
// the smoke follows the barrel's heat, not each shot. Games that do this well (and mods that add
// it) keep a heat value that every shot raises and that falls off over time, and let it set how
// much smoke there is and how long it hangs. Kept faint on purpose: players dislike barrel smoke
// that hides the target, so the own gun's smoke is fainter still when aiming (Effects.barrelWisp).
//
// - Heat: 0 (cold) to 1 (never quite reached). Each shot adds a share of what is left to 1, so the
//   first shots heat the barrel most and a long burst levels off; it cools exponentially.
// - Shot puffs (Effects.muzzleSmoke): the puff each shot leaves grows with the heat: more of it,
//   thicker and longer lived.
// - Wisps (Effects.barrelWisp): above WISPS.start, thin smoke rises from the muzzle all the time,
//   more and longer lived the hotter it is, trailing the muzzle as it moves, until it cools.
//   Single shots and short taps leave none; a 10-round burst from the rifle about 5 s of them, a
//   full magazine about 10 s.
import type { WeaponId } from '../../shared/constants';

/** How much each shot heats the barrel (a share of what is left to 1), and how fast it cools (s). */
export const BARREL_HEAT: Record<WeaponId, { perShot: number; cool: number }> = {
  rifle: { perShot: 0.05, cool: 8 }, // 7.62 mm, 670 rpm
  pistol: { perShot: 0.06, cool: 6 }, // a lighter barrel: heats and cools a little faster
  sniper: { perShot: 0.09, cool: 10 }, // a magnum load heats more each shot; the heavy barrel cools slowly
  mp5: { perShot: 0.035, cool: 6 }, // 9 mm at 800 rpm: little heat a shot, but many shots; a light barrel cools fast
  shotgun: { perShot: 0.08, cool: 7 }, // a 12 gauge load: a lot of powder a shot, but slow shots; a thin barrel
};

/** The wisps rising from a hot barrel: from what heat, how many a second at most, and how long they last. */
export const WISPS = {
  start: 0.2, // below this heat, none
  rate: 30, // a second, at full heat (many faint ones, so they blend into a thin trail)
  life: [1.2, 4] as [number, number], // seconds, just above `start` and at full heat
  opacity: [0.03, 0.08] as [number, number],
};

export class BarrelHeat {
  heat = 0;
  private carry = 0; // wisps owed from earlier frames (fractions of one)

  /** A shot: heats the barrel by a share of what is left to 1. */
  shot(weapon: WeaponId) {
    this.heat += BARREL_HEAT[weapon].perShot * (1 - this.heat);
  }

  /** Cools the barrel over `dt` seconds. */
  cool(dt: number, weapon: WeaponId) {
    this.heat *= Math.exp(-dt / BARREL_HEAT[weapon].cool);
    if (this.heat < 1e-3) this.heat = 0;
  }

  /** How strongly smoke rises from the barrel now: 0 at WISPS.start or below, 1 at full heat. */
  get smoke() {
    return Math.max(0, (this.heat - WISPS.start) / (1 - WISPS.start));
  }

  /** How many wisps to let rise over the next `dt` seconds (fractions carried to the next call). */
  wisps(dt: number) {
    const s = this.smoke;
    if (s <= 0) {
      this.carry = 0;
      return 0;
    }
    this.carry += WISPS.rate * s * dt;
    const n = Math.floor(this.carry);
    this.carry -= n;
    return n;
  }
}
