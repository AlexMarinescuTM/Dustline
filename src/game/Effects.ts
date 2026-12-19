// Bullet tracers, impact particles, blood, grenade blasts, and bullet-hole, blood and scorch decals.
import * as THREE from 'three';
import { MAP_BOXES, type Box } from '../../shared/map';
import type { Vec3 } from '../../shared/math';
import { raycastWorld } from '../../shared/physics';
import { bloodDripTexture, bloodSplatTexture, bulletHoleTexture, scorchTexture } from './textures';
import { boxAt, type Surface } from './surfaces';
import { Debris } from './debris';
import { WISPS } from './barrelHeat';

const TRACER_SPEED = 380;
const TRACER_LENGTH = 4;

/** How far behind a hit soldier blood can land on a wall or crate (m): body hit, headshot. */
const SPLAT_REACH_BODY = 2;
const SPLAT_REACH_HEAD = 3;
/** How fast the spray reaches a wall behind (m/s), so its splatter shows when the blood gets there. */
const SPRAY_SPEED = 6;
const DECAL_MAX = 120; // bullet holes kept, oldest reused first
/** Blood splatters on walls and floors: how many at once, how long they stay, how long they fade (s). */
const SPLAT_MAX = 64;
const SPLAT_LIFE = 30;
const SPLAT_FADE = 5;
const SPLAT_OPACITY = 0.95;
/** How far the drawn blood reaches from a splatter's centre, as a fraction of its size. */
const SPLAT_RADIUS = 0.45;
/**
 * Fresh blood is glossy and dark red. Over DRY_TIME seconds it darkens to a dull brown (its colour
 * times DRY_TINT), and its gloss goes over DULL_TIME seconds.
 */
const DRY_TIME = 20;
const DRY_TINT = new THREE.Color(0.5, 0.36, 0.32);
const DULL_TIME = 12;
const WET_ROUGHNESS = 0.38;
const DRY_ROUGHNESS = 0.85;
/** How much of the sky the blood reflects: wet blood shines, but a full sky reflection turns it purple. */
const BLOOD_ENV = 0.45;
/** Blood hitting a surface at a shallow angle smears along its path, up to this long for its width. */
const MAX_STRETCH = 2.2;
/** A pool on the floor spreads from this share of its size to all of it over POOL_SPREAD seconds. */
const POOL_START = 0.75;
const POOL_SPREAD = 1.2;
/** Drips running down from a wall splatter: at most this many, slowing as they go (time constant, s). */
const DRIPS_MAX = 3;
const DRIP_SLOW = 1.3;
// Grenade blasts (their flash of light is MuzzleLight's: muzzleFlash.ts)
const SCORCH_SIZE = 2.6; // how wide a blast's scorch mark is (m)
const SCORCH_MAX = 8;
const SCORCH_LIFE = 45;
const SCORCH_FADE = 10;
/** How far a blast's dust and smoke are moved from their colour towards grey (0: not at all, 1: fully grey). */
const SMOKE_GREY = 0.25;

const UP = new THREE.Vector3(0, 1, 0);

/** Moves `c` the share `k` of the way to the grey of the same brightness (takes out that much of its colour). */
function towardsGrey(c: THREE.Color, k: number) {
  const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  return c.setRGB(c.r + (l - c.r) * k, c.g + (l - c.g) * k, c.b + (l - c.b) * k);
}
type Range = readonly [number, number];
const rand = ([lo, hi]: Range) => lo + Math.random() * (hi - lo);

/**
 * What a bullet throws up from each kind of surface (surfaces.ts): sparks off hard surfaces only,
 * a puff of dust in the surface's colour, and chips or grains that fall (wood splinters, sand).
 */
/**
 * What a bullet throws off each surface: sparks, puffs of dust (they drift up, like smoke), and
 * chips that fall, in the surface's colour. Metal gives no dust at all: a bullet on steel throws
 * sparks that glance off (Effects.impact), a flash, and a few flakes of paint and rust.
 */
export const IMPACT_LOOK: Record<Surface, { sparks: number; dust: number; color: [number, number, number]; puff: number; chips: number }> = {
  metal: { sparks: 14, dust: 0, color: [0.36, 0.31, 0.27], puff: 0, chips: 3 },
  stone: { sparks: 5, dust: 5, color: [0.62, 0.6, 0.56], puff: 0.18, chips: 3 },
  masonry: { sparks: 3, dust: 6, color: [0.66, 0.61, 0.52], puff: 0.2, chips: 4 },
  wood: { sparks: 0, dust: 3, color: [0.5, 0.37, 0.22], puff: 0.15, chips: 7 },
  sand: { sparks: 0, dust: 8, color: [0.78, 0.66, 0.47], puff: 0.26, chips: 6 },
};

interface Drip {
  mesh: THREE.Mesh;
  len: number; // how far it runs in the end (m)
  delay: number; // seconds after the splatter lands before it starts to run
}

interface Splat {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  born: number;
  width: number; // across the way the blood flew (m)
  length: number; // along it (m)
  pool: boolean; // on the floor: it spreads as it lands
  drips: Drip[]; // its drip meshes (made when first needed)
  dripCount: number; // how many of them this splatter uses
  dripMat: THREE.MeshStandardMaterial | null;
}

interface Tracer {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  dir: THREE.Vector3;
  length: number;
  traveled: number;
  own: boolean;
}

/**
 * Draw order of the see-through effects (renderOrder), lowest first. A blast's scorch mark is first
 * (SCORCH_ORDER), under everything else on a surface. Blood on surfaces (splatters, pools and
 * drips) keeps the default 0. Bullet holes come next, so a hole in the blood shows.
 * Things in the air (particles: smoke, dust, sparks, blood drops and mist; and tracers) come last,
 * so smoke in front of a hole or a splatter shades it. Without this, three.js sorts see-through
 * objects by how far away the centre of their bounding sphere is, and works that sphere out the
 * first time each one is drawn. At the start of a match the particle systems and the bullet holes
 * are still empty, so their centres stay at the world origin for good: that sort always tied and
 * the holes (made later) were drawn over the smoke, and a splatter nearer the camera than the map's
 * centre was drawn over the holes in it.
 */
/** A smoke sprite's puff fills less of its square than a disc does: puffs are drawn this much larger to look as big. */
const PUFF_SIZE = 1.5;

const SCORCH_ORDER = -1;
const HOLE_ORDER = 1;
const AIR_ORDER = 2;

/**
 * How a particle is drawn:
 * - `disc`: a round dot with a soft rim (sparks, chips, grit, blood drops);
 * - `soft`: a round glow fading from the centre (blood mist);
 * - `puff`: a ragged puff of smoke or dust from the smoke atlas (smokeAtlas): one of four shapes,
 *   each particle turned its own way and turning slowly, lighter on top than underneath. It fades
 *   in quickly and thins out slowly, and billows out fast at first, then slows.
 */
