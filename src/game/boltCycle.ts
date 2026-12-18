// The sniper rifle's bolt cycle: the right hand leaves the grip, lifts the bolt handle, draws the
// bolt back (the spent case flies out), pushes it home, turns it down and goes back to the grip.
// One timing for the hands (Weapon.ts), the sounds (Audio.ts) and the casing (Engine.ts). Each
// phase is a share of the cycle (0..1).

/** After the shot, the gun settles from its kick this long (s) before the hand leaves the grip. */
export const BOLT_DELAY = 0.12;
/** The cycle itself (s): with BOLT_DELAY, a little under the gun's fireInterval (SNIPER, constants.ts). */
export const BOLT_TIME = 1.1;

export const BOLT_PHASES = {
  reach: [0, 0.2], // the hand leaves the grip for the bolt knob
  lift: [0.2, 0.32], // the handle turned up
  back: [0.32, 0.48], // the bolt drawn back
  forward: [0.52, 0.66], // pushed home
  down: [0.66, 0.75], // the handle turned down, locked
  home: [0.75, 1], // the hand back on the grip
} as const satisfies Record<string, readonly [number, number]>;

/** The spent case leaves the ejection port as the bolt comes most of the way back. */
export const BOLT_EJECT = 0.42;

/** The reload from empty ends with the bolt worked to chamber a round, over this share of the reload. */
export const RELOAD_BOLT: readonly [number, number] = [0.6, 0.97];

/** Smoothstep of `x` between `a` and `b` (0 before, 1 after). */
const ease = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Where the bolt is at cycle progress `u`: `lift` 0..1 (the handle turned up) and `back` 0..1 (drawn
 * fully back). Outside the cycle it is closed.
 */
export function boltAt(u: number): { lift: number; back: number } {
  const { lift, back, forward, down } = BOLT_PHASES;
  const up = ease(u, lift[0], lift[1]) * (1 - ease(u, down[0], down[1]));
  const out = ease(u, back[0], back[1]) * (1 - ease(u, forward[0], forward[1]));
  return { lift: up, back: out };
}

/**
 * How far the right hand is along its way between the grip (0) and the bolt knob (1) at cycle
 * progress `u`: it reaches over, stays on the knob through the bolt's travel, and goes back.
 */
export function handOnBolt(u: number): number {
  const { reach, home } = BOLT_PHASES;
  return ease(u, reach[0], reach[1]) * (1 - ease(u, home[0], home[1]));
}
