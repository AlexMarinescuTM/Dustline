// Gameplay constants shared by client and server.

// Bots. The lobby holds the chosen number of bots + 1; each human who joins takes a bot's place.
export const BOT_SKILLS = ['easy', 'medium', 'hard'] as const;
export type BotSkill = (typeof BOT_SKILLS)[number];
export const MIN_BOTS = 1;
export const MAX_BOTS = 8;
export const DEFAULT_BOTS = 3;
export const BOT_NAMES = [
  'Pvt. Kowalski',
  'Sgt. Reyes',
  'Cpl. Novak',
  'Lt. Okafor',
  'Pvt. Ivanov',
  'Sgt. Haddad',
  'Cpl. Lindqvist',
  'Pvt. Moreau',
];
export const MAX_PLAYERS = MAX_BOTS + 1;
/** Lobby size when the server runs without bots (BOTS=off). */
export const NO_BOTS_LOBBY = 4;

export function isBotSkill(v: unknown): v is BotSkill {
  return typeof v === 'string' && (BOT_SKILLS as readonly string[]).includes(v);
}

/** A valid list of bot difficulties (MIN_BOTS..MAX_BOTS entries), or null. Used for network input and saved settings. */
export function parseBotList(v: unknown): BotSkill[] | null {
  if (!Array.isArray(v) || v.length < MIN_BOTS || v.length > MAX_BOTS || !v.every(isBotSkill)) return null;
  return [...v];
}

export const TICK_RATE = 30; // server simulation + snapshot rate (Hz)
export const INPUT_RATE = 30; // how often the client sends its position (Hz)

// Player body
export const PLAYER_RADIUS = 0.4;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.62;
export const STEP_HEIGHT = 0.45;

// Movement
export const WALK_SPEED = 5.5;
export const SPRINT_SPEED = 8.5;
export const ADS_SPEED = 3.2;
export const CROUCH_SPEED = 2.6;
export const JUMP_SPEED = 7.2;
export const GRAVITY = 20;

// Hitboxes (relative to feet position)
export const BODY_HALF_WIDTH = 0.36;
export const BODY_HEIGHT = 1.45;
export const HEAD_CENTER_Y = 1.6;
export const HEAD_RADIUS = 0.24;

// Crouching (hold the crouch key). The map has no overhangs, so standing up is never blocked
// and the collision height stays the same; only the eyes and the hitboxes move down.
export const CROUCH_EYE_HEIGHT = 1.12;
export const CROUCH_BODY_HEIGHT = 1.0; // body box: just covered by sandbags (1.0 m)
export const CROUCH_HEAD_CENTER_Y = 1.1;
export const CROUCH_SPREAD = 0.8; // spread multiplier while crouched

export const eyeHeight = (crouching: boolean) => (crouching ? CROUCH_EYE_HEIGHT : EYE_HEIGHT);
/** Where bots aim (and check line of sight to): mid-chest, lower when the target crouches. */
export const chestHeight = (crouching: boolean) => (crouching ? 0.8 : 1.2);

// Leaning (hold Q / E): the body tips sideways from the hips, so the higher a point on the body,
// the further it moves; the eyes move LEAN_OFFSET at a full lean. `lean` runs from -1 (fully
// left) to 1 (fully right). The client, the server's hitboxes, the bots and the drawn soldiers all
// use leanShift, so the head you see leaning out is the head the server hits.
export const LEAN_OFFSET = 0.35; // metres the eyes move sideways at a full lean
export const LEAN_DROP = 0.07; // metres the eyes dip at a full lean, as the body tips over
export const LEAN_ROLL = 0.14; // radians the view tilts at a full lean (about 8 degrees)
export const LEAN_TIME = 0.15; // seconds to lean out (most of the way) or back
export const LEAN_WALL_GAP = 0.22; // the eyes stop this far short of a wall, so a lean can't see through it
const LEAN_PIVOT = 0.9; // the hips, standing; crouching lowers them as far as the eyes
/** Hip height: the pivot the body leans about. */
export const leanPivot = (crouching: boolean) => LEAN_PIVOT - (EYE_HEIGHT - eyeHeight(crouching));
/** How far up from the hips a point `height` above the feet is, as a share of the eyes' height (0 below them). */
function leanReach(height: number, crouching: boolean): number {
  const pivot = leanPivot(crouching);
  return Math.max(0, (height - pivot) / (eyeHeight(crouching) - pivot));
}
/** How far sideways (metres, + is right) a point `height` above the feet moves at `lean`. */
export function leanShift(lean: number, height: number, crouching: boolean): number {
  return lean * LEAN_OFFSET * leanReach(height, crouching);
}
/** How far down (metres) that point dips: the tipping body swings it on an arc. */
export function leanDrop(lean: number, height: number, crouching: boolean): number {
  return lean * lean * LEAN_DROP * leanReach(height, crouching);
}
/** The body's right (x, z) for a view yaw (forward is (-sin yaw, -cos yaw)). */
export const rightOf = (yaw: number): [number, number] => [Math.cos(yaw), -Math.sin(yaw)];

