import { describe, expect, it } from 'vitest';
import {
  CROUCH_HEAD_CENTER_Y,
  HEAD_CENTER_Y,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  STEP_HEIGHT,
  WALK_SPEED,
  SPRINT_SPEED,
  EYE_HEIGHT,
  JUMP_SPEED,
  HEAD_RADIUS,
  hingeHips,
  hingeShift,
  leanPivot,
} from '../shared/constants';
import type { Box, BoxKind } from '../shared/map';
import type { Vec3 } from '../shared/math';
import { MAP_BOXES } from '../shared/map';
import { bodyPoint, leanLimit, lineOfSight, rayBlocked, rayBox, raycastWorld, rayHitsBox, rayPlayer, stepBody, type Body } from '../shared/physics';

const box = (min: Vec3, max: Vec3, kind: BoxKind = 'crate'): Box => ({ min, max, kind });
const body = (pos: Vec3, vel: Vec3 = [0, 0, 0], onGround = true): Body => ({ pos, vel, onGround });

/** Runs stepBody at 60 Hz for `seconds`, holding the horizontal velocity (as walking does). */
function walk(b: Body, seconds: number, boxes: Box[]) {
  const vx = b.vel[0], vz = b.vel[2];
  for (let t = 0; t < seconds; t += 1 / 60) {
    b.vel[0] = vx;
    b.vel[2] = vz;
    stepBody(b, 1 / 60, boxes);
  }
}

describe('stepBody', () => {
  it('falls under gravity and lands on the ground', () => {
    const b = body([0, 5, 0], [0, 0, 0], false);
    walk(b, 2, []);
    expect(b.pos[1]).toBe(0);
    expect(b.vel[1]).toBe(0);
    expect(b.onGround).toBe(true);
  });

  it('lands on top of a box', () => {
    const crate = box([-1, 0, -1], [1, 1.1, 1]);
    const b = body([0, 4, 0], [0, 0, 0], false);
    walk(b, 2, [crate]);
    expect(b.pos[1]).toBeCloseTo(1.1, 9);
    expect(b.onGround).toBe(true);
  });

  it('stops at a wall instead of walking into it', () => {
    const wall = box([2, 0, -5], [2.5, 3, 5], 'concrete');
    const b = body([0, 0, 0], [WALK_SPEED, 0, 0]);
    walk(b, 2, [wall]);
    expect(b.pos[0]).toBeLessThanOrEqual(2 - PLAYER_RADIUS);
    expect(b.pos[0]).toBeGreaterThan(2 - PLAYER_RADIUS - 0.01);
  });

  it('slides along a wall when walking into it at an angle', () => {
    const wall = box([2, 0, -50], [2.5, 3, 50], 'concrete');
    const b = body([0, 0, 0], [WALK_SPEED, 0, WALK_SPEED]);
    walk(b, 1, [wall]);
    expect(b.pos[0]).toBeLessThanOrEqual(2 - PLAYER_RADIUS);
    expect(b.pos[2]).toBeCloseTo(WALK_SPEED, 0); // the along-the-wall part is kept
  });

  it(`steps up a ledge no higher than STEP_HEIGHT (${STEP_HEIGHT} m)`, () => {
    const ledge = box([1, 0, -5], [6, 0.4, 5]);
    const b = body([0, 0, 0], [WALK_SPEED, 0, 0]);
    walk(b, 1, [ledge]);
    expect(b.pos[0]).toBeGreaterThan(2);
    expect(b.pos[1]).toBeCloseTo(0.4, 9);
  });

  it('is stopped by a ledge higher than STEP_HEIGHT', () => {
    const ledge = box([1, 0, -5], [6, 0.6, 5]);
    const b = body([0, 0, 0], [WALK_SPEED, 0, 0]);
    walk(b, 1, [ledge]);
    expect(b.pos[0]).toBeLessThanOrEqual(1 - PLAYER_RADIUS);
    expect(b.pos[1]).toBe(0);
  });

  it('bumps its head on a ceiling instead of jumping through it', () => {
    const ceiling = box([-2, 2.2, -2], [2, 2.5, 2], 'concrete');
    const b = body([0, 0, 0], [0, JUMP_SPEED, 0]);
    let highest = 0;
    for (let t = 0; t < 1.5; t += 1 / 60) {
      stepBody(b, 1 / 60, [ceiling]);
      highest = Math.max(highest, b.pos[1]);
    }
    expect(highest + PLAYER_HEIGHT).toBeLessThanOrEqual(2.2);
    expect(b.pos[1]).toBe(0); // and falls back down
  });

  it('does not tunnel through a thin wall on a long frame', () => {
    const wall = box([2, 0, -5], [2.1, 3, 5], 'wall');
    const b = body([0, 0, 0], [SPRINT_SPEED, 0, 0]);
    stepBody(b, 1, [wall]); // one whole second in a single call
    expect(b.pos[0]).toBeLessThan(2);
  });
});

