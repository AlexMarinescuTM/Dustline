import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { bootGeometry } from '../src/game/boot';
import {
  PISTOL_FRAME, PISTOL_FRAME_W, PISTOL_GUARD, PISTOL_SLIDE, PISTOL_TRIGGER, PISTOL_TRIGGER_W, RIFLE_GRIP, RIFLE_GRIP_W, RIFLE_GUARD, RIFLE_GUARD_HOLE,
  RIFLE_GUARD_W, RIFLE_LOWER, RIFLE_LOWER_W, RIFLE_TRIGGER, RIFLE_TRIGGER_W,
  MP5_GRIP, MP5_GRIP_W, MP5_GUARD, MP5_GUARD_HOLE, MP5_GUARD_W, MP5_LOWER, MP5_LOWER_W, MP5_TRIGGER, MP5_TRIGGER_W,
  SG_GRIP, SG_GRIP_W, SG_GUARD, SG_GUARD_HOLE, SG_GUARD_W, SG_LOWER, SG_LOWER_W, SG_TRIGGER, SG_TRIGGER_W,
} from '../src/game/gunShapes';
import { buildHand, curlFinger, curlThumb, handPose, seat, skeleton, type HandPose } from '../src/game/hand';
import { buildEach, posedHand, type Built } from '../src/game/handPoses';
import { profileX, union, type Sdf } from '../src/game/sdfMesh';

// Building every hand takes a few seconds, longer on a slow CI runner than vitest's default 5 s
const SLOW = 20_000;

// The gloved hands are posed by bending each finger round what it holds (hand.ts) and the poses are
// fixed in handPoses.ts. These check that the poses come out sound: a hand of a real hand's size, its
// fingers on the grip and not through it, finite geometry, and the boot built in budget.

const finite = (g: THREE.BufferGeometry) => {
  for (const name of ['position', 'normal']) for (const v of g.attributes[name].array) if (!Number.isFinite(v)) return false;
  return true;
};