/**
 * Looking up or down, a soldier hinges at the hips by the view's pitch (as far as ±HINGE_MAX), so
 * his chest turns with his gun and its butt stays flat in his shoulder at any aim; his hips go the
 * other way to keep his weight over his feet (HINGE_BACK × the sine of the hinge), dropping a little
 * as his legs then slope to his feet. `bend`: the hinge (rad, negative forward, as the pitch);
 * `back`: how far the hips go back (m, forward when negative); `drop`: how far they go down.
 */
export const HINGE_MAX = 1;
export const HINGE_BACK = 0.3;
export function hingeHips(pitch: number, crouching: boolean) {
  const bend = Math.max(-HINGE_MAX, Math.min(HINGE_MAX, pitch));
  const back = -HINGE_BACK * Math.sin(bend);
  const hip = leanPivot(crouching);
  return { bend, back, drop: hip - Math.sqrt(hip * hip - back * back) };
}
/**
 * How far forward (m, along the view) and down a point `height` above the feet, over the hips,
 * moves with that hinge: the server's head sphere moves so (rayPlayer), as the head you see does
 * (Soldier.ts).
 */
export function hingeShift(pitch: number, height: number, crouching: boolean): [number, number] {
  const { bend, back, drop } = hingeHips(pitch, crouching);
  const r = Math.max(0, height - leanPivot(crouching));
  return [-r * Math.sin(bend) - back, r * (1 - Math.cos(bend)) + drop];
}

// Match rules
export const MAX_HP = 100;
/**
 * Health coming back on its own: once a living player's health is at or under `below`, it climbs by
 * `rate` per second (a whole point at a time) until it reaches `upTo`, even if they are hit again
 * on the way. Above `below`, nothing comes back.
 */
export const HEALTH_REGEN = { below: 30, rate: 5, upTo: 50 } as const;
export const RESPAWN_TIME = 5; // seconds (the body lies there until then)
export const SPAWN_PROTECTION = 1.5; // seconds of invulnerability after spawning
export const KILL_LIMIT = 20; // the default; a Play Offline host can pick MIN_KILL_LIMIT..MAX_KILL_LIMIT
export const MATCH_TIME = 5 * 60; // seconds; the default, a host can pick MIN_MATCH_MINUTES..MAX_MATCH_MINUTES
export const MIN_KILL_LIMIT = 5;
export const MAX_KILL_LIMIT = 100;
export const MIN_MATCH_MINUTES = 1;
export const MAX_MATCH_MINUTES = 30;

/** How a match ends: after `minutes`, or when someone reaches `killLimit` kills. */
export interface MatchRules {
  minutes: number;
  killLimit: number;
}
export const DEFAULT_RULES: Readonly<MatchRules> = { minutes: MATCH_TIME / 60, killLimit: KILL_LIMIT };

/** A whole number in lo..hi, or `fallback` when `v` isn't a number. */
function wholeIn(v: unknown, lo: number, hi: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback;
}

/**
 * Valid match rules from network input or saved settings: each value is rounded and kept within
 * its limits, and a missing or broken one takes its default. Null when `v` isn't an object at all.
 */
export function parseMatchRules(v: unknown): MatchRules | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Partial<Record<keyof MatchRules, unknown>>;
  return {
    minutes: wholeIn(r.minutes, MIN_MATCH_MINUTES, MAX_MATCH_MINUTES, DEFAULT_RULES.minutes),
    killLimit: wholeIn(r.killLimit, MIN_KILL_LIMIT, MAX_KILL_LIMIT, DEFAULT_RULES.killLimit),
  };
}
export const INTERMISSION = 10; // seconds between matches

