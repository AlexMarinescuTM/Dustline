import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MuzzleLight } from '../src/game/muzzleFlash';

// One light makes the flash of a shot and of a grenade blast (muzzleFlash.ts MuzzleLight), so the
// level's shaders light one point light, not two: set up as whichever is lit, and as the brighter
// one where you are when both are.

const FRAME = 1 / 60;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function lights(scene: THREE.Scene) {
  const out: THREE.PointLight[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.PointLight) out.push(o);
  });
  return out;
}

describe('MuzzleLight', () => {
  it('is one point light, dark until something lights it', () => {
    const scene = new THREE.Scene();
    const ml = new MuzzleLight(scene);
    ml.update(FRAME, v(0, 1.6, 0));
    expect(lights(scene)).toEqual([ml.light]);
    expect(ml.light.intensity).toBe(0);
  });

  it('a blast lights wide, from just above it, without a shadow, and dies away in 0.28 s', () => {
    const ml = new MuzzleLight(new THREE.Scene());
    ml.blast([4, 0.05, -3]);
    ml.update(FRAME, v(0, 1.6, 0));
    const l = ml.light;
    expect(l.intensity).toBeCloseTo(90 * ((0.28 - FRAME) / 0.28) ** 3, 9);
    expect(l.position.toArray()).toEqual([4, 0.65, -3].map((x) => expect.closeTo(x, 9)));
    expect([l.distance, l.decay, l.shadow.intensity]).toEqual([30, 2, 0]);
    expect(l.color.getHex()).toBe(0xffa860);
    for (let t = 0; t < 0.3; t += FRAME) ml.update(FRAME, v(0, 1.6, 0));
    expect(l.intensity).toBe(0);
  });

  it('a shot after a blast is a shot again: short range, with its shadow redrawn', () => {
    const ml = new MuzzleLight(new THREE.Scene());
    ml.blast([4, 0, -3]);
    for (let t = 0; t < 0.4; t += FRAME) ml.update(FRAME, v(0, 1.6, 0));
    ml.flash(v(1, 1.5, 0), v(0, 0, -1));
    ml.light.shadow.needsUpdate = false;
    ml.update(FRAME, v(0, 1.6, 0));
    const l = ml.light;
    expect(l.intensity).toBeGreaterThan(0);
    expect([l.distance, l.decay, l.shadow.intensity]).toEqual([10, 1.6, 1]);
    expect(l.shadow.camera.far).toBe(10);
    expect(l.position.toArray()).toEqual([1, 1.5, -0.3].map((x) => expect.closeTo(x, 9)));
    expect(l.shadow.needsUpdate).toBe(true);
  });

  it('with a shot and a blast lit at once, shows the one that is brighter where you are', () => {
    const eye = v(0, 1.6, 0);
    // A blast 25 m off, your own shot at your side: the shot
    const far = new MuzzleLight(new THREE.Scene());
    far.blast([25, 0, 0]);
    far.flash(v(0.3, 1.5, -0.5), v(0, 0, -1));
    far.update(FRAME, eye);
    expect(far.light.distance).toBe(10);
    // A blast 3 m off: the blast, until it has faded below the shot
    const near = new MuzzleLight(new THREE.Scene());
    near.blast([3, 0, 0]);
    near.flash(v(0.3, 1.5, -0.5), v(0, 0, -1));
    near.update(FRAME, eye);
    expect(near.light.distance).toBe(30);
  });

  it("a blast doesn't break off a warm-up's shadow pass halfway, and a warm-up waits for a blast to end", () => {
    const ml = new MuzzleLight(new THREE.Scene());
    ml.blast([0, 0, 0]);
    ml.update(FRAME, v(0, 1.6, 0));
    ml.warmUp(v(10, 0, 10), 400);
    expect(ml.light.distance).toBe(30); // skipped: still the blast
    for (let t = 0; t < 0.4; t += FRAME) ml.update(FRAME, v(0, 1.6, 0));
    ml.warmUp(v(10, 0, 10), 400);
    expect(ml.light.distance).toBe(400);
    expect(ml.light.position.toArray()).toEqual([10, 0, 10]);
    ml.update(FRAME, v(0, 1.6, 0)); // the warm-up frame
    expect(ml.light.distance).toBe(400);
    ml.update(FRAME, v(0, 1.6, 0));
    expect(ml.light.distance).toBe(10); // back to normal
  });
});