function bounds(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  return [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
}

describe('hand', () => {
  it('builds an open hand of a real hand\'s size', () => {
    const pose = handPose(1, [0, 0, 0], [0, 1, 0], [0, 0, 1]);
    pose.fingers = pose.fingers.map(() => ({ mcp: 0, pip: 0, dip: 0 })) as HandPose['fingers']; // laid flat
    pose.thumb = { abduct: 0, flex: 0, mcp: 0, ip: 0 };
    const hand = buildHand(pose, { cell: 0.003, detail: null });
    expect(finite(hand.glove)).toBe(true);
    const [w, h, d] = bounds(hand.glove);
    // A gloved man's hand: 10-16 cm across with the thumb out flat, about 18 cm (17.8) from the wrist joint to
    // the middle fingertip, with some 7 cm of wrist below it (inside the sleeve's cuff), a few
    // centimetres thick
    expect(w).toBeGreaterThan(0.1);
    expect(w).toBeLessThan(0.16);
    expect(h).toBeGreaterThan(0.22);
    expect(h).toBeLessThan(0.28);
    expect(d).toBeGreaterThan(0.025);
    expect(d).toBeLessThan(0.065); // the thumb lies a little below the palm
  });

  it('closes the fingers round a grip: touching it, not through it', () => {
    const grip = profileX(RIFLE_GRIP, RIFLE_GRIP_W / 2);
    const pose: HandPose = handPose(1, [0.025, -0.183, 0.158], [0.05, 0.65, -0.76], [1, 0, 0.15]);
    expect(seat(pose, grip, 0.0006)).toBe(true);
    for (let i = 1; i < 4; i++) curlFinger(pose, i, grip);
    curlThumb(pose, grip);
    const sk = skeleton(pose);
    for (let i = 1; i < 4; i++) {
      const f = sk.fingers[i];
      // Each finger bone's middle: within a few millimetres of the grip's surface, never deep in it
      for (let k = 0; k < 3; k++) {
        const m = f.joints[k].map((v, j) => (v + f.joints[k + 1][j]) / 2) as [number, number, number];
        const r = (f.rad[k] + f.rad[k + 1]) / 2;
        const gap = grip(...m) - r;
        expect(gap).toBeGreaterThan(-0.003);
        if (k > 0) expect(gap).toBeLessThan(0.008);
      }
    }
  });

  it('builds every posed hand in the game, finite and in one piece', () => {
    for (const id of ['rifleRight', 'pistolLeft', 'pistolMag', 'pistolRack', 'mp5Right', 'mp5Left', 'mp5Open', 'mp5Mag', 'mp5Charge', 'shotgunRight', 'shotgunLeft', 'shotgunOpen', 'shotgunShell', 'grenadeLeft', 'grenadeReach', 'soldierRight', 'soldierLeft'] as const) {
      const { geo } = posedHand(id);
      expect(finite(geo.glove), id).toBe(true);
      expect(geo.glove.index!.count / 3, id).toBeGreaterThan(1000);
      const [w, h, d] = bounds(geo.glove);
      expect(Math.max(w, h, d), id).toBeLessThan(0.28); // no stray pieces far off
    }
  }, SLOW);
  it('lays each trigger finger along the frame and its fingertip\'s pad on the trigger, through nothing', () => {
    const cut = (a: Sdf, b: Sdf): Sdf => (x, y, z) => Math.max(a(x, y, z), -b(x, y, z));
    const guns = {
      rifleRight: {
        trigger: profileX(RIFLE_TRIGGER, RIFLE_TRIGGER_W / 2),
        gun: union(profileX(RIFLE_GRIP, RIFLE_GRIP_W / 2), union(profileX(RIFLE_LOWER, RIFLE_LOWER_W / 2), cut(profileX(RIFLE_GUARD, RIFLE_GUARD_W / 2), profileX(RIFLE_GUARD_HOLE, 1)))),
      },
      mp5Right: {
        trigger: profileX(MP5_TRIGGER, MP5_TRIGGER_W / 2),
        gun: union(profileX(MP5_GRIP, MP5_GRIP_W / 2), union(profileX(MP5_LOWER, MP5_LOWER_W / 2), cut(profileX(MP5_GUARD, MP5_GUARD_W / 2), profileX(MP5_GUARD_HOLE, 1)))),
      },
      shotgunRight: {
        trigger: profileX(SG_TRIGGER, SG_TRIGGER_W / 2),
        gun: union(profileX(SG_GRIP, SG_GRIP_W / 2), union(profileX(SG_LOWER, SG_LOWER_W / 2), cut(profileX(SG_GUARD, SG_GUARD_W / 2), profileX(SG_GUARD_HOLE, 1)))),
      },
      pistolRight: {
        trigger: profileX(PISTOL_TRIGGER, PISTOL_TRIGGER_W / 2),
        gun: cut(profileX(PISTOL_FRAME, PISTOL_FRAME_W / 2), profileX(PISTOL_GUARD, 1)),
      },
    };
    for (const [id, { trigger, gun }] of Object.entries(guns)) {
      const f = skeleton(posedHand(id as 'rifleRight').pose).fingers[0];
      // Along the index finger: how near the trigger each bone comes, and how near the gun
      const near = [Infinity, Infinity, Infinity];
      let solid = Infinity;
      for (let k = 0; k < 3; k++)
        for (let s = 0; s <= 20; s++) {
          const t = s / 20;
          const p = f.joints[k].map((v, j) => v + (f.joints[k + 1][j] - v) * t) as [number, number, number];
          const r = f.rad[k] + (f.rad[k + 1] - f.rad[k]) * t;
          near[k] = Math.min(near[k], trigger(...p) - r);
          solid = Math.min(solid, gun(...p) - r);
        }
      expect(Math.abs(near[2]), `${id}: the fingertip on the trigger`).toBeLessThan(0.0015);
      expect(near[1], `${id}: only the fingertip touches it`).toBeGreaterThan(0.003);
      expect(solid, `${id}: the finger outside the frame`).toBeGreaterThan(-0.0015);
    }
  }, SLOW);
  it('puts one finger in the pistol\'s trigger guard: the right index finger, and no other finger of either hand', () => {
    const opening = profileX(PISTOL_GUARD, PISTOL_FRAME_W / 2); // the guard's opening, across the frame's width
    for (const id of ['pistolRight', 'pistolLeft'] as const) {
      const sk = skeleton(posedHand(id).pose);
      [...sk.fingers, sk.thumb].forEach((c, i) => {
        let into = -Infinity;
        for (let k = 0; k < 3; k++)
          for (let s = 0; s <= 20; s++) {
            const t = s / 20;
            const p = c.joints[k].map((v, j) => v + (c.joints[k + 1][j] - v) * t) as [number, number, number];
            into = Math.max(into, (c.rad[k] + (c.rad[k + 1] - c.rad[k]) * t) - opening(...p));
          }
        if (id === 'pistolRight' && i === 0) expect(into, 'the trigger finger is in the guard').toBeGreaterThan(0.01);
        else expect(into, `${id} ${['index', 'middle', 'ring', 'little', 'thumb'][i]} stays out of the guard`).toBeLessThan(0.0005);
      });
    }
  }, SLOW);
  it('racks the pistol slide overhand with the whole hand: knuckles over the top, all four fingers round its right side', () => {
    const sk = skeleton(posedHand('pistolRack').pose);
    for (const f of sk.fingers) {
      expect(f.joints[0][1]).toBeGreaterThan(PISTOL_SLIDE.y1); // the knuckle above the slide's top
      expect((f.joints[1][0] + f.joints[2][0]) / 2).toBeGreaterThan(PISTOL_SLIDE.halfWidth); // the middle bone down its right side
    }
  });
});

describe('boot', () => {
  it('builds its parts finite, foot-sized and within its triangle budget', () => {
    const boot = bootGeometry();
    let tris = 0;
    for (const g of [boot.upper, boot.sole, boot.laces]) {
      expect(finite(g)).toBe(true);
      tris += g.index!.count / 3;
    }
    expect(tris).toBeLessThan(9000); // every soldier wears two
    const [w, , l] = bounds(boot.sole);
    expect(l).toBeGreaterThan(0.28); // a boot about 30 cm long and 11-13 cm wide
    expect(l).toBeLessThan(0.34);
    expect(w).toBeGreaterThan(0.1);
    expect(w).toBeLessThan(0.14);
  });
});

describe('the hand worker', () => {
  it('sends each hand as it is built, the view\'s first and the boot last, each with only its own buffers', () => {
    // (Built already by the tests above, so this only packs them)
    const sent: [Built, ArrayBuffer[]][] = [];
    buildEach((part, transfer) => sent.push([part, transfer]));
    const ids = sent.flatMap(([m]) => ('hand' in m ? [m.hand.id] : []));
    expect(ids.slice(0, 2)).toEqual(['rifleRight', 'rifleLeft']);
    expect(ids.indexOf('soldierRight')).toBeGreaterThan(ids.indexOf('grenadeLeft')); // the view's hands before the soldiers'
    expect(new Set(ids).size).toBe(ids.length);
    expect('boot' in sent[sent.length - 1][0]).toBe(true);
    expect(sent.filter(([m]) => 'boot' in m)).toHaveLength(1);
    // A buffer handed over twice would fail to send (it's gone from the worker after the first)
    const all = sent.flatMap(([, t]) => t);
    expect(new Set(all).size).toBe(all.length);
    for (const [m, t] of sent) {
      const parts = 'hand' in m ? [m.hand.glove, m.hand.guard, m.hand.trim] : [m.boot.upper, m.boot.sole, m.boot.laces];
      const own = parts.flatMap((a) => (a ? [a.position.buffer, a.normal.buffer, a.index.buffer] : []));
      expect(new Set(t)).toEqual(new Set(own));
    }
  }, SLOW);
});