describe('rays', () => {
  it('rayBox hits the near face, with its normal facing the ray', () => {
    const hit = rayBox([0, 0.5, 0], [1, 0, 0], [3, 0, -1], [4, 1, 1], 100);
    expect(hit?.t).toBeCloseTo(3, 12);
    expect(hit?.normal).toEqual([-1, 0, 0]);
  });
  it('rayBox misses a box off to the side, behind, or out of range', () => {
    expect(rayBox([0, 0.5, 0], [1, 0, 0], [3, 0, 2], [4, 1, 3], 100)).toBeNull();
    expect(rayBox([0, 0.5, 0], [-1, 0, 0], [3, 0, -1], [4, 1, 1], 100)).toBeNull();
    expect(rayBox([0, 0.5, 0], [1, 0, 0], [3, 0, -1], [4, 1, 1], 2)).toBeNull();
  });
  it('raycastWorld hits the ground when nothing is in the way', () => {
    const d: Vec3 = [0, -Math.SQRT1_2, -Math.SQRT1_2];
    const hit = raycastWorld([0, 2, 0], d, 100, []);
    expect(hit?.t).toBeCloseTo(2 * Math.SQRT2, 9);
    expect(hit?.normal).toEqual([0, 1, 0]);
  });
  it('raycastWorld returns the nearest box', () => {
    const near = box([0, 0, -3], [1, 2, -2.5]);
    const far = box([0, 0, -8], [1, 2, -7]);
    const hit = raycastWorld([0.5, 1, 0], [0, 0, -1], 100, [far, near]);
    expect(hit?.t).toBeCloseTo(2.5, 12);
  });
  it('raycastWorld finds nothing aiming at the sky', () => {
    expect(raycastWorld([0, 1, 0], [0, 1, 0], 100, [])).toBeNull();
  });
  it('lineOfSight is blocked by a box in between and clear otherwise', () => {
    const wall = box([-1, 0, -3], [1, 3, -2.5], 'concrete');
    expect(lineOfSight([0, 1, 0], [0, 1, -6], [wall])).toBe(false);
    expect(lineOfSight([0, 1, 0], [0, 4, -6], [wall])).toBe(false); // still crosses the wall's top
    expect(lineOfSight([0, 1, 0], [3, 1, -6], [wall])).toBe(true);
    expect(lineOfSight([0, 1, 0], [0, 1, 0], [wall])).toBe(true);
  });
  it('rayHitsBox and rayBlocked agree with rayBox and raycastWorld', () => {
    // A seeded spread of rays through the real level: from inside it, every way, near and far
    let s = 7;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    let blocked = 0;
    for (let i = 0; i < 4000; i++) {
      const o: Vec3 = [(r() * 2 - 1) * 40, r() * 6, (r() * 2 - 1) * 40];
      const v: Vec3 = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1];
      const len = Math.hypot(...v) || 1;
      const d: Vec3 = [v[0] / len, v[1] / len, v[2] / len];
      const maxT = 1 + r() * 150;
      const want = raycastWorld(o, d, maxT, MAP_BOXES) !== null;
      expect(rayBlocked(o, d, maxT, MAP_BOXES)).toBe(want);
      if (want) blocked++;
      const b = MAP_BOXES[i % MAP_BOXES.length];
      expect(rayHitsBox(o, d, b.min, b.max, maxT)).toBe(rayBox(o, d, b.min, b.max, maxT) !== null);
    }
    expect(blocked).toBeGreaterThan(400); // both answers came up plenty
    expect(blocked).toBeLessThan(3600);
  });
});