// Ammunition. How hard a hit shoves a body comes from the round (its caliber), not from the gun
// that fires it. Damage is still set per weapon for now; it is meant to move here later
// (caliber-based damage), so that the bullet, not the gun, decides what a hit does.
export type CaliberId = '7.62x51' | '9x19' | '.338LM' | '12ga';

export interface CaliberStats {
  readonly name: string;
  /**
   * How hard a hit shoves the body, 1 = an intermediate rifle round (5.56 mm, which the rifle fired before): scales the flinch and stagger of a soldier
   * that is hit, the view kick when you are hit, and the push that throws a dead body.
   */
  readonly impact: number;
}

export const CALIBERS: Record<CaliberId, CaliberStats> = {
  '7.62x51': { name: '7.62×51mm NATO', impact: 1.25 }, // a full-power rifle round shoves harder
  '9x19': { name: '9×19mm Parabellum', impact: 0.7 }, // a pistol round hits a little lighter
  '.338LM': { name: '.338 Lapua Magnum', impact: 2 }, // a magnum sniper round: it knocks a body over
  '12ga': { name: '12 gauge 00 buckshot', impact: 1.8 }, // the pellets that strike one body, together: a heavy shove up close
};

/** What wounded someone: a round (its caliber), or a grenade's blast and fragments ('frag'). */
export type HitCause = CaliberId | 'frag';

/** How hard a grenade going off right beside someone shoves them (less with distance: see impactOf). */
const FRAG_IMPACT = 2.8;

/**
 * How hard a hit shoves a body (CaliberStats.impact, 1 = a 5.56 mm round). A blast shoves harder the
 * more damage it did (`damage`), which is the closer it was. 1 for a cause this build doesn't know,
 * as a message from an older or newer server may carry.
 */
export function impactOf(cause: HitCause, damage = 0): number {
  if (cause === 'frag') return FRAG_IMPACT * Math.min(1, Math.max(0.25, damage / GRENADE.maxDamage));
  return Object.hasOwn(CALIBERS, cause) ? CALIBERS[cause].impact : 1;
}

// Weapons. Every player carries a primary (their loadout's: the battle rifle, the MP5, the shotgun
// or the sniper rifle) and the pistol. Medium and Hard bots draw the pistol when the primary runs dry in a fight
// (server/bot.ts, manageWeapons), and Hard bots carry the sniper rifle; Easy bots only use the rifle.
export type WeaponId = 'rifle' | 'pistol' | 'sniper' | 'mp5' | 'shotgun';
/** The weapons a loadout can take as its primary (the pistol is always carried as well). */
export type PrimaryId = 'rifle' | 'sniper' | 'mp5' | 'shotgun';
export const PRIMARIES: readonly PrimaryId[] = ['rifle', 'mp5', 'shotgun', 'sniper'];
export const DEFAULT_PRIMARY: PrimaryId = 'rifle';
/** True only for a weapon a loadout can take as its primary. */
export const isPrimaryId = (v: unknown): v is PrimaryId => v === 'rifle' || v === 'sniper' || v === 'mp5' || v === 'shotgun';

