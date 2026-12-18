// The sun's shadow in two cascades, so shadows near you are sharp without a huge map:
// - the wide map (World.ts) covers the whole arena and stays put, about 2 cm a texel;
// - this fine map covers FINE_EXTENT metres round the player, about 6 mm a texel with a 4096 map,
//   so pebbles, grass tufts and spent casings cast shadows, and every shadow near you is crisper.
// The fine map belongs to a second directional light that adds no light: the shader patch in
// softShadows.ts reads the sun's shadow from it where it covers a point, and fades into the wide
// map over its outer edge.
//
// It follows the player, centred a little ahead of where they look, but moves only in steps of
// whole texels (in the light's own frame), so shadow edges don't crawl or shimmer as you move.
import * as THREE from 'three';
import { penumbraScale } from './softShadows';

/**
 * The layer of what casts the sun's shadow only in the fine map (pebbles, grass tufts, casings):
 * the wide map's texels (about 2 cm, blurred over a few) are as big as they are, so drawing them
 * there costs time and shows nothing. Things on it are on this layer only: the main camera (and
 * the scope's, which copies it) and the fine map draw it, the wide map doesn't.
 */
export const FINE_SHADOW_LAYER = 2;

/** Metres across the fine cascade. */
export const FINE_EXTENT = 24;
/** How far ahead of the eye, along the ground, its centre sits (metres): more of it is in view. */
const LEAD = FINE_EXTENT * 0.25;
/** The light's distance from the centre, and its depth range either side (metres). */
const DIST = 40, DEPTH = 39;

/**
 * Where the fine cascade's centre goes for an eye at `eye` looking along `forward`: a little ahead
 * of the eye on the ground, then moved to the nearest whole texel along the light frame's `right`
 * and `up` axes. Returns a new vector.
 */
export function cascadeCentre(eye: THREE.Vector3, forward: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, texel: number): THREE.Vector3 {
  const flat = new THREE.Vector3(forward.x, 0, forward.z);
  if (flat.lengthSq() > 1e-8) flat.normalize();
  const c = new THREE.Vector3(eye.x, 0, eye.z).addScaledVector(flat, LEAD);
  const u = c.dot(right), v = c.dot(up);
  return c.addScaledVector(right, Math.round(u / texel) * texel - u).addScaledVector(up, Math.round(v / texel) * texel - v);
}

/** The light frame's right and up axes for a light shining from `dir` (as three aims a shadow camera). */
export function lightAxes(dir: THREE.Vector3) {
  const m = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  return { right: new THREE.Vector3().setFromMatrixColumn(m, 0), up: new THREE.Vector3().setFromMatrixColumn(m, 1) };
}

export class ShadowCascade {
  /** Casts the fine map and adds no light. Add it to the scene after the sun (it must come second). */
  readonly light: THREE.DirectionalLight;
  private dir: THREE.Vector3;
  private axes: { right: THREE.Vector3; up: THREE.Vector3 };
  private texel: number;
  private forward = new THREE.Vector3();

  constructor(sunDir: THREE.Vector3, mapSize: number, layers: THREE.Layers) {
    this.dir = sunDir.clone().normalize();
    this.axes = lightAxes(this.dir);
    this.texel = FINE_EXTENT / mapSize;
    const light = new THREE.DirectionalLight(0xffffff, 0);
    light.castShadow = true;
    light.shadow.mapSize.set(mapSize, mapSize);
    const sc = light.shadow.camera;
    sc.left = sc.bottom = -FINE_EXTENT / 2;
    sc.right = sc.top = FINE_EXTENT / 2;
    sc.near = DIST - DEPTH;
    sc.far = DIST + DEPTH;
    sc.layers.mask = layers.mask; // the same as the sun's: your own body casts here too
    sc.layers.enable(FINE_SHADOW_LAYER); // and the small things, which only this map is sharp enough for
    sc.updateProjectionMatrix();
    light.shadow.radius = penumbraScale(sc, mapSize, 2);
    // Its biases are scaled to its own texels: the wide map's (a few centimetres) would lift the
    // ground's lookups clear of a pebble or a casing, and they'd cast nothing
    light.shadow.bias = -0.00004; // about 3 mm of its depth range
    light.shadow.normalBias = 0.006;
    this.light = light;
  }

  /** Moves the fine map round `camera` (call before each render). */
  update(camera: THREE.Camera) {
    camera.getWorldDirection(this.forward);
    const c = cascadeCentre(camera.position, this.forward, this.axes.right, this.axes.up, this.texel);
    this.light.target.position.copy(c);
    this.light.position.copy(c).addScaledVector(this.dir, DIST);
    this.light.target.updateMatrixWorld();
    this.light.updateMatrixWorld();
  }
}
