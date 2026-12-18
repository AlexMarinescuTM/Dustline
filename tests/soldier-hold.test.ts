import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import * as THREE from 'three';
import { AIM, AIM_HEAD, elbowAt, GUN, READY, rifleAimAt } from '../src/game/Soldier';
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
const MP5_AT = [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - 0.055, SOLDIER_RIFLE[2] + 0.1437]; // SOLDIER_MP5
const SG_AT = [SOLDIER_RIFLE[0], SOLDIER_RIFLE[1] - 0.064, SOLDIER_RIFLE[2] + 0.0535]; // SOLDIER_SHOTGUN

/** Every vertex of the MP5's .glb (its meshes sit unmoved in the gun's space), moved by `at`. */
function glbPoints(file: string, at: readonly number[]) {
  const b = fs.readFileSync(file);
  const len = b.readUInt32LE(12);
  const gltf = JSON.parse(b.toString('utf8', 20, 20 + len));
  const bin = 20 + len + 8;
  const out: THREE.Vector3[] = [];
  for (const m of gltf.meshes)
    for (const prim of m.primitives) {
      const a = gltf.accessors[prim.attributes.POSITION], view = gltf.bufferViews[a.bufferView];
      const off = bin + (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = view.byteStride ?? 12;
      for (let i = 0; i < a.count; i++) out.push(new THREE.Vector3(b.readFloatLE(off + i * stride) + at[0], b.readFloatLE(off + i * stride + 4) + at[1], b.readFloatLE(off + i * stride + 8) + at[2]));
    }
  return out;
}

describe("a soldier's rifle hold", () => {
  it('knows where each rifle has its butt pad and sight', () => {
    for (const [gun, pts] of [['rifle', points(rifleGeometry(), SOLDIER_RIFLE)], ['sniper', points(sniperGeometry(), SNIPER_AT)], ['mp5', glbPoints('src/game/models/mp5_submachine_gun.glb', MP5_AT)], ['shotgun', glbPoints('src/game/models/remington_870_shotgun.glb', SG_AT)]] as const) {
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
    expect(GUN.mp5.sight[1]).toBeCloseTo(MP5_AT[1] + 0.04, 6); // its iron sights, 40 mm over the bore
    expect(GUN.shotgun.sight[1]).toBeCloseTo(SG_AT[1] + 0.0178, 6); // the 870's rib, 18 mm over the bore
  });

  it('aims with the right eye on the sight line and the butt in the pocket in front of his right shoulder, every face', () => {
    for (let i = 0; i < 40; i++) {
      const look = headLook((i * 2654435761) >>> 0, i % 5);
      const eye = v(eyeCentres(look)[0]).add(v([0, HEAD_Y, 0.005]));
      expect(eye.x).toBeGreaterThan(0); // (the right eye)
      for (const gun of ['rifle', 'sniper', 'mp5', 'shotgun'] as const) {
        // where the head puts that eye, aiming this gun
        const hd = AIM_HEAD[gun];
        const e = eye.clone().applyEuler(new THREE.Euler(hd.pitch, 0, hd.roll)).add(v(hd.at));
        const at = rifleAimAt(eye, gun, new THREE.Vector3());
        const g = GUN[gun];
        // the sight line (along -z) through the eye, the eye behind the sight
        expect(g.sight[0] + at.x).toBeCloseTo(e.x, 6);
        expect(g.sight[1] + at.y).toBeCloseTo(e.y, 6);
        // the butt pad's middle at the pocket: right of the neck, inside the shoulder joint
        // (0.215 m out), level with it, and its back at the pocket's depth
        const butt = v(g.butt).add(at);
        expect(Math.abs(butt.x - AIM.pocket[0]), `${gun} face ${i}`).toBeLessThan(0.02);
        // (the MP5 too: its sights are low over its stock, and the head comes down further for it)
        expect(Math.abs(butt.y - AIM.pocket[1]), `${gun} face ${i}`).toBeLessThan(0.025);
        expect(butt.z).toBeCloseTo(AIM.pocket[2], 6);
        expect(butt.z).toBeGreaterThan(e.z); // the eye is forward of the butt, over the stock
      }
      // the MP5's butt pad in the shoulder just where the BR-7's is (its middle and its toe, about
      // which it turns aiming down), so it stays on the shoulder the same way at every angle
      const br7 = v(GUN.rifle.butt).add(rifleAimAt(eye, 'rifle', new THREE.Vector3()));
      const mp5 = v(GUN.mp5.butt).add(rifleAimAt(eye, 'mp5', new THREE.Vector3()));
      expect(mp5.distanceTo(br7), `face ${i}`).toBeLessThan(0.002);
      const toeOf = (gun: 'rifle' | 'mp5' | 'shotgun') => rifleAimAt(eye, gun, new THREE.Vector3()).y + GUN[gun].toe;
      expect(Math.abs(toeOf('mp5') - toeOf('rifle')), `face ${i}`).toBeLessThan(0.005);
      // ...and the 870's: its recoil pad is 16 mm shorter than the BR-7's, so its toe goes where the
      // BR-7's is (it turns about it aiming down) and its middle comes out a little lower
      const toeSg = rifleAimAt(eye, 'shotgun', new THREE.Vector3()).y + GUN.shotgun.toe;
      expect(Math.abs(toeSg - toeOf('rifle')), `face ${i}`).toBeLessThan(0.005);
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
