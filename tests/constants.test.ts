import { describe, expect, it } from 'vitest';
import {
  CALIBERS,
  DEFAULT_RULES,
  EYE_HEIGHT,
  GRENADE,
  LEAN_DROP,
  LEAN_OFFSET,
  MAX_BOTS,
  MAX_HP,
  MAX_KILL_LIMIT,
  MAX_MATCH_MINUTES,
  MIN_KILL_LIMIT,
  MIN_MATCH_MINUTES,
  PISTOL,
  PLAYER_COLORS,
  PLAYER_COLOR_NAMES,
  MAX_PLAYERS,
  BOT_NAMES,
  MP5,
  RIFLE,
  SCOPE_ZOOMS,
  SNIPER,
  WEAPONS,
  blastDamage,
  carried,
  damageAt,
  isPrimaryId,
  impactOf,
  isThrowStyle,
  isWeaponId,
  leanDrop,
  leanPivot,
  leanShift,
  parseBotList,
  parseMatchRules,
  reloadPlan,
  type HitCause,
  SHOTGUN,
  pelletDirs,
  shellReloadTime,
  shellStages,
  shellsLoaded,
  fullLoad,
} from '../shared/constants';

describe('blastDamage', () => {
  it('does full damage right beside the grenade', () => {
    expect(blastDamage(0, 1)).toBe(GRENADE.maxDamage);
  });
  it('does none at or beyond the damage radius', () => {
    expect(blastDamage(GRENADE.damageRadius, 1)).toBe(0);
    expect(blastDamage(GRENADE.damageRadius + 5, 1)).toBe(0);
  });
  it('does none to a soldier fully behind cover', () => {
    expect(blastDamage(1, 0)).toBe(0);
  });
  it('falls off with distance', () => {
    let last = Infinity;
    for (let d = 0; d < GRENADE.damageRadius; d += 0.25) {
      const dmg = blastDamage(d, 1);
      expect(dmg).toBeLessThanOrEqual(last);
      last = dmg;
    }
  });
  it('scales with how much of the body is in the open', () => {
    expect(blastDamage(4, 1 / 3)).toBeLessThan(blastDamage(4, 2 / 3));
    expect(blastDamage(4, 2 / 3)).toBeLessThan(blastDamage(4, 1));
  });
  it('kills out to about 3 m and wounds out to 8 m, as documented', () => {
    expect(blastDamage(3, 1)).toBeGreaterThanOrEqual(MAX_HP);
    expect(blastDamage(3.5, 1)).toBeLessThan(MAX_HP);
    expect(blastDamage(8, 1)).toBeGreaterThan(0);
  });
});

describe('impactOf', () => {
  it('uses the caliber for a bullet', () => {
    expect(impactOf('7.62x51')).toBe(CALIBERS['7.62x51'].impact);
    expect(impactOf('9x19')).toBe(CALIBERS['9x19'].impact);
  });
  it('gives 1 for a cause this build does not know (an older or newer server)', () => {
    expect(impactOf('7.62x39' as HitCause)).toBe(1);
    expect(impactOf('constructor' as HitCause)).toBe(1);
  });
  it('shoves harder the more damage a blast did, within limits', () => {
    const weak = impactOf('frag', 0);
    const mid = impactOf('frag', GRENADE.maxDamage / 2);
    const full = impactOf('frag', GRENADE.maxDamage);
    expect(weak).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(weak);
    expect(full).toBeGreaterThan(mid);
    expect(impactOf('frag', GRENADE.maxDamage * 10)).toBe(full);
  });
});