export interface WeaponStats {
  readonly name: string;
  readonly caliber: CaliberId; // the round it fires
  readonly auto: boolean; // true: keeps firing while the trigger is held
  readonly damage: number; // a shotgun's: each pellet's (see pellets)
  readonly headshotMultiplier: number;
  readonly fireInterval: number; // seconds between shots
  readonly magSize: number;
  /** Spare rounds you spawn with, and the most you can carry: a kill's spare magazine never takes you past it. */
  readonly reserveAmmo: number;
  /** Tactical reload (rounds left): the round in the chamber stays, so the gun ends up with magSize + 1. */
  readonly reloadTime: number;
  /** Reload from empty: slower, because the bolt or slide has to be racked. */
  readonly emptyReloadTime: number;
  readonly range: number;
  readonly hipSpread: number; // radians
  readonly adsSpread: number;
  readonly moveSpread: number;
  readonly airSpread: number;
  readonly recoil: number; // camera kick upwards per shot (radians)...
  readonly recoilRandom: number; // ...plus a random extra of up to this much
  readonly bloom: number; // extra spread per shot (radians), fades when you stop firing
  /**
   * Damage falls off with distance (a pistol round slows fast): full out to `from` metres, then down
   * in a straight line to `least` × damage at `to` and beyond. Without it, full damage to `range`.
   */
  readonly falloff?: { readonly from: number; readonly to: number; readonly least: number };
  /** How quickly the gun comes up to the eye (the aim's rate, 1/s; 14 if not given). */
  readonly adsRate?: number;
  /**
   * A shotgun: each shot is `count` pellets, spread round where it is aimed in a pattern at most
   * `spread` radians out (pelletDirs). Each pellet does `damage` (with the falloff and the headshot
   * multiplier); the spread above (hipSpread...) moves the whole pattern.
   */
  readonly pellets?: { readonly count: number; readonly spread: number };
  /**
   * Loaded a shell at a time into a tube magazine, instead of a magazine change (seconds): bringing
   * the gun up to load (`enter`), each shell (`each`), and lowering it again (`exit`); from empty,
   * the first shell is chambered with the action (`rack`) before the rest go in (shellStages).
   * Firing stops it after the shell in hand. Such a gun always holds magSize + 1 when full (the
   * tube and the chamber), and starts full. Then reloadTime is one shell's and emptyReloadTime the
   * rack's (see reloadPlan).
   */
  readonly shells?: { readonly enter: number; readonly each: number; readonly exit: number; readonly rack: number };
  /**
   * Worked by hand between shots (a pump or a bolt): `delay` after the shot, the action is worked
   * over `time` seconds; the spent case comes out at `eject` of the way through.
   */
  readonly action?: { readonly delay: number; readonly time: number; readonly eject: number };
}

export const RIFLE = {
  name: 'BR-7 Battle Rifle',
  caliber: '7.62x51',
  auto: true,
  damage: 40, // 3 body hits or 2 headshots kill (100 HP)
  headshotMultiplier: 2,
  fireInterval: 0.09, // about 670 rpm
  magSize: 20,
  reserveAmmo: 80,
  reloadTime: 2.1, // a longer, heavier magazine, rocked in
  emptyReloadTime: 2.8,
  range: 250,
  hipSpread: 0.016,
  adsSpread: 0.003,
  moveSpread: 0.025,
  airSpread: 0.055,
  recoil: 0.017, // a full-power round: it kicks about half as hard again
  recoilRandom: 0.009,
  bloom: 0.006,
} as const satisfies WeaponStats;

// Sidearm: semi-automatic, one shot per click. Kills in 4 body shots (or 2 headshots).
// Placeholder numbers, to be tuned in the gunplay update.
export const PISTOL = {
  name: 'M9 Pistol',
  caliber: '9x19',
  auto: false,
  damage: 25,
  headshotMultiplier: 2,
  fireInterval: 0.2, // fastest possible clicking: 300 rpm
  magSize: 12,
  reserveAmmo: 48,
  reloadTime: 1.3,
  emptyReloadTime: 1.8,
  range: 100,
  hipSpread: 0.012,
  adsSpread: 0.004,
  moveSpread: 0.018,
  airSpread: 0.045,
  recoil: 0.02,
  recoilRandom: 0.01,
  bloom: 0.006,
} as const satisfies WeaponStats;

/**
 * The sniper rifle, after the Accuracy International AWM in .338 Lapua Magnum: bolt action, a
 * 5-round magazine and a 4×/8× scope. A headshot kills outright (100) and a body shot nearly does
 * (75). Fired from the hip it is wild; scoped and standing still, it goes where the reticle is.
 * Working the bolt between shots (fireInterval) takes the eye off the scope.
 */
