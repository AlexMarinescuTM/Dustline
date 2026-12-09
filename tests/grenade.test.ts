import { describe, expect, it } from 'vitest';
import { GRENADE, JUMP_SPEED, SPRINT_SPEED, EYE_HEIGHT, type ThrowStyle } from '../shared/constants';
import { GRENADE_STEP, blastReach, keepCarry, stepGrenade, throwOrigin, throwVelocity, type Bounce, type GrenadeState } from '../shared/grenade';
import { MAP_BOXES } from '../shared/map';
import type { Box, BoxKind } from '../shared/map';
import { dirFromYawPitch, type Vec3 } from '../shared/math';

const R = GRENADE.radius;
const box = (min: Vec3, max: Vec3, kind: BoxKind = 'crate'): Box => ({ min, max, kind });
const grenade = (pos: Vec3, vel: Vec3): GrenadeState => ({ pos: [...pos], vel: [...vel], resting: false });
const flat = (v: Vec3) => Math.hypot(v[0], v[2]);
const speed = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

/** Steps until the grenade rests (or `maxSeconds` pass). Returns the bounces it reported and the time taken. */
function fly(g: GrenadeState, boxes: Box[], maxSeconds = 20) {
  const bounces: Bounce[] = [];
  let steps = 0;
  while (!g.resting && steps < maxSeconds / GRENADE_STEP) {
    const b = stepGrenade(g, boxes);
    if (b) bounces.push(b);
    steps++;
  }
  return { bounces, seconds: steps * GRENADE_STEP };
}

/** A throw from standing eye height at the origin, looking along -Z, `pitchDeg` up. */
const thrown = (style: ThrowStyle, pitchDeg: number) =>
  grenade([0, EYE_HEIGHT, 0], throwVelocity(style, dirFromYawPitch(0, (pitchDeg * Math.PI) / 180), [0, 0, 0]));