describe('reloadPlan', () => {
  it.each([['rifle', RIFLE], ['pistol', PISTOL]] as const)('%s: a tactical reload keeps the chambered round', (_, w) => {
    expect(reloadPlan(w, 5)).toEqual({ tactical: true, time: w.reloadTime, capacity: w.magSize + 1, shells: 0 });
  });
  it.each([['rifle', RIFLE], ['pistol', PISTOL]] as const)('%s: a reload from empty is slower and holds a magazine', (_, w) => {
    expect(reloadPlan(w, 0)).toEqual({ tactical: false, time: w.emptyReloadTime, capacity: w.magSize, shells: 0 });
    expect(w.emptyReloadTime).toBeGreaterThan(w.reloadTime);
  });
  it('the shotgun loads a shell at a time: as many as fit (4 + 1), and no more than the reserve', () => {
    const s = SHOTGUN.shells!;
    expect(fullLoad(SHOTGUN)).toBe(SHOTGUN.magSize + 1); // it spawns full: the tube and the chamber
    expect(fullLoad(RIFLE)).toBe(RIFLE.magSize); // a magazine gun spawns with its magazine only
    // two left in it (one chambered): the tube takes three more, and the chamber stays loaded
    expect(reloadPlan(SHOTGUN, 2)).toEqual({ tactical: true, time: s.enter + 3 * s.each + s.exit, capacity: SHOTGUN.magSize + 1, shells: 3 });
    // from empty: one shell, the pump to chamber it, then the tube's four
    expect(reloadPlan(SHOTGUN, 0)).toEqual({ tactical: false, time: s.enter + s.each + s.rack + s.enter + 4 * s.each + s.exit, capacity: SHOTGUN.magSize + 1, shells: 5 });
    // only two shells left to carry in
    expect(reloadPlan(SHOTGUN, 0, 2).shells).toBe(2);
    expect(reloadPlan(SHOTGUN, 0, 2).time).toBeCloseTo(shellReloadTime(s, 2, false));
    // a full gun loads nothing
    expect(reloadPlan(SHOTGUN, SHOTGUN.magSize + 1).shells).toBe(0);
  });
  it('from empty, chambers the first shell with the pump before loading the rest', () => {
    const s = SHOTGUN.shells!;
    const steps = (n: number, tactical: boolean) => shellStages(s, n, tactical).map((x) => x.stage + (x.shell ?? ''));
    expect(steps(5, false)).toEqual(['enter', 'shell0', 'rack', 'enter', 'shell1', 'shell2', 'shell3', 'shell4', 'exit']);
    expect(steps(1, false)).toEqual(['enter', 'shell0', 'rack']); // one shell: chambered, and the hand stays on the fore-end
    expect(steps(3, true)).toEqual(['enter', 'shell0', 'shell1', 'shell2', 'exit']); // with rounds left, no pump
    // each step starts where the last ends
    const all = shellStages(s, 5, false);
    for (let i = 1; i < all.length; i++) expect(all[i].start).toBeCloseTo(all[i - 1].start + all[i - 1].time, 9);
    // the gun can fire again after enter, a shell and the rack: 1.45 s into a reload from empty
    expect(all[2].start + all[2].time).toBeCloseTo(s.enter + s.each + s.rack, 9);
  });
  it('counts the first shell from empty only once the pump has chambered it', () => {
    // (a weapon switch cuts a reload short: before the pump the gun has nothing to fire)
    const s = SHOTGUN.shells!;
    const seated = 0.74;
    const empty = shellStages(s, 5, false);
    const rackEnd = s.enter + s.each + s.rack;
    expect(shellsLoaded(empty, s.enter + s.each, seated)).toBe(0); // in the tube, not chambered
    expect(shellsLoaded(empty, rackEnd - 0.01, seated)).toBe(0); // the pump still being worked
    expect(shellsLoaded(empty, rackEnd, seated)).toBe(1);
    expect(shellsLoaded(empty, rackEnd + s.enter + seated * s.each, seated)).toBe(2); // the next into the tube
    expect(shellsLoaded(empty, shellReloadTime(s, 5, false), seated)).toBe(5);
    // one shell from empty: it counts as the pump closes, as the reload ends
    expect(shellsLoaded(shellStages(s, 1, false), rackEnd - 0.01, seated)).toBe(0);
    expect(shellsLoaded(shellStages(s, 1, false), rackEnd, seated)).toBe(1);
    // with rounds left there is no pump: each counts as it clicks into the tube
    const topUp = shellStages(s, 3, true);
    expect(shellsLoaded(topUp, s.enter + seated * s.each - 0.01, seated)).toBe(0);
    expect(shellsLoaded(topUp, s.enter + seated * s.each, seated)).toBe(1);
    expect(shellsLoaded(topUp, s.enter + s.each + seated * s.each, seated)).toBe(2);
  });
});