export type ParticleLook = 'disc' | 'soft' | 'puff';

/** Puffs per side in the smoke atlas. */
const ATLAS = 2;
let atlas: THREE.Texture | null = null;

/**
 * The smoke atlas's alpha (exported for its tests): four ragged puffs of smoke, side by side in a
 * square, worked out per pixel. Each is fractal noise, warped by more noise so it swirls into tendrils, kept where it
 * is dense enough and thinned towards the puff's edge, so the outline is wispy and uneven and the
 * inside patchy. It fades out well before the edge of its cell, so a turned puff shows no corner.
 * smokeAtlas makes it the texture, white with this alpha, once.
 */
export function smokeAtlasAlpha(cell = 128): Uint8ClampedArray {
  const size = cell * ATLAS;
  const alpha = new Uint8ClampedArray(size * size);
  // Value noise on a 64 x 64 lattice that wraps, smoothly interpolated, and its fractal sum
  const lattice = new Float32Array(64 * 64);
  let seed = 11;
  for (let i = 0; i < lattice.length; i++) lattice[i] = (seed = (seed * 16807) % 2147483647) / 2147483647;
  const at = (x: number, y: number) => lattice[(y & 63) * 64 + (x & 63)];
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * u;
    const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * u;
    return a + (b - a) * v;
  };
  const fbm = (x: number, y: number) => {
    let sum = 0, amp = 0.5;
    for (let o = 0; o < 5; o++) {
      sum += amp * noise(x, y);
      x = x * 2.03 + 17.1;
      y = y * 2.03 + 9.7;
      amp *= 0.5;
    }
    return sum;
  };
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let k = 0; k < ATLAS * ATLAS; k++) {
    const ox = (k % ATLAS) * cell, oy = Math.floor(k / ATLAS) * cell;
    const sx = k * 13.7, sy = k * 7.3; // each puff from its own part of the noise
    for (let py = 0; py < cell; py++) {
      for (let px = 0; px < cell; px++) {
        const u = (px + 0.5) / cell * 2 - 1, v = (py + 0.5) / cell * 2 - 1; // -1..1 across the cell
        const rad = Math.hypot(u, v);
        // Warped: the noise looked up at a point pushed about by more noise
        const wx = fbm(u * 1.6 + sx, v * 1.6 + sy), wy = fbm(u * 1.6 + sx + 5.2, v * 1.6 + sy + 1.3);
        const n = fbm(u * 2.2 + wx * 1.8 + sx, v * 2.2 + wy * 1.8 + sy);
        const density = n * 1.35 - rad * 0.95 + 0.05;
        let a = smooth(0.02, 0.42, density) * (1 - smooth(0.72, 0.94, rad));
        a *= 0.55 + 0.45 * fbm(u * 5 + sx + 3.1, v * 5 + sy + 8.4); // patchy inside
        alpha[(oy + py) * size + ox + px] = Math.round(Math.min(1, a) * 255);
      }
    }
  }
  return alpha;
}

function smokeAtlas() {
  if (atlas) return atlas;
  const alpha = smokeAtlasAlpha();
  const size = Math.sqrt(alpha.length);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < alpha.length; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = alpha[i];
  }
  g.putImageData(img, 0, 0);
  atlas = new THREE.CanvasTexture(c);
  return atlas;
}

/** GPU particles with per-particle colour, alpha and size (exported for its tests). */
export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private alpha: Float32Array;
  private size: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private baseSize: Float32Array;
  private grow: Float32Array;
  private gravity: Float32Array;
  private opacity: Float32Array;
  private turn: Float32Array; // puffs: how far each is turned now (radians), and how fast it turns
  private spin: Float32Array;
  private shape: Float32Array; // puffs: which of the atlas's shapes
  private next = 0;
  private used = 0; // slots filled so far: the rest are empty, so they are neither stepped nor drawn
  private awake = false; // something may be alive (or its last frame's zeros still need sending)
  private newColours = false; // emitted since the last upload: colours only change then
  readonly material: THREE.ShaderMaterial;

  /**
   * `minSize`: a particle is never drawn smaller than one of this size 1 m away (0 = no limit).
   * `look`: how each is drawn (ParticleLook).
   */
  constructor(private cap: number, additive: boolean, minSize = 0, private look: ParticleLook = 'disc') {
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.alpha = new Float32Array(cap);
    this.size = new Float32Array(cap);
    this.vel = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.maxLife = new Float32Array(cap).fill(1);
    this.baseSize = new Float32Array(cap);
    this.grow = new Float32Array(cap);
    this.gravity = new Float32Array(cap);
    this.opacity = new Float32Array(cap);
    this.turn = new Float32Array(cap);
    this.spin = new Float32Array(cap);
    this.shape = new Float32Array(cap);
    const puff = look === 'puff';
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    if (puff) {
      g.setAttribute('turn', new THREE.BufferAttribute(this.turn, 1).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('shape', new THREE.BufferAttribute(this.shape, 1).setUsage(THREE.DynamicDrawUsage));
    }
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 }, uMinSize: { value: minSize }, uEdge: { value: look === 'soft' ? 0 : 0.25 }, uMap: { value: puff ? smokeAtlas() : null } },
      defines: puff ? { PUFF: '', ATLAS: ATLAS.toFixed(1) } : {},
      vertexShader: /* glsl */ `
        attribute float alpha;
        attribute float size;
        attribute vec3 color;
        uniform float uScale;
        uniform float uMinSize;
        varying float vAlpha;
        varying vec3 vColor;
        #ifdef PUFF
          attribute float turn;
          attribute float shape;
          varying vec2 vTurn; // cos and sin
          varying vec2 vCell; // the shape's corner in the atlas
        #endif
        void main() {
          vAlpha = alpha;
          vColor = color;
          #ifdef PUFF
            vTurn = vec2(cos(turn), sin(turn));
            vCell = vec2(mod(shape, ATLAS), floor(shape / ATLAS)) / ATLAS;
          #endif
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(size * uScale / max(0.1, -mv.z), uMinSize * uScale);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uEdge;
        varying float vAlpha;
        varying vec3 vColor;
        #ifdef PUFF
          uniform sampler2D uMap;
          varying vec2 vTurn;
          varying vec2 vCell;
        #endif
        void main() {
          #ifdef PUFF
            // The puff's shape, turned; lit from above (the sprite's top is lighter)
            vec2 q = gl_PointCoord - 0.5;
            vec2 uv = vec2(vTurn.x * q.x - vTurn.y * q.y, vTurn.y * q.x + vTurn.x * q.y) + 0.5;
            float a = vAlpha * texture2D(uMap, vCell + clamp(uv, 0.0, 1.0) / ATLAS).a;
            if (a < 0.01) discard;
            gl_FragColor = vec4(vColor * mix(1.12, 0.82, gl_PointCoord.y), a);
          #else
            float d = length(gl_PointCoord - 0.5);
            float a = vAlpha * (1.0 - smoothstep(uEdge, 0.5, d));
            if (a < 0.01) discard;
            gl_FragColor = vec4(vColor, a);
          #endif
          #include <colorspace_fragment>
        }`,
    });
    // Nothing to draw until the first emit (the draw is still made, so its shader is built with the rest)
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = AIR_ORDER;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, life: number, size: number, grow: number, gravity: number, opacity = 1) {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.life[i] = life;
    this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.grow[i] = grow;
    this.gravity[i] = gravity;
    this.opacity[i] = opacity;
    this.turn[i] = Math.random() * Math.PI * 2;
    this.spin[i] = (Math.random() - 0.5) * 1.2; // up to about a tenth of a turn a second
    this.shape[i] = Math.floor(Math.random() * ATLAS * ATLAS);
    this.used = Math.max(this.used, i + 1);
    this.awake = true;
    this.newColours = true;
  }

  /**
   * Steps the live particles and sends them to the GPU. With none alive (most of a quiet match) it
   * does nothing, and nothing is drawn: a dead particle has alpha 0, which the shader discards.
   */
  update(dt: number) {
    if (!this.awake) return;
    const n = this.used;
    const damp = Math.exp(-dt * 2);
    // Integrate the smoke's horizontal drag and vertical acceleration over the
    // whole frame. Low frame rates should give the same plume as high ones.
    const puff = this.look === 'puff';
    const drift = puff ? (1 - damp) / 2 : dt * damp;
    const fall = puff ? 0.5 * dt * dt : dt * dt;
    let alive = 0;
    let top = 0; // one past the last slot still alive
    for (let i = 0; i < n; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      if (this.life[i] > 0) {
        alive++;
        top = i + 1;
      }
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      this.pos[i * 3] += this.vel[i * 3] * drift;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt - this.gravity[i] * fall;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * drift;
      this.vel[i * 3 + 1] -= this.gravity[i] * dt;
      this.vel[i * 3] *= damp;
      this.vel[i * 3 + 2] *= damp;
      if (puff) {
        // In quickly, then thinning out slowly; billowing out fast at first, then slowing
        const rise = Math.min(1, t / 0.08);
        this.alpha[i] = rise * rise * (3 - 2 * rise) * Math.pow(1 - t, 1.4) * this.opacity[i];
        this.size[i] = this.baseSize[i] * (1 + this.grow[i] * (1 - (1 - t) * (1 - t)));
        this.turn[i] += this.spin[i] * dt;
      } else {
        this.alpha[i] = (1 - t) * this.opacity[i];
        this.size[i] = this.baseSize[i] * (1 + this.grow[i] * t);
      }
    }
    const g = this.points.geometry;
    send(g.attributes.position as THREE.BufferAttribute, n);
    if (this.newColours) send(g.attributes.color as THREE.BufferAttribute, n);
    if (this.look === 'puff') {
      send(g.attributes.turn as THREE.BufferAttribute, n);
      if (this.newColours) send(g.attributes.shape as THREE.BufferAttribute, n);
    }
    send(g.attributes.alpha as THREE.BufferAttribute, n);
    send(g.attributes.size as THREE.BufferAttribute, n);
    this.newColours = false;
    // All gone: this frame sends their zeros, and the frames after skip the work and the draw
    this.awake = alive > 0;
    g.setDrawRange(0, this.awake ? n : 0);
    // From the next frame only up to the last live slot is stepped, sent and drawn (the dead ones
    // after it have just been sent their zeros); with none alive the ring starts over at the front
    this.used = top;
    if (!this.awake) this.next = 0;
  }
}

