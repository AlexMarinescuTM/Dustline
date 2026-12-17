// Muzzle flashes: the visible flame (first-person guns and other soldiers) and the flash of
// light it throws on the level, with shadows.
import * as THREE from 'three';
import { markBright, unmark } from './postFx';

const STAR_VARIANTS = 4;
const PLUME_VARIANTS = 4;

/** Canvas-drawn flame textures, shared by every flash. Made on first use. */
let shared: { stars: THREE.Texture[]; plumes: THREE.Texture[]; star: THREE.BufferGeometry; plume: THREE.BufferGeometry } | null = null;

function canvasTexture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The flash seen from the front: a white-hot core with uneven spikes. */
function starTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.translate(64, 64);
  g.globalCompositeOperation = 'lighter';
  const spikes = 4 + Math.floor(Math.random() * 3);
  for (let i = 0; i < spikes; i++) {
    g.save();
    g.rotate((i / spikes) * Math.PI * 2 + (Math.random() - 0.5) * 0.6);
    const len = 34 + Math.random() * 26;
    const w = 4 + Math.random() * 5;
    const grd = g.createLinearGradient(0, 0, 0, -len);
    grd.addColorStop(0, 'rgba(255,236,190,0.95)');
    grd.addColorStop(0.35, 'rgba(255,170,70,0.6)');
    grd.addColorStop(1, 'rgba(255,110,30,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(-w, 0);
    g.quadraticCurveTo(-w * 0.4, -len * 0.5, 0, -len);
    g.quadraticCurveTo(w * 0.4, -len * 0.5, w, 0);
    g.fill();
    g.restore();
  }
  // glowing gas around the core, then the core itself
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 40);
  glow.addColorStop(0, 'rgba(255,190,100,0.55)');
  glow.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = glow;
  g.fillRect(-64, -64, 128, 128);
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 14);
  core.addColorStop(0, 'rgba(255,255,245,1)');
  core.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = core;
  g.fillRect(-64, -64, 128, 128);
  return canvasTexture(c);
}

/**
 * The flash seen from the side: burning gas pushed out of the barrel, bright at the muzzle
 * (the left edge), with the bulge a little way out where it meets the air.
 */
function plumeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'lighter';
  const blob = (x: number, y: number, rx: number, ry: number, a: number, hot: boolean) => {
    g.save();
    g.translate(x, y);
    g.scale(rx / ry, 1);
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, ry);
    grd.addColorStop(0, hot ? `rgba(255,245,215,${a})` : `rgba(255,185,90,${a})`);
    grd.addColorStop(0.5, `rgba(255,140,50,${a * 0.45})`);
    grd.addColorStop(1, 'rgba(255,100,30,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(0, 0, ry, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  blob(18, 32, 26, 13, 0.9, true); // right at the muzzle
  const bulge = 70 + Math.random() * 40;
  blob(bulge, 32 + (Math.random() - 0.5) * 6, 46 + Math.random() * 20, 18 + Math.random() * 8, 0.75, true);
  for (let i = 0; i < 5; i++) {
    const x = 40 + Math.random() * 170;
    blob(x, 32 + (Math.random() - 0.5) * 14, 14 + Math.random() * 22, 6 + Math.random() * 7, 0.35 * (1 - x / 280), false);
  }
  // fade out towards the far end
  g.globalCompositeOperation = 'destination-in';
  const fade = g.createLinearGradient(0, 0, 256, 0);
  fade.addColorStop(0, 'rgba(0,0,0,1)');
  fade.addColorStop(0.55, 'rgba(0,0,0,0.85)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 64);
  return canvasTexture(c);
}

function getShared() {
  if (shared) return shared;
  // The plume: two crossed planes along the barrel, starting at the muzzle and pointing at -z
  const a = new THREE.PlaneGeometry(1, 0.42).translate(0.5, 0, 0).rotateY(Math.PI / 2);
  const b = a.clone().rotateZ(Math.PI / 2);
  const plume = new THREE.BufferGeometry();
  const pa = a.attributes.position.array as Float32Array, pb = b.attributes.position.array as Float32Array;
  plume.setAttribute('position', new THREE.Float32BufferAttribute([...pa, ...pb], 3));
  const ua = a.attributes.uv.array as Float32Array;
  plume.setAttribute('uv', new THREE.Float32BufferAttribute([...ua, ...ua], 2));
  const ia = [...(a.index!.array as Uint16Array)];
  plume.setIndex([...ia, ...ia.map((i) => i + 4)]);
  a.dispose();
  b.dispose();
  shared = {
    stars: Array.from({ length: STAR_VARIANTS }, starTexture),
    plumes: Array.from({ length: PLUME_VARIANTS }, plumeTexture),
    star: new THREE.PlaneGeometry(1, 1),
    plume,
  };
  return shared;
}

const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/**
 * A muzzle flash to attach at a muzzle (firing along its -z). Each shot picks another flame
 * shape, size and spin, and it burns out over about three frames.
 */
export class MuzzleFlash {
  readonly group = new THREE.Group();
  private star: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private plume: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private t = 0;
  private life = 0.05;

  /** `size`: the flash's length in metres (it varies a little shot to shot). */
  constructor(private size: number) {
    const s = getShared();
    // Each starts with a texture (fire() swaps it), so the shader compiled while the match loads
    // is the one a shot uses; without one, the first shot compiled another and stalled a frame
    const mat = (map: THREE.Texture) =>
      markBright(new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
        fog: false,
      }));
    this.star = new THREE.Mesh(s.star, mat(s.stars[0]));
    this.plume = new THREE.Mesh(s.plume, mat(s.plumes[0]));
    this.star.renderOrder = this.plume.renderOrder = 3;
    this.group.add(this.plume, this.star);
    this.group.visible = false;
  }

  fire() {
    const s = getShared();
    this.star.material.map = pick(s.stars);
    this.plume.material.map = pick(s.plumes);
    const k = 0.75 + Math.random() * 0.5;
    this.star.scale.setScalar(this.size * 0.75 * k);
    this.star.rotation.z = Math.random() * Math.PI * 2;
    const w = this.size * (0.8 + Math.random() * 0.4);
    this.plume.scale.set(w, w, this.size * k);
    this.plume.rotation.z = Math.random() * Math.PI;
    this.life = 0.04 + Math.random() * 0.02;
    this.t = this.life;
    this.update(0);
  }

  hide() {
    this.t = 0;
    this.group.visible = false;
  }

  update(dt: number) {
    this.t -= dt;
    const on = this.t > 0;
    this.group.visible = on;
    if (!on) return;
    // Bright at once, then fading as the gas burns out and spreads a little
    const f = this.t / this.life;
    this.star.material.opacity = Math.min(1, f * 1.6);
    this.plume.material.opacity = Math.min(1, f * 1.4);
    this.group.scale.setScalar(1 + (1 - f) * 0.25);
  }

  /** Frees the materials (the textures and shapes are shared and stay). */
  /** `keepShaders`: the materials are left alone, so their shaders stay (Soldier.dispose). */
  dispose(keepShaders = false) {
    unmark(this.star.material);
    unmark(this.plume.material);
    if (keepShaders) return;
    this.star.material.dispose();
    this.plume.material.dispose();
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
  private peak = 0;
  private t = 0;
  private at = new THREE.Vector3(); // the last shot's light: where, and its colour
  private colour = new THREE.Color();
  private blastAt = new THREE.Vector3();
  private blastT = 0;
  private showing: 'shot' | 'blast' = 'shot';
  private warmFrames = 0;
  private static readonly LIFE = 0.06;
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
    this.peak = (4 + Math.random() * 2) * strength;
    this.t = MuzzleLight.LIFE;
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
    if (this.t > 0 || this.blastT > 0) return;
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
    this.t = Math.max(0, this.t - dt);
    this.blastT = Math.max(0, this.blastT - dt);
    const f = this.t / MuzzleLight.LIFE;
    const shot = this.peak * f * f;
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