export const SNIPER = {
  name: 'AWM Sniper Rifle',
  caliber: '.338LM',
  auto: false,
  damage: 75,
  headshotMultiplier: 4 / 3, // 100: a headshot kills from full health
  fireInterval: 1.35, // the bolt worked between shots
  magSize: 5,
  reserveAmmo: 20,
  reloadTime: 2.7,
  emptyReloadTime: 3.6, // and the bolt worked to chamber a round
  range: 300,
  hipSpread: 0.09, // about 5°: from the hip it might hit anything
  adsSpread: 0.0003,
  moveSpread: 0.07, // still a quarter of this scoped (moving spoils the shot)
  airSpread: 0.12,
  recoil: 0.06,
  recoilRandom: 0.015,
  bloom: 0,
} as const satisfies WeaponStats;
/**
 * The submachine gun, after the Heckler & Koch MP5A3 in 9×19 mm: roller-delayed blowback from a
 * closed bolt, 800 rounds a minute, a 30-round magazine, iron sights (a rotary drum and a hooded
 * post). Light and short: the best from the hip and on the move, quick to the eye and to reload,
 * with little kick; its pistol rounds lose their punch past 25 m (falloff).
 */
export const MP5 = {
  name: 'MP5A3 Submachine Gun',
  caliber: '9x19',
  auto: true,
  damage: 22, // 5 body hits kill up close (4 with a headshot among them)
  headshotMultiplier: 2,
  fireInterval: 0.075, // 800 rpm
  magSize: 30,
  reserveAmmo: 120,
  reloadTime: 1.8, // a light magazine, pushed straight in
  emptyReloadTime: 2.4, // and the cocking handle pulled and slapped down
  range: 150,
  hipSpread: 0.011, // the best from the hip
  adsSpread: 0.004,
  moveSpread: 0.012,
  airSpread: 0.04,
  recoil: 0.008, // a 9 mm round in a 2.5 kg gun: it barely moves
  recoilRandom: 0.006,
  bloom: 0.0035,
  falloff: { from: 25, to: 50, least: 0.68 }, // 15 at 50 m and beyond: 7 body hits
  adsRate: 20,
} as const satisfies WeaponStats;

/**
 * The shotgun, after the Remington 870 Wingmaster in 12 gauge: pump action, a 4-shell tube
 * magazine (and one in the chamber), a 26 in vent-rib barrel with a bead sight, 00 buckshot. Each
 * shell throws 8 pellets in a pattern (pelletDirs): up close three pellets kill and one shell always
 * does, but the pattern opens with distance and the pellets slow, so past about 22 m it takes two or more.
 * The pump is worked after every shot (action); it is reloaded a shell at a time (shells): from
 * empty the first shell is chambered with the pump, so it can fire again before the tube is full,
 * and firing stops the reload after the shell in hand.
 */
export const SHOTGUN = {
  name: '870 Wingmaster Shotgun',
  caliber: '12ga',
  auto: false,
  damage: 38, // each of 8 pellets: 304 when all strike (a shell to the chest kills out to 20 m, 4 times in 5 at 22 m)
  headshotMultiplier: 1.5,
  fireInterval: 0.8, // a shot, the pump worked, and back on target
  magSize: 4, // the tube; one more rides in the chamber
  reserveAmmo: 24,
  reloadTime: 0.5, // a shell into the tube (see shells)
  emptyReloadTime: 0.65, // the pump worked to chamber one
  range: 80,
  hipSpread: 0.02, // the pattern's middle: a shotgun is pointed from the hip
  adsSpread: 0.004,
  moveSpread: 0.015,
  airSpread: 0.04,
  recoil: 0.055, // a 12 gauge load into the shoulder
  recoilRandom: 0.015,
  bloom: 0,
  falloff: { from: 6, to: 30, least: 0.25 }, // each pellet 9.5 past 30 m
  adsRate: 13,
  pellets: { count: 8, spread: 0.03 }, // an open (improved cylinder) pattern: about 60 cm across at 10 m
  shells: { enter: 0.3, each: 0.5, exit: 0.3, rack: 0.65 },
  action: { delay: 0.12, time: 0.5, eject: 0.45 },
} as const satisfies WeaponStats;

/** A hit's damage from `w` at `distance` (m), before the headshot multiplier: see WeaponStats.falloff. */
export function damageAt(w: WeaponStats, distance: number): number {
  const f = w.falloff;
  if (!f || distance <= f.from) return w.damage;
  const k = Math.min(1, (distance - f.from) / (f.to - f.from));
  return w.damage * (1 - k * (1 - f.least));
}

/** The sniper rifle's scope: what each press of the aim button steps through (×, from the hip view). */
export const SCOPE_ZOOMS = [4, 8] as const;