describe('pelletDirs (the shotgun pattern both client and server work out)', () => {
  const dir = [0, 0, -1] as const;
  it('gives the same pattern for the same seed, and another for another', () => {
    expect(pelletDirs(dir, 1234, 8, 0.03)).toEqual(pelletDirs(dir, 1234, 8, 0.03));
    expect(pelletDirs(dir, 1234, 8, 0.03)).not.toEqual(pelletDirs(dir, 99, 8, 0.03));
  });
  it('keeps every pellet a unit vector inside the spread, one near the middle', () => {
    const p = pelletDirs([0.6, 0, -0.8], 7, 8, 0.03);
    expect(p).toHaveLength(8);
    const off = p.map((d) => {
      expect(Math.hypot(...d)).toBeCloseTo(1, 9);
      return Math.acos(Math.min(1, d[0] * 0.6 + d[2] * -0.8));
    });
    for (const a of off) expect(a).toBeLessThanOrEqual(0.03 * 1.15);
    expect(Math.min(...off)).toBeLessThan(0.03 * 0.25);
    expect(Math.max(...off)).toBeGreaterThan(0.03 * 0.8);
  });
});

describe('isWeaponId and isThrowStyle (network input checks)', () => {
  it('accept the real ids', () => {
    expect(isWeaponId('rifle')).toBe(true);
    expect(isWeaponId('pistol')).toBe(true);
    expect(isThrowStyle('far')).toBe(true);
    expect(isThrowStyle('near')).toBe(true);
  });
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', '', 'Rifle', 1, null, undefined, {}])(
    'reject %j',
    (v) => {
      expect(isWeaponId(v)).toBe(false);
      expect(isThrowStyle(v)).toBe(false);
    },
  );
});

describe('parseMatchRules', () => {
  it('is null for anything but an object', () => {
    expect(parseMatchRules(null)).toBeNull();
    expect(parseMatchRules('5')).toBeNull();
    expect(parseMatchRules(5)).toBeNull();
    expect(parseMatchRules(undefined)).toBeNull();
  });
  it('keeps valid rules', () => {
    expect(parseMatchRules({ minutes: 10, killLimit: 30 })).toEqual({ minutes: 10, killLimit: 30 });
  });
  it('rounds to whole numbers and keeps them within their limits', () => {
    expect(parseMatchRules({ minutes: 7.6, killLimit: 12.2 })).toEqual({ minutes: 8, killLimit: 12 });
    expect(parseMatchRules({ minutes: 0, killLimit: 1 })).toEqual({ minutes: MIN_MATCH_MINUTES, killLimit: MIN_KILL_LIMIT });
    expect(parseMatchRules({ minutes: 1e6, killLimit: 1e6 })).toEqual({ minutes: MAX_MATCH_MINUTES, killLimit: MAX_KILL_LIMIT });
  });
  it('gives a missing or broken value its default', () => {
    expect(parseMatchRules({})).toEqual(DEFAULT_RULES);
    expect(parseMatchRules({ minutes: NaN, killLimit: '20' })).toEqual(DEFAULT_RULES);
    expect(parseMatchRules({ minutes: Infinity, killLimit: null })).toEqual(DEFAULT_RULES);
  });
});

describe('parseBotList', () => {
  it('keeps a valid list, as a copy', () => {
    const list = ['easy', 'hard', 'medium'];
    const out = parseBotList(list);
    expect(out).toEqual(list);
    expect(out).not.toBe(list);
  });
  it('rejects an empty list and one with too many bots', () => {
    expect(parseBotList([])).toBeNull();
    expect(parseBotList(Array(MAX_BOTS + 1).fill('easy'))).toBeNull();
    expect(parseBotList(Array(MAX_BOTS).fill('easy'))).toHaveLength(MAX_BOTS);
  });
  it('rejects unknown difficulties and anything not a list', () => {
    expect(parseBotList(['easy', 'nightmare'])).toBeNull();
    expect(parseBotList(['easy', 1])).toBeNull();
    expect(parseBotList('easy')).toBeNull();
    expect(parseBotList({ 0: 'easy', length: 1 })).toBeNull();
  });
});

describe('leaning', () => {
  it('moves the eyes LEAN_OFFSET sideways and LEAN_DROP down at a full lean', () => {
    expect(leanShift(1, EYE_HEIGHT, false)).toBeCloseTo(LEAN_OFFSET, 12);
    expect(leanShift(-1, EYE_HEIGHT, false)).toBeCloseTo(-LEAN_OFFSET, 12);
    expect(leanDrop(1, EYE_HEIGHT, false)).toBeCloseTo(LEAN_DROP, 12);
    expect(leanDrop(-1, EYE_HEIGHT, false)).toBeCloseTo(LEAN_DROP, 12);
  });
  it('keeps everything below the hips where it is', () => {
    for (const crouching of [false, true]) {
      expect(leanShift(1, leanPivot(crouching), crouching)).toBe(0);
      expect(leanShift(1, 0.3, crouching)).toBe(0);
      expect(leanDrop(1, 0.3, crouching)).toBe(0);
    }
  });
  it('moves a higher point further', () => {
    expect(leanShift(1, 1.4, false)).toBeLessThan(leanShift(1, 1.6, false));
  });
});

