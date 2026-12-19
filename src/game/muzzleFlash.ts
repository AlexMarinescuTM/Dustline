// The luminous gas at the muzzle, and the light it throws on the gun and the level.
import * as THREE from 'three';
import type { WeaponId } from '../../shared/constants';
import { markBright } from './postFx';

// Bounds in metres, then relative light output. The visible gas occupies part of the box.
// The BR-7's slotted flash hider keeps its bloom narrower than the 870's open muzzle.
const FLASH: Record<WeaponId, { length: number; width: number; power: number }> = {
  rifle:   { length: 0.45, width: 0.21, power: 1 },
  pistol:  { length: 0.24, width: 0.17, power: 0.66 },
  sniper:  { length: 0.62, width: 0.31, power: 1.45 },
  mp5:     { length: 0.29, width: 0.15, power: 0.57 },
  shotgun: { length: 0.5, width: 0.36, power: 1.25 },
};

// A real flash can be shorter than a frame. Keep the ignition for one render, then let
// the last gas cool over 30 ms. Both light sources follow the same exposure as the flame.
export const FLASH_LIFE = 0.03;
class FlashPulse {
  phase = 1;
  private fresh = false;
  private peak = 0;

  fire(peak: number) {
    this.phase = 0;
    this.fresh = true;
    this.peak = peak;
    return peak;
  }

  update(dt: number) {
    if (!this.fresh) this.phase = Math.min(1, this.phase + dt / FLASH_LIFE);
    this.fresh = false;
    return this.peak * (1 - this.phase) ** 2;
  }
}

const bounds = new THREE.BoxGeometry().translate(0, 0, -0.5);