describe('stepGrenade', () => {
  it('is deterministic: the same start gives exactly the same flight', () => {
    // The server and every client replay a grenade from its start, so this must hold to the last bit
    const a = thrown('far', 20);
    const b = thrown('far', 20);
    for (let i = 0; i < 3 / GRENADE_STEP; i++) {
      stepGrenade(a, MAP_BOXES);
      stepGrenade(b, MAP_BOXES);
    }
    expect(a).toEqual(b);
  });

  it('lands where it always has: fixed throws on the real map come to rest on the same spot, to the last bit', () => {
    // Clients replay grenades from the server's start, so a change to the step that moves where one
    // lands (even by a rounding) would split them from the server. Pinned when the step was last
    // rewritten (scalars in place of throwaway arrays), against the version before it.
    const rest = (vel: Vec3) => {
      const g = grenade([0, 1.6, 0], vel);
      const { bounces, seconds } = fly(g, MAP_BOXES);
      return { pos: g.pos, steps: Math.round(seconds / GRENADE_STEP), bounces: bounces.length };
    };
    expect(rest([0, 6.5, -14])).toEqual({ pos: [0, 0.03212304439931276, -16.483297050267083], steps: 222, bounces: 3 });
    expect(rest([8, 4, -6])).toEqual({ pos: [5.708229540241828, 0.03212316431929212, 1.5325846331119581], steps: 151, bounces: 4 }); // off a box
  });

  it('comes to rest on the ground, lying on it', () => {
    const g = thrown('far', 0);
    const { seconds } = fly(g, []);
    expect(g.resting).toBe(true);
    expect(seconds).toBeLessThan(GRENADE.fuse);
    expect(g.pos[1]).toBeCloseTo(R, 3);
    expect(g.vel).toEqual([0, 0, 0]);
  });

  it('does nothing once resting', () => {
    const g = thrown('near', 0);
    fly(g, []);
    const before = structuredClone(g);
    expect(stepGrenade(g, [])).toBeNull();
    expect(g).toEqual(before);
  });

  it.each([
    ['far', 0, 14, 20],
    ['far', 30, 28, 36],
    ['near', 0, 5, 8],
    ['near', -30, 3, 5.5],
  ] as const)('a %s throw aimed %i° stops within the expected range (%i–%i m)', (style, pitch, lo, hi) => {
    const g = thrown(style, pitch);
    fly(g, []);
    expect(flat(g.pos)).toBeGreaterThan(lo);
    expect(flat(g.pos)).toBeLessThan(hi);
  });

  it('reports a hard bounce with what it hit, and stays quiet in the air', () => {
    const g = grenade([0, 3, 0], [0, 0, 0]);
    expect(stepGrenade(g, [])).toBeNull(); // falling, nothing hit yet
    const { bounces } = fly(g, [box([-2, 0, -2], [2, 1, 2], 'container')]);
    expect(bounces.length).toBeGreaterThan(0);
    expect(bounces[0].kind).toBe('container');
    expect(bounces[0].speed).toBeGreaterThan(0.6);
    expect(bounces[0].pos[1]).toBeCloseTo(1 + R, 2);
  });

  it('bounces higher off steel than off concrete, a crate, sand or sandbags', () => {
    const peakAfterBounce = (kind: BoxKind | 'ground') => {
      const top = kind === 'ground' ? 0 : 1;
      const boxes = kind === 'ground' ? [] : [box([-2, 0, -2], [2, 1, 2], kind)];
      const g = grenade([0, top + 2 + R, 0], [0, 0, 0]);
      let bounced = false;
      let peak = 0;
      for (let i = 0; i < 4 / GRENADE_STEP; i++) {
        if (stepGrenade(g, boxes)) bounced = true;
        if (bounced) peak = Math.max(peak, g.pos[1] - top - R);
      }
      return peak;
    };
    const order = (['container', 'concrete', 'crate', 'ground', 'sandbag'] as const).map(peakAfterBounce);
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeLessThan(order[i - 1]);
  });

  it('comes to rest on top of a crate', () => {
    const g = grenade([0, 3, 0], [0.3, 0, 0]);
    fly(g, [box([-1, 0, -1], [1, 1.1, 1])]);
    expect(g.resting).toBe(true);
    expect(g.pos[1]).toBeCloseTo(1.1 + R, 2);
  });

  it('never passes through a wall, however hard it is thrown', () => {
    const wall = box([5, 0, -20], [5.3, 6, 20], 'wall');
    for (const v of [5, 15, 30, 60, 120]) {
      for (const up of [-3, 0, 3, 8]) {
        for (const side of [0, 4]) {
          const g = grenade([0, 1.5, 0], [v, up, side]);
          for (let i = 0; i < 3 / GRENADE_STEP; i++) {
            stepGrenade(g, [wall]);
            expect(g.pos[0]).toBeLessThan(5 - R + 1e-6);
          }
        }
      }
    }
  });

  it('never sinks into the ground', () => {
    const g = grenade([0, 1, 0], [3, -40, 0]);
    for (let i = 0; i < 2 / GRENADE_STEP; i++) {
      stepGrenade(g, []);
      expect(g.pos[1]).toBeGreaterThanOrEqual(R - 1e-3);
    }
  });

  it('stays inside the arena on the real map', () => {
    for (let yaw = 0; yaw < 2 * Math.PI; yaw += Math.PI / 8) {
      const g = grenade([0, EYE_HEIGHT, 0], throwVelocity('far', dirFromYawPitch(yaw, 0.3), [0, 0, 0]));
      fly(g, MAP_BOXES, GRENADE.fuse);
      expect(Math.abs(g.pos[0])).toBeLessThan(30);
      expect(Math.abs(g.pos[2])).toBeLessThan(30);
    }
  });
});