describe('the sniper rifle and the loadout', () => {
  it('a body shot does 75, a headshot 100: it kills outright from full health', () => {
    expect(SNIPER.damage).toBe(75);
    expect(SNIPER.damage * SNIPER.headshotMultiplier).toBe(MAX_HP);
    expect(SNIPER.caliber).toBe('.338LM');
    expect(SNIPER.magSize).toBe(5);
    expect(SNIPER.auto).toBe(false);
  });
  it('is wild from the hip and pin-point through the scope, which steps 4× then 8×', () => {
    expect(SNIPER.hipSpread).toBeGreaterThan(RIFLE.hipSpread * 4);
    expect(SNIPER.adsSpread).toBeLessThan(RIFLE.adsSpread / 5);
    expect([...SCOPE_ZOOMS]).toEqual([4, 8]);
  });
  it('a loadout carries its primary and the pistol', () => {
    expect(carried('rifle')).toEqual(['rifle', 'pistol']);
    expect(carried('sniper')).toEqual(['sniper', 'pistol']);
  });
  it.each([['rifle', true], ['sniper', true], ['mp5', true], ['shotgun', true], ['pistol', false], ['constructor', false], ['', false], [null, false], [1, false]])(
    'isPrimaryId(%j) is %s',
    (v, ok) => expect(isPrimaryId(v)).toBe(ok),
  );
  it('isWeaponId accepts the sniper rifle', () => expect(isWeaponId('sniper')).toBe(true));
});

describe('the MP5', () => {
  it('is a 9 mm automatic: 30 rounds at 800 rounds a minute, 22 a hit', () => {
    expect(MP5.caliber).toBe('9x19');
    expect(MP5.auto).toBe(true);
    expect(MP5.magSize).toBe(30);
    expect(60 / MP5.fireInterval).toBeCloseTo(800, 0);
    expect(MP5.damage).toBe(22);
    expect(carried('mp5')).toEqual(['mp5', 'pistol']);
    expect(isWeaponId('mp5')).toBe(true);
  });
  it('is the steadiest from the hip, the quickest to aim and the quickest to reload', () => {
    for (const w of [RIFLE, PISTOL, SNIPER]) expect(MP5.hipSpread).toBeLessThan(w.hipSpread);
    expect(MP5.adsRate).toBeGreaterThan(14); // the others' default
    expect(MP5.reloadTime).toBeLessThan(RIFLE.reloadTime);
    expect(MP5.emptyReloadTime).toBeLessThan(RIFLE.emptyReloadTime);
  });
  it('falls off past 25 m, to 68% from 50 m on; the other guns do not', () => {
    expect(damageAt(MP5, 10)).toBe(22);
    expect(damageAt(MP5, 25)).toBe(22);
    expect(damageAt(MP5, 37.5)).toBeCloseTo(22 * 0.84, 6);
    expect(damageAt(MP5, 50)).toBeCloseTo(22 * 0.68, 6);
    expect(damageAt(MP5, 120)).toBeCloseTo(22 * 0.68, 6);
    for (const w of [RIFLE, PISTOL, SNIPER]) expect(damageAt(w, 120)).toBe(w.damage);
  });
});

describe('tables stay consistent', () => {
  it('has a color and a name for every player slot', () => {
    expect(PLAYER_COLORS).toHaveLength(MAX_PLAYERS);
    expect(PLAYER_COLOR_NAMES).toHaveLength(MAX_PLAYERS);
    expect(new Set(PLAYER_COLORS).size).toBe(MAX_PLAYERS);
    expect(BOT_NAMES.length).toBeGreaterThanOrEqual(MAX_BOTS);
  });
  it('every weapon fires a known caliber', () => {
    for (const w of Object.values(WEAPONS)) expect(Object.hasOwn(CALIBERS, w.caliber)).toBe(true);
  });
  it('a grenade leaves the hand before the throwing motion ends', () => {
    expect(GRENADE.releaseAt).toBeGreaterThan(0);
    expect(GRENADE.releaseAt).toBeLessThan(1);
  });
});