/** Uploads the first `n` items of `attr` (the slots in use) next time it is drawn. */
function send(attr: THREE.BufferAttribute, n: number) {
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, n * attr.itemSize);
  attr.needsUpdate = true;
}

export class Effects {
  private tracers: Tracer[] = [];
  private tracerPool: THREE.Mesh[] = [];
  private tracerGeo = new THREE.BoxGeometry(0.025, 0.025, 1).translate(0, 0, 0.5);
  private tracerMat = new THREE.MeshBasicMaterial({
    color: 0xffd98a,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private sparks = new Particles(400, true);
  private dust = new Particles(500, false); // chips, splinters, grains and grit
  /** Puffs of dust and smoke from impacts and other soldiers' muzzles: ragged smoke sprites. */
  private puffs = new Particles(500, false, 0, 'puff');
  private smoke = new Particles(300, false, 0, 'puff'); // a blast's cloud
  /** Your own gun's smoke and the wisps from hot barrels (barrelHeat.ts): soft, and its own pool, so heavy fire can't take impact dust's slots. */
  private wisps = new Particles(400, false, 0, 'puff');
  private scorches: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; born: number }[] = [];
  private scorchIndex = 0;
  private scorchGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private scorchTextures = [1, 2, 3].map((seed) => scorchTexture(seed));
  /** Blood drops, and soft blood mist. Their own pools, so heavy gunfire can't cut a blood burst
   * short. They stay at least a few pixels wide, so hits still read at long range. */
  private gore = new Particles(600, false, 0.004);
  private goreMist = new Particles(300, false, 0.004, 'soft');
  private splats: Splat[] = [];
  private splatIndex = 0;
  /** Splatters waiting for the blood to get there. `dir`: the way the blood was flying. */
  private pendingSplats: { at: THREE.Vector3; normal: Vec3; size: number; due: number; dir: THREE.Vector3 }[] = [];
  private splatGeo = new THREE.PlaneGeometry(1, 1);
  private splatTextures = [1, 2, 3, 4].map((seed) => bloodSplatTexture(seed));
  private dripGeo = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0); // hangs down from its origin
  private dripTexture = bloodDripTexture();
  private basis = new THREE.Matrix4();
  private axisX = new THREE.Vector3();
  private axisY = new THREE.Vector3();
  private time = 0;
  private vel = new THREE.Vector3();
  private wispAt = new THREE.Vector3();
  /** Bullet holes: all of them in one draw call (instances), filled in order and then reused. */
  private decals = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.11, 0.11),
    new THREE.MeshBasicMaterial({
      map: bulletHoleTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    }),
    DECAL_MAX,
  );
  private decalIndex = 0;
  private place = new THREE.Object3D(); // works out each hole's matrix
  /** Spent casings and dropped magazines. */
  readonly debris: Debris;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private tmpColor = new THREE.Color();

  constructor(private scene: THREE.Scene) {
    scene.add(this.sparks.points, this.dust.points, this.puffs.points, this.smoke.points, this.wisps.points, this.gore.points, this.goreMist.points);
    this.decals.count = 0;
    this.decals.renderOrder = HOLE_ORDER;
    this.decals.frustumCulled = false; // holes are spread over the whole level; the bounds would go stale
    this.decals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.decals);
    // Hidden samples of what is otherwise made at the first shot or the first blood, so that
    // compiling the scene while the match loads (Engine) covers their shaders too
    const tracer = new THREE.Mesh(this.tracerGeo, this.tracerMat);
    tracer.frustumCulled = false;
    tracer.renderOrder = AIR_ORDER;
    tracer.visible = false;
    this.tracerPool.push(tracer);
    const blood = new THREE.Mesh(this.splatGeo, this.bloodMaterial(this.splatTextures[0]));
    blood.visible = false;
    scene.add(tracer, blood);
    this.scorchSlot(0); // the first blast's scorch mark (hidden until then)
    this.debris = new Debris(scene);
  }

  setPointScale(scale: number) {
    this.sparks.material.uniforms.uScale.value = scale;
    this.dust.material.uniforms.uScale.value = scale;
    this.puffs.material.uniforms.uScale.value = scale;
    this.smoke.material.uniforms.uScale.value = scale;
    this.wisps.material.uniforms.uScale.value = scale;
    this.gore.material.uniforms.uScale.value = scale;
    this.goreMist.material.uniforms.uScale.value = scale;
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, own = false) {
    const dir = to.clone().sub(from);
    const length = dir.length();
    if (length < 0.5) return;
    dir.divideScalar(length);
    let mesh = this.tracerPool.pop();
    if (!mesh) {
      if (this.tracers.length > 60) mesh = this.tracers.shift()!.mesh;
      else {
        mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
        mesh.frustumCulled = false;
        mesh.renderOrder = AIR_ORDER;
        this.scene.add(mesh);
      }
    }
    mesh.visible = false;
    this.tracers.push({ mesh, start: from.clone(), dir, length, traveled: 1.5, own });
  }

  /**
   * Bullet hitting the level: sparks, dust and chips that depend on the `surface`, and a bullet
   * hole. `dir`: the way the bullet was going, if known (metal's sparks glance off along it).
   */
  impact(at: Vec3, normal: Vec3, surface: Surface = 'masonry', dir?: Vec3) {
    const p = new THREE.Vector3(...at);
    const n = new THREE.Vector3(...normal);
    const look = IMPACT_LOOK[surface];
    const [r, g, b] = look.color;
    if (surface === 'metal') this.metalSparks(p, n, dir);
    else {
      for (let i = 0; i < look.sparks; i++) {
        const v = this.randomHemi(n).multiplyScalar(3 + Math.random() * 5);
        this.sparks.emit(p, v, this.tmpColor.setRGB(1, 0.75, 0.35), 0.18 + Math.random() * 0.12, 0.035, 0, 9);
      }
    }
    // Dust blown out of the hole: the first puffs jet out fast, mostly straight out of the surface,
    // the later ones slower and wider, a looser cloud that drifts and thins out. Sand falls back.
    const off = this.tmp2.copy(p).addScaledVector(n, 0.04);
    for (let i = 0; i < look.dust; i++) {
      const k = i / Math.max(1, look.dust - 1); // 0: the first, fast jet; 1: the slow cloud
      const v = this.randomHemi(n).lerp(n, 0.6 - 0.3 * k).normalize().multiplyScalar((2.4 - 1.8 * k) * (0.7 + Math.random() * 0.6));
      const shade = 0.72 + Math.random() * 0.2;
      const size = look.puff * PUFF_SIZE * (0.5 + 0.7 * k + Math.random() * 0.35);
      // Thin, so a burst into one spot builds up a haze instead of a solid white ball
      const opacity = (0.26 - 0.08 * k) * (0.7 + Math.random() * 0.6);
      this.puffs.emit(off, v, this.tmpColor.setRGB(r * shade, g * shade, b * shade), 0.6 + Math.random() * 0.6 + 0.5 * k, size, 3.4, surface === 'sand' ? 1.4 : -0.15, opacity);
    }
    // Chips, splinters and grains: thrown out, then they fall
    for (let i = 0; i < look.chips; i++) {
      const v = this.randomHemi(n).multiplyScalar(1.5 + Math.random() * 3);
      const shade = 0.6 + Math.random() * 0.3;
      this.dust.emit(p, v, this.tmpColor.setRGB(r * shade, g * shade, b * shade), 0.4 + Math.random() * 0.3, 0.025 + Math.random() * 0.02, 0, 9.8);
    }
    // The hole, facing out of the surface at a random turn
    const d = this.place;
    d.position.copy(p).addScaledVector(n, 0.004);
    d.lookAt(this.tmp.copy(d.position).add(n));
    d.rotateZ(Math.random() * Math.PI * 2);
    d.updateMatrix();
    this.decals.setMatrixAt(this.decalIndex, d.matrix);
    this.decals.instanceMatrix.needsUpdate = true;
    this.decals.count = Math.max(this.decals.count, this.decalIndex + 1);
    this.decalIndex = (this.decalIndex + 1) % DECAL_MAX;
  }

  /**
   * A bullet striking steel: a white-hot flash, and sparks of burning metal thrown off mostly the
   * way the bullet glanced (its direction mirrored in the surface), fast, short-lived and falling.
   * Each spark has a dimmer, slower twin behind it, so as they fly apart they read as short
   * streaks. Bright enough to bloom with the post effects on.
   */
  private metalSparks(hit: THREE.Vector3, n: THREE.Vector3, dir?: Vec3) {
    const c = this.tmpColor;
    // The sparks start just off the surface. A point sprite has one depth, so the flash, which is
    // wide, is drawn back along the bullet's path (the same spot on screen, in front of the
    // surface), or a surface seen at a slant would hide half of it
    const p = hit.clone().addScaledVector(n, 0.03);
    const flashAt = dir ? hit.clone().addScaledVector(new THREE.Vector3(...dir).normalize(), -0.3) : hit.clone().addScaledVector(n, 0.15);
    for (let i = 0; i < 2; i++) this.sparks.emit(flashAt, this.tmp.set(0, 0, 0), c.setRGB(1.7, 1.25, 0.7), 0.03 + Math.random() * 0.02, 0.08 + Math.random() * 0.04, 1, 0);
    // The glance: the bullet's direction mirrored in the surface (straight back out without one)
    const glance = new THREE.Vector3();
    if (dir) glance.set(...dir).normalize().reflect(n);
    else glance.copy(n);
    const out = new THREE.Vector3();
    for (let i = 0; i < IMPACT_LOOK.metal.sparks; i++) {
      out.copy(this.randomHemi(n)).lerp(glance, 0.55).normalize();
      const speed = 4 + Math.random() * 8;
      const hot = Math.random();
      c.setRGB(1.5, 0.9 + 0.45 * hot, 0.4 + 0.45 * hot); // from orange to near white
      const life = 0.12 + Math.random() * 0.28;
      this.sparks.emit(p, this.tmp.copy(out).multiplyScalar(speed), c, life, 0.045, 0, 9.8);
      c.setRGB(1, 0.55, 0.2);
      this.sparks.emit(p, this.tmp.copy(out).multiplyScalar(speed * 0.9), c, life * 0.85, 0.032, 0, 9.8);
    }
  }

  /**
   * A grenade going off at `at` (its centre). A white flash that lights everything round it, a
   * short orange fireball, fragments streaking out low in every direction, a ring of dust kicked
   * along the ground by the shock wave, grit thrown up that rains back down, and a dirty cloud of
   * dust and smoke that boils up and hangs. It leaves a scorch on whatever it lay on. (The flash's
   * light is MuzzleLight.blast.)
   */
  explosion(at: Vec3) {
    const p = new THREE.Vector3(...at);
    const c = this.tmpColor;
    // What it lay on: the dust and grit take its colour
    const down = raycastWorld(at, [0, -1, 0], 0.5, MAP_BOXES);
    const under = down ? boxAt([at[0], at[1] - down.t, at[2]], [0, 1, 0]) : null;
    const surface: Surface = under ? (under.kind === 'container' ? 'metal' : under.kind === 'crate' ? 'wood' : under.kind === 'sandbag' ? 'sand' : under.kind === 'wall' ? 'masonry' : 'stone') : 'sand';
    const [dr, dg, db] = IMPACT_LOOK[surface].color;
    const sandy = surface === 'sand';

    // The flash: a white-hot core, gone in a blink
    for (let i = 0; i < 10; i++) {
      const v = this.randomSphere().multiplyScalar(2 + Math.random() * 4);
      this.sparks.emit(p, v, c.setRGB(1, 0.88, 0.66), 0.06 + Math.random() * 0.05, 0.8 + Math.random() * 0.7, 1.5, 0);
    }
    // The fireball: orange, short-lived, swelling
    for (let i = 0; i < 18; i++) {
      const v = this.randomHemi(UP).multiplyScalar(2.5 + Math.random() * 5);
      this.sparks.emit(p, v, c.setRGB(1, 0.5 + Math.random() * 0.2, 0.16), 0.12 + Math.random() * 0.12, 0.45 + Math.random() * 0.4, 2.2, -2);
    }
    // Fragments: hot specks flung out fast, mostly low and level
    for (let i = 0; i < 48; i++) {
      const v = this.tmp.set(Math.random() * 2 - 1, Math.random() * 0.7 - 0.08, Math.random() * 2 - 1).normalize().multiplyScalar(28 + Math.random() * 30);
      this.sparks.emit(p, v, c.setRGB(1, 0.78, 0.42), 0.08 + Math.random() * 0.14, 0.022, 0, 9.8);
    }
    // The shock wave's ring of dust along the ground
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.random() * 0.2;
      const speed = 5 + Math.random() * 5;
      const v = this.tmp.set(Math.cos(a) * speed, 0.6 + Math.random() * 1.2, Math.sin(a) * speed);
      const shade = 0.8 + Math.random() * 0.25;
      towardsGrey(c.setRGB(dr * shade, dg * shade, db * shade), SMOKE_GREY);
      this.smoke.emit(p, v, c, 1.2 + Math.random() * 1, (0.35 + Math.random() * 0.25) * PUFF_SIZE, 4, 0.6, 0.6);
    }
    // The cloud: dust and dirty grey smoke boiling up, then hanging. Kept light: a frag grenade's
    // cloud is thin and soon gone (it isn't a smoke grenade)
    for (let i = 0; i < 30; i++) {
      const v = this.randomHemi(UP).multiplyScalar(0.6 + Math.random() * 2.2);
      v.y += 1 + Math.random() * 0.8;
      const smoky = Math.random() < 0.45;
      const shade = 0.75 + Math.random() * 0.3;
      if (smoky) c.setRGB(0.3 * shade, 0.29 * shade, 0.28 * shade);
      else c.setRGB(dr * shade * 0.9, dg * shade * 0.9, db * shade * 0.9);
      towardsGrey(c, SMOKE_GREY);
      const start = this.tmp.copy(p).add(this.randomSphere().multiplyScalar(0.35));
      this.smoke.emit(start, v, c, 2.7 + Math.random() * 2.2, (0.65 + Math.random() * 0.45) * PUFF_SIZE, 3, 0.4, 0.65);
    }
    // Grit and clods thrown up, raining back down
    for (let i = 0; i < (sandy ? 40 : 22); i++) {
      const v = this.randomHemi(UP).multiplyScalar(3 + Math.random() * 9);
      const shade = 0.45 + Math.random() * 0.35;
      this.dust.emit(p, v, c.setRGB(dr * shade, dg * shade, db * shade), 0.9 + Math.random() * 0.8, 0.03 + Math.random() * 0.045, 0, 9.8);
    }
    if (down) this.scorch([at[0], at[1] - down.t, at[2]], under);
  }

  /** Scorch mark slot `i`, made (hidden) the first time it is needed. */
  private scorchSlot(i: number) {
    let s = this.scorches[i];
    if (!s) {
      const mat = new THREE.MeshBasicMaterial({ map: this.scorchTextures[0], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
      s = { mesh: new THREE.Mesh(this.scorchGeo, mat), mat, born: 0 };
      s.mesh.renderOrder = SCORCH_ORDER;
      s.mesh.visible = false;
      this.scorches[i] = s;
      this.scene.add(s.mesh);
    }
    return s;
  }

  /** A scorch mark on the floor or box top at `at` (kept within the top of `box`, if on one). */
  private scorch(at: Vec3, box: Box | null) {
    const s = this.scorchSlot(this.scorchIndex);
    this.scorchIndex = (this.scorchIndex + 1) % SCORCH_MAX;
    s.mat.map = this.scorchTextures[Math.floor(Math.random() * this.scorchTextures.length)];
    s.mat.opacity = 1;
    s.mat.needsUpdate = true;
    const size = box ? Math.min(SCORCH_SIZE, box.max[0] - box.min[0], box.max[2] - box.min[2]) : SCORCH_SIZE;
    s.mesh.scale.set(size, 1, size);
    s.mesh.position.set(at[0], at[1] + 0.006, at[2]);
    if (box) {
      // Kept on the box top
      s.mesh.position.x = Math.min(box.max[0] - size / 2, Math.max(box.min[0] + size / 2, at[0]));
      s.mesh.position.z = Math.min(box.max[2] - size / 2, Math.max(box.min[2] + size / 2, at[2]));
    }
    s.mesh.rotation.y = Math.random() * Math.PI * 2;
    if (box) s.mesh.rotation.y = Math.round(s.mesh.rotation.y / (Math.PI / 2)) * (Math.PI / 2); // square to the box
    s.mesh.visible = true;
    s.born = this.time;
  }

  /**
   * Gun smoke drifting from a muzzle, and a few sparks of burning powder. `own`: your own gun,
   * close to the camera, so less of it to keep the view clear. `heat`: the barrel's heat before
   * the shot (barrelHeat.ts, 0 to 1): a cold barrel's puff is small and faint and soon gone; a hot
   * one's is more, thicker and hangs longer.
   */
  muzzleSmoke(at: THREE.Vector3, dir: THREE.Vector3, own: boolean, heat = 0) {
    // Your own: one soft puff, two from a hot barrel (soft, so a burst's puffs blend instead of
    // stacking up as discs right in front of you); another soldier's: two or three
    const smoke = (own ? 1 : 2) + (heat > 0.4 ? 1 : 0);
    const opacity = own ? 0.1 + 0.08 * heat : 0.25 + 0.12 * heat;
    const linger = 1 + 0.8 * heat;
    const pool = own ? this.wisps : this.puffs;
    for (let i = 0; i < smoke; i++) {
      const v = this.tmp.copy(dir).multiplyScalar(0.6 + Math.random() * 1.2);
      v.x += (Math.random() - 0.5) * 0.3;
      v.y += 0.15 + Math.random() * 0.25;
      v.z += (Math.random() - 0.5) * 0.3;
      const shade = 0.62 + Math.random() * 0.12;
      const p = at.clone().addScaledVector(dir, (own ? 0.22 : 0.06) + Math.random() * 0.12);
      pool.emit(p, v, this.tmpColor.setRGB(shade, shade * 0.97, shade * 0.92), (0.7 + Math.random() * 0.5) * linger, (own ? 0.06 : 0.1) * PUFF_SIZE, 4, -0.25, opacity);
    }
    // Occasional burning grains beyond the flare, with many shots producing none.
    const grains = Math.floor(Math.random() ** 2 * 4);
    for (let i = 0; i < grains; i++) {
      const v = this.tmp.copy(dir).multiplyScalar(8 + Math.random() * 8);
      v.x += (Math.random() - 0.5) * 3;
      v.y += (Math.random() - 0.5) * 3;
      v.z += (Math.random() - 0.5) * 3;
      this.sparks.emit(at, v, this.tmpColor.setRGB(1, 0.38 + Math.random() * 0.25, 0.09), 0.045 + Math.random() * 0.04, 0.004 + Math.random() * 0.005, 0, 4);
    }
  }

  /**
   * One wisp of smoke rising from a hot barrel at `at` (barrelHeat.ts). `strength`: how hot above
   * the point where it starts smoking (0 to 1): a hotter barrel's wisps are thicker and last longer.
   * Thin and pale bluish grey, as burning oil is; it rises slowly and spreads as it goes. `own`: your
   * own gun (a smaller wisp, close to the camera); `fade`: scales its opacity (fainter when aiming).
   */
  barrelWisp(at: THREE.Vector3, strength: number, own: boolean, fade = 1) {
    const [l0, l1] = WISPS.life, [o0, o1] = WISPS.opacity;
    const v = this.tmp.set((Math.random() - 0.5) * 0.06, 0.08 + Math.random() * 0.1, (Math.random() - 0.5) * 0.06);
    const p = this.wispAt.copy(at);
    p.x += (Math.random() - 0.5) * 0.015;
    p.z += (Math.random() - 0.5) * 0.015;
    const shade = 0.78 + Math.random() * 0.08;
    const life = (l0 + (l1 - l0) * strength) * (0.8 + Math.random() * 0.4);
    const opacity = (o0 + (o1 - o0) * strength) * fade;
    this.wisps.emit(p, v, this.tmpColor.setRGB(shade * 0.96, shade * 0.98, shade), life, (own ? 0.025 : 0.05) * PUFF_SIZE, 6 + 5 * strength, -0.05, opacity);
  }

  /**
   * A bullet hitting a soldier. `dir`: the way the bullet was going. Blood splashes back towards
   * the shooter and sprays out of the far side, with a puff of fine blood mist that hangs for a
   * moment, and lands on the level: on the floor around the soldier's feet, and on a wall or crate
   * close behind them. A headshot is a much bigger burst with a larger mist cloud, and throws more
   * blood further. `near`: the hit is right by the camera (you being hit, or point-blank): only a
   * few drops in the air, so blood never fills the screen (it still lands on the level).
   */
  blood(at: Vec3, dir: Vec3, head = false, near = false) {
    const p = new THREE.Vector3(...at);
    const fwd = new THREE.Vector3(...dir).normalize();
    const back = fwd.clone().negate();
    this.splatter(p, fwd, head && !near);
    if (near) {
      this.drops(p, back, { n: 6, speed: [0.6, 1.8], scatter: 0.9, lift: 0.5, size: [0.03, 0.045] });
      return;
    }
    if (!head) {
      this.drops(p, back, { n: 5, speed: [0.8, 2.2], scatter: 0.9, lift: 0.6, size: [0.04, 0.065] });
      this.drops(p, fwd, { n: 10, speed: [2, 5], scatter: 1.1, lift: 0.4, size: [0.04, 0.065] });
      this.mist(p, fwd, { n: 5, reach: [0.02, 0.15], drift: [0.2, 0.7], size: [0.16, 0.24], grow: 2.2, life: [0.6, 0.9], opacity: [0.5, 0.65] });
      return;
    }
    this.drops(p, back, { n: 10, speed: [1, 3], scatter: 1.2, lift: 0.8, size: [0.045, 0.07] });
    this.drops(p, fwd, { n: 28, speed: [2.5, 7], scatter: 1.6, lift: 0.6, size: [0.045, 0.08] });
    this.drops(p, fwd, { n: 12, speed: [7, 11], scatter: 0.8, lift: 0.3, size: [0.02, 0.03], life: [0.2, 0.35] }); // a fast, fine jet
    this.mist(p, fwd, { n: 6, reach: [0, 0.12], drift: [0.3, 0.8], size: [0.28, 0.38], grow: 2.6, life: [0.9, 1.3], opacity: [0.65, 0.8] });
    this.mist(p, fwd, { n: 6, reach: [0.15, 0.5], drift: [0.6, 1.4], size: [0.3, 0.42], grow: 2.8, life: [1, 1.4], opacity: [0.55, 0.7] }); // the exit cloud
  }

  /** Blood drops thrown along `axis` at `speed` m/s, scattered by up to `scatter` m/s, plus `lift` upwards. They fall. */
  private drops(p: THREE.Vector3, axis: THREE.Vector3, o: { n: number; speed: Range; scatter: number; lift: number; size: Range; life?: Range }) {
    const life = o.life ?? [0.35, 0.7];
    for (let i = 0; i < o.n; i++) {
      const v = this.spray(axis, o.speed, o.scatter, o.lift);
      const shade = Math.random();
      this.tmpColor.setRGB(0.1 + shade * 0.07, 0.004 + shade * 0.004, 0.004 + shade * 0.003);
      this.gore.emit(p, v, this.tmpColor, rand(life), rand(o.size), 0, 9.8);
    }
  }

  /** Puffs of fine blood mist, `reach` m along `axis` from `p`, drifting that way at `drift` m/s. They spread, thin out and slowly sink. */
  private mist(p: THREE.Vector3, axis: THREE.Vector3, o: { n: number; reach: Range; drift: Range; size: Range; grow: number; life: Range; opacity: Range }) {
    for (let i = 0; i < o.n; i++) {
      const at = this.tmp.copy(p).addScaledVector(axis, rand(o.reach));
      at.x += (Math.random() - 0.5) * 0.08;
      at.y += (Math.random() - 0.5) * 0.08;
      at.z += (Math.random() - 0.5) * 0.08;
      const v = this.spray(axis, o.drift, 0.25, 0.05);
      const shade = Math.random();
      this.tmpColor.setRGB(0.13 + shade * 0.05, 0.006 + shade * 0.005, 0.006 + shade * 0.004);
      this.goreMist.emit(at, v, this.tmpColor, rand(o.life), rand(o.size), o.grow, 0.15, rand(o.opacity));
    }
  }

  /** A velocity along `axis`, scattered in every direction, plus `lift` upwards (reuses one vector). */
  private spray(axis: THREE.Vector3, speed: Range, scatter: number, lift: number) {
    const v = this.vel.copy(axis).multiplyScalar(rand(speed));
    v.x += (Math.random() - 0.5) * 2 * scatter;
    v.y += (Math.random() - 0.5) * 2 * scatter + lift;
    v.z += (Math.random() - 0.5) * 2 * scatter;
    return v;
  }

  /**
   * Blood landing on the level. A splatter on whatever is close behind the soldier: a wall, a
   * crate, or the floor when the bullet was going down. And drops on the floor a little way past
   * their feet, short of any wall. A headshot throws more blood, further.
   */
  private splatter(p: THREE.Vector3, fwd: THREE.Vector3, head: boolean) {
    const o: Vec3 = [p.x, p.y, p.z];
    const reach = head ? SPLAT_REACH_HEAD : SPLAT_REACH_BODY;
    const behind = raycastWorld(o, [fwd.x, fwd.y, fwd.z], reach, MAP_BOXES);
    if (behind) {
      // The further the blood flies, the wider it spreads. It shows when the spray gets there.
      const spread = behind.t / reach;
      const size = head ? 0.8 + 0.4 * spread + Math.random() * 0.2 : 0.45 + 0.2 * spread + Math.random() * 0.12;
      const due = this.time + behind.t / SPRAY_SPEED;
      this.pendingSplats.push({ at: p.clone().addScaledVector(fwd, behind.t), normal: behind.normal, size, due, dir: fwd.clone() });
      if (behind.normal[1] > 0.5) return; // it landed on the floor: that is the floor's blood too
    }
    const flat = new THREE.Vector3(fwd.x, 0, fwd.z);
    let past = 0;
    if (flat.lengthSq() > 1e-4) {
      flat.normalize();
      past = head ? 0.3 + Math.random() * 0.8 : 0.15 + Math.random() * 0.55;
      const wall = raycastWorld(o, [flat.x, 0, flat.z], past, MAP_BOXES);
      if (wall) past = Math.max(0, wall.t - 0.1);
    }
    const from: Vec3 = [p.x + flat.x * past, p.y, p.z + flat.z * past];
    const floor = raycastWorld(from, [0, -1, 0], 10, MAP_BOXES);
    if (!floor) return;
    const size = head ? 0.65 + Math.random() * 0.3 : 0.38 + Math.random() * 0.18;
    const fall = Math.sqrt((2 * floor.t) / 9.8); // as long as a drop takes to fall there
    // The drops come down steeply, still carried a little along the bullet's way
    const dir = new THREE.Vector3(flat.x * 0.45, -1, flat.z * 0.45).normalize();
    this.pendingSplats.push({ at: new THREE.Vector3(from[0], from[1] - floor.t, from[2]), normal: floor.normal, size, due: this.time + fall, dir });
  }

  /**
   * Puts a blood splatter on a surface facing `normal`, at `at` (which may be moved to keep it on
   * the face). `dir`: the way the blood was flying. Blood that hits at a shallow angle smears out
   * along its path (length / width = 1 / sine of the angle to the surface, as in real spatter) and
   * lands a little further on; head-on it is round. On a wall, heavier blood runs down in drips.
   */
  private placeSplat(at: THREE.Vector3, normal: Vec3, size: number, dir: THREE.Vector3) {
    const n = new THREE.Vector3(...normal);
    const box = boxAt([at.x, at.y, at.z], normal); // before moving it: fitToFace puts it back on this face
    const along = this.axisX.copy(dir).addScaledVector(n, -dir.dot(n)); // the part along the surface
    const slide = along.length();
    let stretch = 1;
    if (slide > 1e-3) {
      along.divideScalar(slide);
      stretch = Math.min(MAX_STRETCH, 1 / Math.max(Math.abs(dir.dot(n)), 1 / MAX_STRETCH));
      at.addScaledVector(along, size * 0.12 * (stretch - 1));
    } else {
      // Head-on: any direction across the surface (round anyway)
      if (Math.abs(n.y) > 0.9) along.set(1, 0, 0);
      else along.set(0, 1, 0);
      along.cross(n).normalize().applyAxisAngle(n, Math.random() * Math.PI * 2);
    }
    const fitted = this.fitToFace(at, normal, size * stretch, box);
    const k = fitted / (size * stretch);

    let s = this.splats[this.splatIndex];
    if (!s) {
      const mat = this.bloodMaterial(this.splatTextures[0]);
      const mesh = new THREE.Mesh(this.splatGeo, mat);
      this.scene.add(mesh);
      s = { mesh, mat, born: 0, width: 1, length: 1, pool: false, drips: [], dripCount: 0, dripMat: null };
      this.splats[this.splatIndex] = s;
    }
    this.splatIndex = (this.splatIndex + 1) % SPLAT_MAX;
    s.mat.map = this.splatTextures[Math.floor(Math.random() * this.splatTextures.length)];
    s.born = this.time;
    s.width = size * k;
    s.length = size * stretch * k;
    s.pool = normal[1] > 0.5;
    s.mesh.visible = true;
    s.mesh.scale.set(s.length, s.width, 1);
    // Just under the bullet holes (0.004), so a hole in the blood still shows
    s.mesh.position.copy(at).addScaledVector(n, 0.003);
    this.axisY.crossVectors(n, along);
    s.mesh.quaternion.setFromRotationMatrix(this.basis.makeBasis(along, this.axisY, n));
    this.addDrips(s, at, n, box);
    this.fadeSplat(s, 0);
  }

  /** Wet blood on a surface: splatters, pools and drips (each has its own, as they dry on their own). */
  private bloodMaterial(map: THREE.Texture) {
    return new THREE.MeshStandardMaterial({
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      metalness: 0,
      roughness: WET_ROUGHNESS,
      envMapIntensity: BLOOD_ENV,
    });
  }

  /** Drips running down from a splatter on a wall: none on floors or the tops of boxes. */
  private addDrips(s: Splat, at: THREE.Vector3, n: THREE.Vector3, box: Box | null) {
    s.dripCount = 0;
    for (const d of s.drips) d.mesh.visible = false;
    if (Math.abs(n.y) > 0.3 || s.width < 0.35) return;
    const bottom = (box ? box.min[1] : 0) + 0.03; // they stop at the foot of the wall
    const across = this.axisX.set(0, 1, 0).cross(n).normalize(); // horizontal, along the wall
    const count = Math.min(DRIPS_MAX, Math.floor(Math.random() * (s.width > 0.6 ? 4 : 3)));
    if (count > 0 && !s.dripMat) s.dripMat = this.bloodMaterial(this.dripTexture);
    for (let i = 0; i < count; i++) {
      // From the thick part of the splatter, down the wall, stopping short of its foot
      const start = this.tmp
        .copy(at)
        .addScaledVector(across, (Math.random() - 0.5) * 0.36 * s.width)
        .addScaledVector(n, 0.0035);
      start.y -= Math.random() * 0.08 * s.width;
      const len = Math.min(0.12 + Math.random() * 0.4 * s.width, start.y - bottom);
      if (len < 0.06) continue;
      let d = s.drips[s.dripCount];
      if (!d) {
        d = { mesh: new THREE.Mesh(this.dripGeo, s.dripMat!), len: 0, delay: 0 };
        this.scene.add(d.mesh);
        s.drips.push(d);
      }
      d.len = len;
      d.delay = 0.3 + Math.random() * 0.9;
      d.mesh.position.copy(start);
      d.mesh.quaternion.setFromRotationMatrix(this.basis.makeBasis(across, this.axisY.set(0, 1, 0), n));
      d.mesh.scale.set(0.012 + Math.random() * 0.016, 0.001, 1);
      d.mesh.visible = false;
      s.dripCount++;
    }
  }

  /** Ages a splatter: it dries darker and duller, pools spread, drips run, and it fades at the end of its life. */
  private fadeSplat(s: Splat, age: number) {
    const left = SPLAT_LIFE - age;
    const opacity = SPLAT_OPACITY * Math.min(1, left / SPLAT_FADE);
    const dry = Math.min(1, age / DRY_TIME);
    s.mat.opacity = opacity;
    s.mat.color.setRGB(1, 1, 1).lerp(DRY_TINT, 1 - (1 - dry) * (1 - dry));
    s.mat.roughness = WET_ROUGHNESS + (DRY_ROUGHNESS - WET_ROUGHNESS) * Math.min(1, age / DULL_TIME);
    if (s.pool) {
      const t = Math.min(1, age / POOL_SPREAD);
      const grow = POOL_START + (1 - POOL_START) * (1 - (1 - t) * (1 - t));
      s.mesh.scale.set(s.length * grow, s.width * grow, 1);
    }
    if (!s.dripMat) return;
    s.dripMat.opacity = opacity;
    s.dripMat.color.copy(s.mat.color);
    s.dripMat.roughness = s.mat.roughness;
    for (let i = 0; i < s.dripCount; i++) {
      const d = s.drips[i];
      const t = age - d.delay;
      d.mesh.visible = t > 0;
      if (t > 0) d.mesh.scale.y = d.len * (1 - Math.exp(-t / DRIP_SLOW));
    }
  }

  /**
   * Shrinks and moves a splatter so it stays on the face of `box` (the box it landed on), instead
   * of hanging over the edge into the air. Returns the new size. The ground has no edge, so a
   * splatter there is left as it is.
   */
  private fitToFace(at: THREE.Vector3, normal: Vec3, size: number, box: Box | null) {
    if (!box) return size;
    const k = Math.abs(normal[0]) > 0.5 ? 0 : Math.abs(normal[1]) > 0.5 ? 1 : 2;
    const pos: Vec3 = [at.x, at.y, at.z];
    let half = size * SPLAT_RADIUS;
    for (let i = 0; i < 3; i++) if (i !== k) half = Math.min(half, (box.max[i] - box.min[i]) / 2);
    for (let i = 0; i < 3; i++) if (i !== k) pos[i] = Math.min(Math.max(pos[i], box.min[i] + half), box.max[i] - half);
    at.set(pos[0], pos[1], pos[2]);
    return half / SPLAT_RADIUS;
  }

  private randomSphere() {
    return new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
  }

  private randomHemi(n: THREE.Vector3) {
    const v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
    if (v.dot(n) < 0) v.negate();
    return v.addScaledVector(n, 0.6).normalize();
  }

  update(dt: number) {
    this.time += dt;
    this.debris.update(dt);
    for (const s of this.scorches) {
      if (!s.mesh.visible) continue;
      const age = this.time - s.born;
      if (age > SCORCH_LIFE + SCORCH_FADE) s.mesh.visible = false;
      else s.mat.opacity = 1 - Math.max(0, age - SCORCH_LIFE) / SCORCH_FADE;
    }
    if (this.pendingSplats.length) {
      for (const s of this.pendingSplats) if (s.due <= this.time) this.placeSplat(s.at, s.normal, s.size, s.dir);
      this.pendingSplats = this.pendingSplats.filter((s) => s.due > this.time);
    }
    for (const s of this.splats) {
      if (!s.mesh.visible) continue;
      const age = this.time - s.born;
      if (age < SPLAT_LIFE) this.fadeSplat(s, age);
      else {
        s.mesh.visible = false;
        for (const d of s.drips) d.mesh.visible = false;
      }
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.traveled += TRACER_SPEED * dt;
      const head = Math.min(t.traveled, t.length);
      // Include the path swept since the last frame. Otherwise a close shot
      // can disappear before it ever renders, or leave gaps at lower refresh rates.
      // The full 25 mm streak next to the eye washes out the flash. Start your
      // tracer beyond the flame and ease it to full width as it travels away.
      const clearance = t.own ? Math.min(0.85, t.length * 0.5) : 0;
      const tail = t.mesh.visible ? Math.max(clearance, t.traveled - Math.max(TRACER_LENGTH, TRACER_SPEED * dt)) : clearance;
      if (tail >= t.length) {
        t.mesh.visible = false;
        this.tracerPool.push(t.mesh);
        this.tracers.splice(i, 1);
        continue;
      }
      t.mesh.visible = true;
      t.mesh.position.copy(t.start).addScaledVector(t.dir, tail);
      const width = t.own ? Math.min(1, 0.25 + 0.15 * tail) : 1;
      t.mesh.scale.set(width, width, Math.max(0.01, head - tail));
      t.mesh.lookAt(this.tmp.copy(t.start).addScaledVector(t.dir, head + 0.01));
    }
    this.sparks.update(dt);
    this.dust.update(dt);
    this.puffs.update(dt);
    this.wisps.update(dt);
    this.smoke.update(dt);
    this.gore.update(dt);
    this.goreMist.update(dt);
  }
}