export const WEAPONS: Record<WeaponId, WeaponStats> = { rifle: RIFLE, pistol: PISTOL, sniper: SNIPER, mp5: MP5, shotgun: SHOTGUN };
/** The weapons a player with `primary` carries: that primary and the pistol. */
export const carried = (primary: PrimaryId): readonly WeaponId[] => [primary, 'pistol'];
export const WEAPON_SWITCH_TIME = 0.35; // seconds to raise the other weapon (no firing meanwhile)

/**
 * A reload started with `ammo` rounds in the gun. With rounds left it is a tactical reload: faster,
 * and the chambered round stays, so the gun holds magSize + 1. From empty it is slower (rack the bolt).
 * A gun loaded a shell at a time (WeaponStats.shells) always fills to magSize + 1 (from empty the
 * first shell is chambered): it takes as many shells as it has room for and `reserve` allows
 * (`shells`), and its time is theirs (shellReloadTime); others' `shells` is 0.
 */
export function reloadPlan(w: WeaponStats, ammo: number, reserve = Infinity) {
  const tactical = ammo > 0;
  const capacity = w.magSize + (tactical || w.shells ? 1 : 0);
  if (!w.shells) return { tactical, time: tactical ? w.reloadTime : w.emptyReloadTime, capacity, shells: 0 };
  const shells = Math.max(0, Math.min(capacity - ammo, reserve));
  return { tactical, time: shellReloadTime(w.shells, shells, tactical), capacity, shells };
}

/** The rounds a gun holds full, as it spawns: the magazine, and a shell gun's chambered shell as well. */
export const fullLoad = (w: WeaponStats) => w.magSize + (w.shells ? 1 : 0);

export type ShellStage = 'enter' | 'shell' | 'exit' | 'rack';
/** One part of a shell-at-a-time reload: what the hands do, from `start` for `time` seconds (`shell`: which shell, from 0). */
export interface ShellStep {
  stage: ShellStage;
  start: number;
  time: number;
  shell?: number;
}
/**
 * A shell-at-a-time reload of `shells` shells, step by step. With rounds left: up, each shell into
 * the tube, and down. From empty, as with a real pump gun: up, the first shell into the tube, the
 * pump worked to chamber it (the gun can fire from then on), then, if there are more, up again and
 * the rest into the tube, and down.
 */
export function shellStages(s: NonNullable<WeaponStats['shells']>, shells: number, tactical: boolean): ShellStep[] {
  const out: ShellStep[] = [];
  let t = 0;
  const add = (stage: ShellStage, time: number, shell?: number) => {
    out.push({ stage, start: t, time, ...(shell === undefined ? {} : { shell }) });
    t += time;
  };
  add('enter', s.enter);
  let i = 0;
  if (!tactical && shells > 0) {
    add('shell', s.each, i++);
    add('rack', s.rack);
    if (shells === 1) return out;
    add('enter', s.enter);
  }
  for (; i < shells; i++) add('shell', s.each, i);
  add('exit', s.exit);
  return out;
}
/** How long a shell-at-a-time reload of `shells` shells takes (shellStages). */
export function shellReloadTime(s: NonNullable<WeaponStats['shells']>, shells: number, tactical: boolean) {
  const steps = shellStages(s, shells, tactical);
  const last = steps[steps.length - 1];
  return last.start + last.time;
}
/**
 * How many shells a shell-at-a-time reload of `steps` has loaded `t` seconds in. Each counts once
 * it clicks into the tube, `seated` of the way through its step; but from empty the first counts
 * only once the pump has chambered it (the end of the rack): until then the gun has nothing to
 * fire, so a reload cut short before the pump (a weapon switch) leaves it empty.
 */
export function shellsLoaded(steps: readonly ShellStep[], t: number, seated: number): number {
  const rack = steps.find((s) => s.stage === 'rack');
  if (rack && t < rack.start + rack.time) return 0;
  return steps.filter((s) => s.stage === 'shell' && t >= s.start + seated * s.time).length;
}
/** Where a shell-at-a-time reload is `t` seconds in: its step, and how far through it (0..1). */
export function shellStepAt(steps: readonly ShellStep[], t: number): { step: ShellStep; u: number } {
  let step = steps[0];
  for (const s of steps) if (t >= s.start) step = s;
  return { step, u: Math.min(1, Math.max(0, (t - step.start) / step.time)) };
}