describe('rayPlayer (hitboxes)', () => {
  // The target stands at the origin facing -Z (yaw 0), so their right is +X; the shooter is 10 m in front.
  const feet: Vec3 = [0, 0, 0];
  const shot = (x: number, y: number) => rayPlayer([x, y, -10], [0, 0, 1], feet, 100, false, 0, 0);

  it('aiming at the head is a headshot, at the chest a body hit', () => {
    expect(shot(0, HEAD_CENTER_Y)).toMatchObject({ head: true });
    expect(shot(0, 1.2)).toMatchObject({ head: false });
  });
  it('misses beside and above the soldier', () => {
    expect(shot(1, 1.2)).toBeNull();
    expect(shot(0, 2.2)).toBeNull();
  });
  it('a crouched soldier ducks under a shot at standing head height', () => {
    expect(rayPlayer([0, HEAD_CENTER_Y, -10], [0, 0, 1], feet, 100, true)).toBeNull();
    expect(rayPlayer([0, CROUCH_HEAD_CENTER_Y, -10], [0, 0, 1], feet, 100, true)).toMatchObject({ head: true });
  });
  it('a leaning soldier’s head moves out with the lean, and is hit where it is drawn', () => {
    const lean = 1;
    expect(rayPlayer([0, HEAD_CENTER_Y, -10], [0, 0, 1], feet, 100, false, 0, lean)).toBeNull();
    const head = bodyPoint(feet, HEAD_CENTER_Y, false, 0, lean);
    expect(head[0]).toBeGreaterThan(0.3); // out to the right
    expect(rayPlayer([head[0], head[1], -10], [0, 0, 1], feet, 100, false, 0, lean)).toMatchObject({ head: true });
  });
  it('looking down he bows over: his head is hit lower and further forward, where it is drawn', () => {
    // (from the front, along +z: his forward is -z)
    expect(rayPlayer([0, 1.8, -10], [0, 0, 1], feet, 100)).toMatchObject({ head: true }); // the top of his head, upright
    expect(rayPlayer([0, 1.8, -10], [0, 0, 1], feet, 100, false, 0, 0, -1)).toBeNull(); // bowed: over it
    const [fwd, down] = hingeShift(-1, HEAD_CENTER_Y, false);
    expect(fwd).toBeGreaterThan(0.25);
    expect(down).toBeGreaterThan(0.25);
    const hit = rayPlayer([0, HEAD_CENTER_Y - down, -10], [0, 0, 1], feet, 100, false, 0, 0, -1);
    expect(hit).toMatchObject({ head: true });
    expect(hit!.t).toBeCloseTo(10 - fwd - HEAD_RADIUS, 6); // the sphere's front, moved forward
  });
  it('looking up he leans back: his head goes back, a little lower', () => {
    const [fwd, down] = hingeShift(0.6, HEAD_CENTER_Y, false);
    expect(fwd).toBeLessThan(-0.15);
    expect(down).toBeGreaterThan(0);
    expect(down).toBeLessThan(0.2);
    const hit = rayPlayer([0, HEAD_CENTER_Y - down, -10], [0, 0, 1], feet, 100, false, 0, 0, 0.6);
    expect(hit).toMatchObject({ head: true });
    expect(hit!.t).toBeCloseTo(10 - fwd - HEAD_RADIUS, 6);
  });
  it('the legs stay put when leaning', () => {
    expect(rayPlayer([0, 0.4, -10], [0, 0, 1], feet, 100, false, 0, 1)).toMatchObject({ head: false });
  });
  it('respects the shot’s range', () => {
    expect(rayPlayer([0, 1.2, -10], [0, 0, 1], feet, 5)).toBeNull();
  });
});

describe('leanLimit', () => {
  // Facing -Z (yaw 0): right is +X.
  const wall = box([0.5, 0, -3], [1, 3, 3], 'concrete');
  it('allows a full lean in the open', () => {
    expect(leanLimit([0, 0, 0], false, 0, 1, [])).toBe(1);
  });
  it('allows less beside a wall, and none pressed against it', () => {
    const near = leanLimit([0, 0, 0], false, 0, 1, [wall]);
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(1);
    expect(leanLimit([0.5 - 0.2, 0, 0], false, 0, 1, [wall])).toBe(0);
  });
  it('the wall does not limit leaning the other way', () => {
    expect(leanLimit([0, 0, 0], false, 0, -1, [wall])).toBe(1);
  });
});

describe('bodyPoint', () => {
  it('is straight above the feet with no lean', () => {
    expect(bodyPoint([2, 1, 3], EYE_HEIGHT, false, 0.7, 0)).toEqual([2, 1 + EYE_HEIGHT, 3]);
  });
});

describe('the hinge at the hips (looking up or down)', () => {
  it('does nothing looking level, and stops at a radian either way', () => {
    expect(hingeShift(0, HEAD_CENTER_Y, false)).toEqual([0, 0]);
    expect(hingeShift(-1.5, HEAD_CENTER_Y, false)).toEqual(hingeShift(-1, HEAD_CENTER_Y, false));
    expect(hingeShift(1.5, HEAD_CENTER_Y, true)).toEqual(hingeShift(1, HEAD_CENTER_Y, true));
  });
  it('bends as far as the view pitches, the hips going the other way and down just enough for the legs', () => {
    for (const crouching of [false, true])
      for (const pitch of [-1, -0.4, 0.3, 1]) {
        const { bend, back, drop } = hingeHips(pitch, crouching);
        expect(bend).toBe(pitch);
        expect(Math.sign(back)).toBe(-Math.sign(pitch)); // back looking down, forward looking up
        const hip = leanPivot(crouching);
        expect(Math.hypot(hip - drop, back)).toBeCloseTo(hip, 9); // the legs as long as before
      }
  });
  it('moves nothing below the hips', () => {
    const [fwd, down] = hingeShift(-0.8, 0.5, false);
    const { back, drop } = hingeHips(-0.8, false);
    expect(fwd).toBeCloseTo(-back, 9);
    expect(down).toBeCloseTo(drop, 9);
  });
});
