import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AIM, elbowAt, GUN, READY, rifleAimAt } from '../src/game/Soldier';
import { SOLDIER_RIFLE } from '../src/game/handPoses';
import { RIFLE_BODY_Y, rifleGeometry } from '../src/game/rifleModel';
import { sniperGeometry } from '../src/game/sniperModel';
import { eyeCentres, headLook } from '../src/game/soldierHead';

// How a soldier holds his rifle (Soldier.ts): aiming, the butt in the pocket in front of his right
// shoulder and the sight line through his right eye; at the ready, the muzzle down.

const HEAD_Y = 0.2; // the head's centre above the shoulder pivot (Soldier.ts)
const v = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);

/** Every vertex of a rifle's shapes, in the rifle group's space (`at`: where the shapes sit in it). */
function points(shapes: ReadonlyMap<string, THREE.BufferGeometry>, at: readonly number[]) {
  const out: THREE.Vector3[] = [];
  for (const g of shapes.values()) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3(p.getX(i) + at[0], p.getY(i) + at[1], p.getZ(i) + at[2]));
  }
  return out;
}
const SNIPER_AT = [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] + 0.023, SOLDIER_RIFLE[2] - 0.1]; // SOLDIER_SNIPER

describe("a soldier's rifle hold", () => {
  it('knows where each rifle has its butt pad and sight', () => {
    for (const [gun, pts] of [['rifle', points(rifleGeometry(), SOLDIER_RIFLE)], ['sniper', points(sniperGeometry(), SNIPER_AT)]] as const) {
      const back = Math.max(...pts.map((p) => p.z));
      const pad = pts.filter((p) => p.z > back - 0.01);
      const low = Math.min(...pad.map((p) => p.y)), high = Math.max(...pad.map((p) => p.y));
      expect(GUN[gun].butt[2], gun).toBeCloseTo(back, 2);
      expect(GUN[gun].toe, gun).toBeCloseTo(low, 2);
      expect(GUN[gun].butt[1], gun).toBeCloseTo((low + high) / 2, 2);
    }
    // the battle rifle's sight line is its gun space's y = 0; its body hangs RIFLE_BODY_Y below that
    expect(GUN.rifle.sight[1]).toBeCloseTo(SOLDIER_RIFLE[1] - RIFLE_BODY_Y, 6);
    expect(GUN.sniper.sight[1]).toBeCloseTo(SNIPER_AT[1], 6); // the scope's axis
  });

  it('aims with the right eye on the sight line and the butt in the pocket in front of his right shoulder, every face', () => {
    for (let i = 0; i < 40; i++) {
      const look = headLook((i * 2654435761) >>> 0, i % 5);
      const eye = v(eyeCentres(look)[0]).add(v([0, HEAD_Y, 0.005]));
      expect(eye.x).toBeGreaterThan(0); // (the right eye)
      // where the head puts that eye, aiming
      const e = eye.clone().applyEuler(new THREE.Euler(AIM.head.pitch, 0, AIM.head.roll)).add(v(AIM.head.at));
      for (const gun of ['rifle', 'sniper'] as const) {
        const at = rifleAimAt(eye, gun, new THREE.Vector3());
        const g = GUN[gun];
        // the sight line (along -z) through the eye, the eye behind the sight
        expect(g.sight[0] + at.x).toBeCloseTo(e.x, 6);
        expect(g.sight[1] + at.y).toBeCloseTo(e.y, 6);
        // the butt pad's middle at the pocket: right of the neck, inside the shoulder joint
        // (0.215 m out), level with it, and its back at the pocket's depth
        const butt = v(g.butt).add(at);
        expect(Math.abs(butt.x - AIM.pocket[0]), `${gun} face ${i}`).toBeLessThan(0.02);
        expect(Math.abs(butt.y - AIM.pocket[1]), `${gun} face ${i}`).toBeLessThan(0.025);
        expect(butt.z).toBeCloseTo(AIM.pocket[2], 6);
        expect(butt.z).toBeGreaterThan(e.z); // the eye is forward of the butt, over the stock
      }
    }
  });

  it('holds the rifle muzzle down at the ready, and turned side-on', () => {
    expect(READY.pitch).toBeLessThan(-0.35); // 20° or more down
    expect(READY.pitch).toBeGreaterThan(-0.8); // ...not at his feet
    expect(AIM.blade).toBeLessThan(0);
    expect(READY.blade).toBeLessThan(0);
  });

  it('finds the elbow with two-bone IK: on both bones when the hand is in reach, the shortfall when not', () => {
    const s = new THREE.Vector3(0.2, 0, 0), pole = new THREE.Vector3(1, -1, 0), e = new THREE.Vector3();
    for (const w of [new THREE.Vector3(0.1, 0.1, -0.45), new THREE.Vector3(0, -0.2, -0.3), new THREE.Vector3(0.25, 0.05, -0.2)]) {
      expect(elbowAt(s, w, 0.325, 0.27, pole, e)).toBe(0);
      expect(e.distanceTo(s)).toBeCloseTo(0.325, 5);
      expect(e.distanceTo(w)).toBeCloseTo(0.27, 5);
      // bent the pole's way
      const mid = s.clone().add(w).multiplyScalar(0.5);
      expect(e.clone().sub(mid).dot(pole)).toBeGreaterThan(0);
    }
    const far = new THREE.Vector3(0.2, 0, -0.7);
    expect(elbowAt(s, far, 0.325, 0.27, pole, e)).toBeCloseTo(0.7 - 0.595, 3);
  });
});