/**
 * The pellets of one shotgun shot (WeaponStats.pellets): `count` directions round `dir` (a unit
 * vector), the first near its middle and the rest in a ring out to `spread` radians, every other
 * one nearer the middle, the ring turned and each pellet nudged by `seed`. The shooter's client
 * and the server both work them out from the same seed, so they agree on where every pellet went.
 */
export function pelletDirs(dir: readonly [number, number, number], seed: number, count: number, spread: number): [number, number, number][] {
  let a = seed >>> 0;
  const rnd = () => {
    // mulberry32
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const [dx, dy, dz] = dir;
  // two directions square to `dir` and to each other
  const ax = Math.abs(dy) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = ax[1] * dz - ax[2] * dy, uy = ax[2] * dx - ax[0] * dz, uz = ax[0] * dy - ax[1] * dx;
  const ul = Math.hypot(ux, uy, uz);
  ux /= ul; uy /= ul; uz /= ul;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  const turn = rnd() * Math.PI * 2;
  const out: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const ring = i === 0 ? 0.12 : i % 2 === 1 ? 0.55 : 1;
    const r = spread * Math.min(1, ring * (0.85 + 0.3 * rnd()));
    const ang = i === 0 ? rnd() * Math.PI * 2 : turn + ((i - 1) / Math.max(1, count - 1)) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
    const x = Math.cos(ang) * Math.tan(r), y = Math.sin(ang) * Math.tan(r);
    const px = dx + ux * x + vx * y, py = dy + uy * x + vy * y, pz = dz + uz * x + vz * y;
    const l = Math.hypot(px, py, pz);
    out.push([px / l, py / l, pz / l]);
  }
  return out;
}

/** True only for a real weapon id (not an inherited name such as "constructor"). */
export const isWeaponId = (v: unknown): v is WeaponId => typeof v === 'string' && Object.hasOwn(WEAPONS, v);

// Fragmentation grenade (M67). Every player spawns with GRENADE.count. Held like a weapon (its own
// key) or thrown straight from a gun (quick throw); the fire button throws it far (overhand), the
// aim button lobs it close (underhand). The pin comes out when the button is pressed; the fuse
// starts when the grenade leaves the hand and the lever flies off, as on the real thing.
export type ThrowStyle = 'far' | 'near';
export const isThrowStyle = (v: unknown): v is ThrowStyle => v === 'far' || v === 'near';

export const GRENADE = {
  name: 'M67 Frag',
  count: 2, // per life
  fuse: 3, // seconds from the throw to the blast
  radius: 0.032, // the body is 64 mm across
  /** How fast it leaves the hand (m/s) and how far above the aim it goes (radians). */
  throws: {
    far: { speed: 19, lift: 0.14 }, // overhand: about 17 m aiming level, 38 m aiming 30° up
    near: { speed: 7, lift: 0.42 }, // underhand lob: about 6 m aiming level, 3.5 m aiming 30° down
  } as Record<ThrowStyle, { speed: number; lift: number }>,
  maxDamage: 180, // right beside it
  /** No damage beyond this far (m). It kills out to about 3 m and wounds out to 8. */
  damageRadius: 9,
  falloff: 1.4, // damage = maxDamage × (1 − distance / damageRadius) ^ falloff
  pinTime: 0.5, // seconds to pull the pin
  throwTime: 0.45, // the throwing motion
  releaseAt: 0.42, // ... of which the grenade leaves the hand at this share
} as const;

/**
 * Blast damage at `distance` (m) from a grenade, with `exposure` (0-1) of the body in the open
 * from it (parts behind cover take none).
 */
export function blastDamage(distance: number, exposure: number): number {
  const k = 1 - distance / GRENADE.damageRadius;
  if (k <= 0 || exposure <= 0) return 0;
  return Math.round(GRENADE.maxDamage * Math.pow(k, GRENADE.falloff) * exposure);
}

// One per player slot (MAX_PLAYERS)
export const PLAYER_COLORS = [
  0xd64545, 0x3f7fd6, 0x45b862, 0xe0b030, 0xe07a30, 0x9a5ad6, 0x38c0c8, 0xe060a8, 0xd8d8d8,
];
export const PLAYER_COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Orange', 'Purple', 'Cyan', 'Pink', 'White'];