// One repeating volume, shared by every gun. Hardware interpolation gives smooth noise
// on all three axes. Each shot starts in a different part of it.
function noiseVolume() {
  const size = 32;
  const data = new Uint8Array(size ** 3 * 4);
  let seed = 7241;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const texture = new THREE.Data3DTexture(data, size, size, size);
  texture.format = THREE.RGBAFormat;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
const noise = noiseVolume();

function flameMaterial() {
  return markBright(new THREE.ShaderMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      field: { value: noise },
      offset: { value: new THREE.Vector3() },
      phase: { value: 0 },
      flare: { value: 1 },
    },
    vertexShader: `
      varying vec3 entry;
      varying vec3 ray;
      void main() {
        // Unit cube, with the bore at (0,0,0) and the tip at z=1.
        entry = vec3(position.xy, -position.z);
        vec3 eye = inverse(modelViewMatrix)[3].xyz;
        ray = entry - vec3(eye.xy, -eye.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform highp sampler3D field;
      uniform vec3 offset;
      uniform float phase, flare;
      varying vec3 entry;
      varying vec3 ray;

      void main() {
        // Integrate emission from the front face to the exit plane. No crossed cards
        // edge-on or rotating towards the camera when seen down the sights.
        vec3 dir = normalize(ray);
        vec3 edge = entry - vec3(0.0, 0.0, 0.5);
        vec3 t = (0.5 - sign(dir) * edge) / max(abs(dir), vec3(0.00001));
        float stepSize = min(t.x, min(t.y, t.z)) / 16.0;
        vec3 p = entry + dir * (0.5 * stepSize);
        float radiance = 0.0;
        for (int i = 0; i < 16; i++, p += dir * stepSize) {
          // A narrow primary jet, then an irregular secondary flare as the gas
          // mixes with air. Advect the turbulent boundary away from the muzzle.
          float z = p.z;
          vec3 q = vec3(p.xy, z - phase * 0.32) * vec3(0.18, 0.18, 0.13) + offset;
          vec4 n = texture(field, q) - 0.5;
          vec4 eddy = texture(field, q * vec3(6.7, 6.7, 4.3) + n.xyz * 0.13) - 0.5;
          float r = length(p.xy + (n.xy + eddy.xy * 0.32) * min(0.34, z * 0.8));
          float jet = 1.0 - smoothstep(0.0, 0.054 + z * (0.25 + eddy.y * 0.22), length(p.xy + n.xy * 0.035));
          jet *= 1.0 - smoothstep(0.06, 0.34, z + n.w * 0.09 + phase * 0.35);
          float axial = (z - 0.43 - phase * 0.19) * 0.65;
          float d = length(vec2(r, axial)) - 0.17 + n.z * 0.29 + eddy.z * 0.16;
          float cloud = 1.0 - smoothstep(-0.075, 0.05, d);
          cloud *= smoothstep(0.07, 0.29, z) * (1.0 - smoothstep(0.72, 1.0, z));
          cloud *= 1.0 - smoothstep(0.4, 0.5, length(p.xy));
          radiance += jet * 1.85 + flare * cloud * max(0.0, 0.72 + n.w + eddy.w);
        }
        radiance *= stepSize * 6.0;
        // An incandescent centre through amber to faint red filaments. Let the
        // game's bloom pass spread only the hottest light beyond the flame.
        float fade = 1.0 - phase;
        float h = radiance * fade;
        vec3 outgoingLight = vec3(1.0, 0.073 + 0.49*h, 0.008 + 0.235*h*h);
        outgoingLight = min(outgoingLight, vec3(1.0));
        vec4 diffuseColor = vec4(1.0, 1.0, 1.0, min(1.0, h * 1.3) * fade);
        #include <opaque_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
}

/** Attached to an existing muzzle, firing along its local -Z axis. */
export class MuzzleFlash {
  readonly group = new THREE.Group();
  private flame = new THREE.Mesh(bounds, flameMaterial());
  private jets: THREE.Mesh[] = [];
  private pulse = new FlashPulse();

  constructor() {
    this.flame.renderOrder = 3;
    this.group.add(this.flame);
    this.group.visible = false;
  }

  fire(weapon: WeaponId) {
    const profile = FLASH[weapon];
    const burst = Math.random();
    const length = profile.length * (0.7 + 0.46 * burst);
    const width = profile.width * (0.82 + Math.random() * 0.35);
    this.flame.scale.set(width, width, length);
    this.flame.rotation.z = Math.random() * Math.PI * 2;
    const u = this.flame.material.uniforms;
    u.offset.value.random();
    u.flare.value = 0.28 + burst * 0.98;
    u.phase.value = 0;

    // The AWM brake vents to either side, centred 36 mm behind the bore exit.
    if (weapon === 'sniper' && !this.jets.length) {
      for (const side of [-1, 1]) {
        const jet = new THREE.Mesh(bounds, this.flame.material);
        jet.renderOrder = 3;
        jet.position.set(side * 0.013, 0, 0.036);
        jet.rotation.y = -side * Math.PI / 2;
        this.jets.push(jet);
        this.group.add(jet);
      }
    }
    for (const jet of this.jets) {
      jet.visible = weapon === 'sniper';
      jet.scale.set(width * 0.55, width * 0.47, length * (0.32 + Math.random() * 0.13));
    }
    this.group.scale.setScalar(1);
    this.group.visible = true;
    return this.pulse.fire(profile.power * (0.68 + burst * 0.55));
  }

  hide() {
    this.group.visible = false;
  }

  update(dt: number) {
    if (!this.group.visible) return 0;
    const light = this.pulse.update(dt);
    const phase = this.pulse.phase;
    this.group.visible = phase < 1;
    this.flame.material.uniforms.phase.value = phase;
    this.group.scale.set(1 + phase * 0.32, 1 + phase * 0.32, 1 + phase * 0.16);
    return light;
  }

  dispose() {
    this.flame.material.dispose();
  }
}

const LIGHT_RANGE = 10; // metres the flash lights and casts shadows
const LIGHT_DECAY = 1.6;
// A grenade blast's flash: brighter and wider, and without shadows
const BLAST_LIGHT = 90; // its peak brightness
const BLAST_LIFE = 0.28; // seconds for it to die away
const BLAST_RANGE = 30;
const BLAST_DECAY = 2;
const BLAST_COLOR = new THREE.Color(0xffa860);

/** How much of a point light's brightness reaches `d` metres away (three.js's falloff for its lights). */
function reach(d: number, range: number, decay: number): number {
  const edge = Math.min(1, Math.max(0, 1 - (d / range) ** 4));
  return (edge * edge) / Math.max(d ** decay, 0.01);
}

function whitePixel() {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

/**
 * The flash of light from a shot, and from a grenade blast. It casts shadows, but its shadow map is
 * only redrawn while a shot lights it, so it costs nothing between shots. The light stays in the
 * scene even when dark, so turning it on never recompiles shaders. One light does both, so the
 * level's shaders work out one point light instead of two on every pixel; when a shot and a blast
 * are lit at once, it shows the one that lights the spot you're at more.
 */
export class MuzzleLight {
  readonly light = new THREE.PointLight(0xffa858, 0, LIGHT_RANGE, LIGHT_DECAY);
  private shot = new FlashPulse();
  private at = new THREE.Vector3(); // the last shot's light: where, and its colour
  private colour = new THREE.Color();
  private blastAt = new THREE.Vector3();
  private blastT = 0;
  private showing: 'shot' | 'blast' = 'shot';
  private warmFrames = 0;
  /**
   * Two invisible stand-ins, one with a texture and one without, drawn into the shadow maps (this
   * light's and the sun's) during a warm-up. three.js gives its shared shadow material each caster's
   * texture but only switches shader when the kind of mesh changes, so which of its two shaders gets
   * compiled first is down to drawing order: the untextured one, which soldiers need, used to wait
   * for a shot near one. Each stand-in makes it pick again, so both compile while the match loads.
   * A millimetre across, they cast while it's dark and draw nothing on screen.
   */
  private probes = [null, whitePixel()].map((map) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.001, 0.001, 0.001), new THREE.MeshBasicMaterial({ map, colorWrite: false, depthWrite: false }));
    m.castShadow = true;
    m.frustumCulled = false; // drawn into every shadow map wherever it is
    m.visible = false;
    m.onBeforeShadow = (_r, _o, _c, _s, _g, shadowMaterial) => {
      shadowMaterial.needsUpdate = true;
    };
    return m;
  });

  constructor(scene: THREE.Scene) {
    scene.add(...this.probes);
    const l = this.light;
    l.castShadow = true;
    l.shadow.mapSize.set(512, 512);
    l.shadow.camera.near = 0.2; // leaves out the gun itself
    this.setRange(LIGHT_RANGE);
    l.shadow.bias = -0.004;
    l.shadow.radius = 2;
    l.shadow.autoUpdate = false;
    scene.add(l);
  }

  /** `at`: the muzzle; `dir`: the way the gun fires. The light sits in the fireball just ahead. */
  flash(at: THREE.Vector3, dir: THREE.Vector3, strength = 1) {
    if (this.warmFrames > 0) this.endWarmUp();
    this.at.copy(at).addScaledVector(dir, 0.3);
    this.shot.fire(4 * strength);
    this.colour.setHSL(0.07 + Math.random() * 0.02, 1, 0.62);
  }

  /** A grenade went off at `at` (its centre): the light flares just above it. */
  blast(at: readonly [number, number, number]) {
    if (this.warmFrames > 0) this.endWarmUp();
    this.blastAt.set(at[0], at[1] + 0.6, at[2]);
    this.blastT = BLAST_LIFE;
  }

  /**
   * Draws the shadow map once with the light still dark, reaching `range` metres around `at`: the
   * shaders for the shadows of what's there are compiled now instead of at the first shot near it.
   * Skipped while a shot is lit (its own shadow is being drawn then), or a blast.
   */
  warmUp(at: THREE.Vector3, range = LIGHT_RANGE) {
    if (this.shot.phase < 1 || this.blastT > 0) return;
    this.show('shot');
    this.light.position.copy(at);
    for (const p of this.probes) {
      p.position.copy(at);
      p.visible = true;
    }
    this.setRange(range);
    this.light.shadow.needsUpdate = true;
    this.warmFrames = 2; // this frame's update, the render, then back to normal at the next update
  }

  private endWarmUp() {
    this.warmFrames = 0;
    for (const p of this.probes) p.visible = false;
    if (this.showing === 'shot') this.setRange(LIGHT_RANGE);
  }

  /** Sets the light up as a shot's flash (with its shadow) or a blast's (wider, falling off faster, no shadow). */
  private show(what: 'shot' | 'blast') {
    if (this.showing === what) return;
    this.showing = what;
    const l = this.light;
    if (what === 'blast') {
      l.color.copy(BLAST_COLOR);
      l.distance = BLAST_RANGE;
      l.decay = BLAST_DECAY;
      l.shadow.intensity = 0; // its map stays as the last shot left it, and unused
    } else {
      this.setRange(LIGHT_RANGE);
      l.decay = LIGHT_DECAY;
      l.shadow.intensity = 1;
    }
  }

  private setRange(r: number) {
    this.light.distance = r;
    const cam = this.light.shadow.camera;
    cam.far = r;
    cam.updateProjectionMatrix(); // three only does this itself when the light's distance changes it
  }

  /** `eye`: where you are (when a shot and a blast are lit at once, it picks the one brighter there). */
  update(dt: number, eye: THREE.Vector3) {
    if (this.warmFrames > 0 && --this.warmFrames === 0) this.endWarmUp();
    const shot = this.shot.update(dt);
    this.blastT = Math.max(0, this.blastT - dt);
    const b = this.blastT / BLAST_LIFE;
    const blast = BLAST_LIGHT * b * b * b;
    const l = this.light;
    if (blast > 0 && (shot === 0 || blast * reach(eye.distanceTo(this.blastAt), BLAST_RANGE, BLAST_DECAY) > shot * reach(eye.distanceTo(this.at), LIGHT_RANGE, LIGHT_DECAY))) {
      this.show('blast');
      l.position.copy(this.blastAt);
      l.intensity = blast;
      return;
    }
    this.show('shot');
    l.intensity = shot;
    if (shot > 0) {
      // (Dark, it is left where it is: a warm-up may have moved it)
      l.position.copy(this.at);
      l.color.copy(this.colour);
      l.shadow.needsUpdate = true;
    }
  }
}
