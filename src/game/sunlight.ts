// How much sunlight reaches a point, tested against the level's boxes: the same geometry that
// casts the rendered shadows, so the answer matches what the player sees on the ground.
// Used to shade the first-person gun and hands, which are drawn in their own scene and so can't
// receive the world's shadow map.
import * as THREE from 'three';
import { MAP_BOXES } from '../../shared/map';
import type { Vec3 } from '../../shared/math';
import { rayBlocked } from '../../shared/physics';
import { SUN_ANGLE_DEG } from './softShadows';
import { SUN_DIR } from './World';

const REACH = 150; // metres towards the sun worth testing (well past the arena walls)

// Directions to the sun's centre and to four points around its disc (at 70% of its apparent
// radius), so a point at a shadow's edge is partly lit, as in the rendered soft shadow
const SUN_RAYS: Vec3[] = (() => {
  const d = SUN_DIR.clone().normalize();
  const u = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
  const v = new THREE.Vector3().crossVectors(u, d);
  const r = Math.tan(THREE.MathUtils.degToRad(SUN_ANGLE_DEG / 2)) * 0.7;
  const rays: Vec3[] = [[d.x, d.y, d.z]];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const s = d.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r).normalize();
    rays.push([s.x, s.y, s.z]);
  }
  return rays;
})();

const origin: Vec3 = [0, 0, 0]; // reused by every test

/** The share of the sun reaching `points`, averaged: 0 = all in shadow, 1 = all in full sun. */
export function sunVisibility(points: readonly THREE.Vector3[]): number {
  if (points.length === 0) return 1;
  let lit = 0;
  const o = origin;
  for (const p of points) {
    o[0] = p.x; o[1] = p.y; o[2] = p.z;
    for (const dir of SUN_RAYS) if (!rayBlocked(o, dir, REACH, MAP_BOXES)) lit++;
  }
  return lit / (points.length * SUN_RAYS.length);
}
