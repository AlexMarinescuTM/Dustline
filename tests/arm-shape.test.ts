import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ArmLoft, ArmRig, around, bareRadius, CUFF_BAND, cuffRadius, radiiAt, SHOULDER_TOP, SLEEVE_END, sleeveRadius, UPPER, WRIST_S,
  type ArmJoints,
} from '../src/game/armShape';

// The arm (armShape.ts) is a loft of measured cross-sections, posed by three joints and the palm.
// These check it is the size of a real arm, that the pose puts it where the joints are, that the
// sleeve covers the arm in every pose, and that a left arm is the right one mirrored, faces out.

/** The arm's girth (mm) at s: the perimeter of its cross-section. */
function girth(s: number) {
  const r = radiiAt(s);
  const n = 720;
  let len = 0;
  let px = 0, py = 0;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, rad = around(r, a);
    const x = Math.sin(a) * rad, y = Math.cos(a) * rad;
    if (i > 0) len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return len;
}

const joints = (side: 1 | -1, bendDeg = 70): ArmJoints => {
  // a right arm hanging forward and bent at the elbow, palm in; a left one mirrored across x
  const b = (bendDeg * Math.PI) / 180;
  const shoulder = new THREE.Vector3(0, 0, 0);
  const elbow = new THREE.Vector3(0.04, -UPPER, 0.02);
  const wrist = elbow.clone().add(new THREE.Vector3(-0.03, -Math.cos(b), Math.sin(b)).normalize().multiplyScalar(WRIST_S - UPPER));
  const palm = new THREE.Vector3(-1, 0, 0);
  const j = { shoulder, elbow, wrist, palm, side };
  if (side < 0) for (const v of [shoulder, elbow, wrist, palm]) v.x = -v.x;
  return j;
};

describe('arm shape', () => {
  it('is the size of a real arm (ANSUR II: forearm 287 mm round, wrist 176 mm)', () => {
    let fore = 0;
    for (let s = UPPER + 0.02; s < UPPER + 0.15; s += 0.005) fore = Math.max(fore, girth(s));
    expect(fore).toBeGreaterThan(275);
    expect(fore).toBeLessThan(300);
    const wrist = girth(0.555);
    expect(wrist).toBeGreaterThan(165);
    expect(wrist).toBeLessThan(190);
  });

  it('is posed by its joints: the shoulder, elbow and wrist are on its axis', () => {
    const j = joints(1);
    const rig = new ArmRig();
    rig.set(j);
    const c = new THREE.Vector3(), q = new THREE.Quaternion();
    rig.frame(0, c, q);
    expect(c.distanceTo(j.shoulder)).toBeLessThan(1e-6);
    rig.frame(UPPER, c, q);
    expect(c.distanceTo(j.elbow)).toBeLessThan(1e-6);
    rig.frame(WRIST_S, c, q);
    expect(c.distanceTo(j.wrist)).toBeLessThan(1e-6);
    const upper = j.elbow.clone().sub(j.shoulder).normalize(), fore = j.wrist.clone().sub(j.elbow).normalize();
    expect(rig.bend).toBeCloseTo(Math.acos(upper.dot(fore)), 6);
  });

  it('keeps the sleeve over the arm everywhere, however far the elbow bends', () => {
    let closest = Infinity;
    for (let s = SHOULDER_TOP + 0.008; s < SLEEVE_END; s += 0.004) {
      const r = radiiAt(s);
      for (let bend = 0; bend <= 2.4; bend += 0.3)
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 32) {
          closest = Math.min(closest, sleeveRadius(s, a, r, bend) - bareRadius(s, a, r, bend));
          if (s >= CUFF_BAND[0]) closest = Math.min(closest, cuffRadius(s, a, r, bend) - bareRadius(s, a, r, bend));
        }
    }
    expect(closest).toBeGreaterThan(1); // mm of cloth over the skin
  });

  it('mirrors a left arm, and faces both outward', () => {
    const loft = (side: 1 | -1) => {
      const rig = new ArmRig();
      rig.set(joints(side, 40));
      const l = new ArmLoft(SHOULDER_TOP, SLEEVE_END, 0.01, 24, sleeveRadius, { cap0: true });
      l.update(rig);
      return { l, rig };
    };
    const R = loft(1), L = loft(-1);
    const pr = R.l.geo.attributes.position, pl = L.l.geo.attributes.position;
    for (let i = 0; i < pr.count; i++) {
      expect(pl.getX(i)).toBeCloseTo(-pr.getX(i), 6);
      expect(pl.getY(i)).toBeCloseTo(pr.getY(i), 6);
      expect(pl.getZ(i)).toBeCloseTo(pr.getZ(i), 6);
    }
    // the normals point away from the arm's axis on both (bent a little: the crook isn't squeezed yet)
    const c = new THREE.Vector3(), q = new THREE.Quaternion(), p = new THREE.Vector3(), n = new THREE.Vector3();
    for (const { l, rig } of [R, L]) {
      const pos = l.geo.attributes.position, nor = l.geo.attributes.normal, uv = l.geo.attributes.uv;
      let inward = 0;
      for (let i = 0; i < pos.count - 2; i++) {
        rig.frame(-uv.getY(i), c, q);
        p.fromBufferAttribute(pos, i).sub(c);
        n.fromBufferAttribute(nor, i);
        if (n.dot(p) <= 0) inward++;
      }
      expect(inward).toBe(0);
    }
  });

  it('never folds over itself in the crook of the elbow, bent as far as an elbow goes', () => {
    const c = new THREE.Vector3(), q = new THREE.Quaternion(), down = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const radius of [sleeveRadius, bareRadius])
      for (let bend = 0; bend <= 150; bend += 10) {
        const rig = new ArmRig();
        rig.set(joints(1, bend));
        const seg = 32, row = seg + 1;
        const l = new ArmLoft(SHOULDER_TOP, SLEEVE_END, 0.009, seg, radius, { cap0: true });
        l.update(rig);
        const pos = l.geo.attributes.position, uv = l.geo.attributes.uv;
        const rings = (pos.count - 2) / row;
        // every line down the arm keeps going down it, ring to ring
        let slowest = Infinity;
        for (let i = 0; i < rings - 1; i++)
          for (let j = 0; j < row; j++) {
            const k = i * row + j, s0 = -uv.getY(k), s1 = -uv.getY(k + row);
            rig.frame((s0 + s1) / 2, c, q);
            down.set(0, -1, 0).applyQuaternion(q);
            slowest = Math.min(slowest, b.fromBufferAttribute(pos, k + row).sub(a.fromBufferAttribute(pos, k)).dot(down) / (s1 - s0));
          }
        expect(slowest, `bent ${bend}°`).toBeGreaterThan(0);
      }
  });
});
