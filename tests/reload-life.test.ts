import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DRIFT_FADE, LOOK_MAX, ReloadLook, reloadDrift, SETTLE_FULL, SETTLE_MIN, SETTLE_SINK, settleInHolds, type GunKey } from '../src/game/reloadLife';

const key = (t: number, p: [number, number, number] = [0, 0, 0], r: [number, number, number] = [0, 0, 0]): GunKey => ({ t, p, r });

describe('settleInHolds', () => {
  it('keeps every key and adds a sunk key in the middle of each long span only', () => {
    const keys = [key(0), key(0.08, [0.01, 0.02, 0], [0.5, 0.2, -0.4]), key(0.5, [0.01, 0.02, 0], [0.5, 0.2, -0.4]), key(0.56), key(1)];
    const out = settleInHolds(keys);
    for (const k of keys) expect(out).toContainEqual(k);
    // 0.08..0.5 and 0.56..1 are long; 0..0.08 and 0.5..0.56 are not
    expect(out.map((k) => k.t)).toEqual([0, 0.08, 0.29, 0.5, 0.56, 0.78, 1]);
    // a hold sinks by the full settle from where it is held
    const mid = out[2];
    expect(mid.p[1]).toBeCloseTo(0.02 + SETTLE_SINK.p[1], 9);
    expect(mid.r[0]).toBeCloseTo(0.5 + SETTLE_SINK.r[0], 9);
    expect(mid.r[2]).toBeCloseTo(-0.4 + SETTLE_SINK.r[2], 9);
  });
  it('sinks a span by its length, up to the full settle', () => {
    const at = (span: number) => settleInHolds([key(0), key(span)])[1]?.p[1] ?? 0;
    expect(at(SETTLE_MIN)).toBe(0); // (no key added)
    expect(at((SETTLE_MIN + SETTLE_FULL) / 2)).toBeCloseTo(SETTLE_SINK.p[1] / 2, 9);
    expect(at(SETTLE_FULL)).toBeCloseTo(SETTLE_SINK.p[1], 9);
    expect(at(0.9)).toBeCloseTo(SETTLE_SINK.p[1], 9);
  });
});

describe('reloadDrift', () => {
  const drift = (t: number, time: number) => {
    const pos = new THREE.Vector3(), rot = new THREE.Vector3();
    reloadDrift(t, time, pos, rot);
    return { pos, rot };
  };
  it('starts and ends at rest, and sways in between by a few millimetres and under a degree', () => {
    expect(drift(0, 2).pos.length()).toBe(0);
    expect(drift(2, 2).rot.length()).toBe(0);
    let maxPos = 0, maxRot = 0, moved = 0;
    for (let t = DRIFT_FADE; t < 3 - DRIFT_FADE; t += 0.01) {
      const d = drift(t, 3);
      maxPos = Math.max(maxPos, d.pos.length());
      maxRot = Math.max(maxRot, Math.abs(d.rot.x), Math.abs(d.rot.y), Math.abs(d.rot.z));
      moved += d.pos.length() > 0.0005 ? 1 : 0;
    }
    expect(maxPos).toBeLessThan(0.005);
    expect(maxRot).toBeLessThan(0.02); // about a degree
    expect(moved).toBeGreaterThan(100); // it is moving most of the time, not still
  });
  it('is continuous (no jumps from one frame to the next)', () => {
    let last = drift(0, 2.5);
    for (let t = 1 / 60; t <= 2.5; t += 1 / 60) {
      const d = drift(t, 2.5);
      expect(d.pos.distanceTo(last.pos)).toBeLessThan(0.0006);
      expect(d.rot.distanceTo(last.rot)).toBeLessThan(0.004);
      last = d;
    }
  });
});

describe('ReloadLook', () => {
  const run = (look: ReloadLook, seconds: number, hand: THREE.Vector3 | null, roll = 0) => {
    for (let i = 0; i < seconds * 60; i++) look.step(1 / 60, hand, roll);
  };
  it('rests where the hand is as the reload starts', () => {
    const look = new ReloadLook();
    run(look, 1, new THREE.Vector3(-0.1, -0.15, -0.3));
    expect(look.rot.length()).toBeLessThan(1e-9);
  });
  it('turns towards the hand as it moves, within its limits, and back to nothing after', () => {
    const look = new ReloadLook();
    run(look, 0.1, new THREE.Vector3(-0.1, -0.15, -0.3));
    run(look, 2, new THREE.Vector3(-0.35, -0.5, -0.1)); // down to the vest, on the left
    expect(look.rot.x).toBeLessThan(-0.01); // looks down
    expect(look.rot.y).toBeGreaterThan(0.01); // and to the left
    expect(Math.abs(look.rot.x)).toBeLessThanOrEqual(LOOK_MAX.pitch + 1e-3);
    expect(Math.abs(look.rot.y)).toBeLessThanOrEqual(LOOK_MAX.yaw + 1e-3);
    run(look, 3, null); // the reload ends
    expect(look.rot.length()).toBeLessThan(1e-4);
  });
  it('rolls with the gun, and is jolted by its hits', () => {
    const look = new ReloadLook();
    const hand = new THREE.Vector3(-0.1, -0.15, -0.3);
    run(look, 0.1, hand, 0);
    run(look, 2, hand, -0.5);
    expect(look.rot.z).toBeLessThan(-0.02);
    expect(look.rot.z).toBeGreaterThanOrEqual(-LOOK_MAX.roll - 1e-3);
    const calm = new ReloadLook();
    run(calm, 0.5, hand);
    calm.step(1 / 60, hand, 0, [{ r: [0.8, 0, 0] }]);
    run(calm, 0.08, hand);
    expect(calm.rot.x).toBeGreaterThan(0.004);
  });
  it('moves the same at any frame rate', () => {
    const a = new ReloadLook(), b = new ReloadLook();
    const start = new THREE.Vector3(-0.1, -0.15, -0.3), to = new THREE.Vector3(-0.3, -0.45, -0.15);
    a.step(1 / 60, start, 0);
    b.step(1 / 60, start, 0);
    for (let i = 0; i < 48; i++) a.step(1 / 144, to, 0);
    for (let i = 0; i < 10; i++) b.step(1 / 30, to, 0);
    expect(a.rot.distanceTo(b.rot)).toBeLessThan(2e-3);
  });
});