describe('throwVelocity', () => {
  it.each(['far', 'near'] as const)('a %s throw leaves the hand at its speed, a little above the aim', (style) => {
    const { speed: s, lift } = GRENADE.throws[style];
    const v = throwVelocity(style, [0, 0, -1], [0, 0, 0]);
    expect(speed(v)).toBeCloseTo(s, 9);
    expect(Math.atan2(v[1], flat(v))).toBeCloseTo(lift, 9);
    expect(v[2]).toBeLessThan(0); // along the aim
  });
  it('the lob goes higher above the aim than the overhand throw', () => {
    expect(GRENADE.throws.near.lift).toBeGreaterThan(GRENADE.throws.far.lift);
    expect(GRENADE.throws.near.speed).toBeLessThan(GRENADE.throws.far.speed);
  });
  it('never goes steeper than 1.35 rad, even aiming as high as the view goes', () => {
    const v = throwVelocity('near', dirFromYawPitch(0.4, 1.5), [0, 0, 0]); // the server clamps pitch to ±1.5
    expect(Math.atan2(v[1], flat(v))).toBeCloseTo(1.35, 9);
  });
  it('adds the thrower’s own velocity', () => {
    const still = throwVelocity('far', [1, 0, 0], [0, 0, 0]);
    const running = throwVelocity('far', [1, 0, 0], [5, 1, -2]);
    expect(running[0]).toBeCloseTo(still[0] + 5, 9);
    expect(running[1]).toBeCloseTo(still[1] + 1, 9);
    expect(running[2]).toBeCloseTo(still[2] - 2, 9);
  });
  it('dropping it straight down has no sideways speed', () => {
    const v = throwVelocity('near', [0, -1, 0], [0, 0, 0]);
    expect(flat(v)).toBe(0);
    expect(v[1]).toBeLessThan(0);
  });
});

describe('keepCarry', () => {
  it('keeps a normal running speed as it is', () => {
    expect(keepCarry([3, 2, -4])).toEqual([3, 2, -4]);
  });
  it('caps the sideways speed at sprinting speed, keeping its direction', () => {
    const c = keepCarry([30, 0, 40]);
    expect(flat(c)).toBeCloseTo(SPRINT_SPEED, 9);
    expect(c[0] / c[2]).toBeCloseTo(30 / 40, 9);
  });
  it('caps the vertical speed at jumping speed up and 15 m/s down', () => {
    expect(keepCarry([0, 100, 0])[1]).toBe(JUMP_SPEED);
    expect(keepCarry([0, -100, 0])[1]).toBe(-15);
  });
});

describe('throwOrigin', () => {
  const eye: Vec3 = [0, EYE_HEIGHT, 0];
  const hand: Vec3 = [0.3, EYE_HEIGHT - 0.2, -0.5];

  it('is the hand when nothing is in the way', () => {
    const o = throwOrigin(eye, hand, []);
    for (let k = 0; k < 3; k++) expect(o[k]).toBeCloseTo(hand[k], 9);
  });
  it('is in front of a wall between the eyes and the hand', () => {
    const wall = box([-2, 0, -0.4], [2, 3, -0.2], 'concrete'); // face to the wall: the hand would be inside it
    const o = throwOrigin(eye, hand, [wall]);
    expect(o[2]).toBeGreaterThan(-0.2 + R);
  });
  it('is the eyes when the hand is at the eyes', () => {
    expect(throwOrigin(eye, [...eye], [])).toEqual(eye);
  });
  it('is never under the ground', () => {
    expect(throwOrigin([0, 0.2, 0], [0, -1, -0.2], [])[1]).toBeGreaterThan(R);
  });
});

describe('blastReach', () => {
  const at: Vec3 = [0, R, 0];
  it('reaches all of a soldier in the open, measured to the nearest part', () => {
    const r = blastReach(at, [4, 0, 0], false, []);
    expect(r.exposure).toBe(1);
    expect(r.distance).toBeGreaterThan(3.9);
    expect(r.distance).toBeLessThan(4.1);
  });
  it('reaches none of a soldier behind a wall', () => {
    const wall = box([2, 0, -3], [2.5, 3, 3], 'concrete');
    expect(blastReach(at, [4, 0, 0], false, [wall])).toEqual({ exposure: 0, distance: Infinity });
  });
  it('waist-high sandbags hide the legs and chest, and crouching behind them hides the head too', () => {
    const sandbag = box([5, 0, -2], [5.8, 1, 2], 'sandbag');
    const standing = blastReach(at, [6.3, 0, 0], false, [sandbag]);
    expect(standing.exposure).toBeCloseTo(1 / 3, 9);
    expect(blastReach(at, [6.3, 0, 0], true, [sandbag]).exposure).toBe(0);
  });
  it('a grenade on top of a crate is not hidden by the crate itself', () => {
    const crate = box([-0.55, 0, -0.55], [0.55, 1.1, 0.55]);
    expect(blastReach([0, 1.1 + R, 0], [3, 0, 0], false, [crate]).exposure).toBeGreaterThan(0);
  });
});
