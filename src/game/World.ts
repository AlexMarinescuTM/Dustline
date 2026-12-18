// Builds the level meshes, lights, sky and distant scenery.
import * as THREE from 'three';
import { installHaze, SUN_GLOW_GLSL } from './haze';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP_BOXES, type Box } from '../../shared/map';
import {
  barrierTexture,
  blockWallTexture,
  concreteTexture,
  containerTexture,
  crateTexture,
  sandTexture,
  sandbagTexture,
} from './textures';
import { penumbraScale, SOFT_SHADOWS } from './softShadows';
import { FINE_SHADOW_LAYER, ShadowCascade } from './shadowCascade';
import { normalFromTexture, WEATHER, weather } from './weathering';
import { addClutter, addRuins, POWER_LINES, ruinLayout } from './clutter';
import { addTown, ruinSites } from './skyline';

// A hazy, dust-laden sky: a pale brownish horizon and a washed-out, greyish blue overhead
export const SKY_HORIZON = 0xc9b998;
const SKY_TOP = 0x7393b0;
export const SUN_DIR = new THREE.Vector3(0.55, 0.75, 0.35).normalize();
installHaze(SUN_DIR); // sunlit dust in the fog (haze.ts), before any material compiles
/**
 * Objects on this layer cast the sun's shadow but aren't drawn: the camera only sees layer 0, while
 * the sun's shadow camera sees both. The player's own head, arms and rifle are on it (Soldier).
 */
export const SHADOW_ONLY_LAYER = 1;
const GROUND_BOUNCE = 0x85704f; // the colour of sunlight bounced off the sand
const AO_EXTENT = 34; // metres either side of the centre covered by the ground contact shadows
const AO_REACH = 2.5; // how far from a box its contact shadow can reach
const GROUND = 800; // metres across the ground plane: its edge is lost in the fog (280 m), inside the sky dome (450 m)

/** Box geometry whose UVs are scaled so textures tile at `tile` metres (null = one texture per face). */
function tiledBox(w: number, h: number, d: number, tile: number | null) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (tile) {
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) {
      for (let v = 0; v < 4; v++) {
        const i = f * 4 + v;
        uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
      }
    }
  }
  return g;
}

/** The clouds (the sky dome only): how much of the sky they cover, and how fast they drift. */
export const CLOUDS = {
  cover: 0.5, // the noise level where cloud starts: higher is clearer sky
  wind: [0.006, 0.0025] as [number, number], // drift, in cloud-plane units a second
};
/** The sun's disc: its angular radius (radians; the real sun's is 0.0047) and brightness (linear). */
const SUN_DISC = { radius: 0.021, brightness: 22 }; // drawn about 4.5 times the real size, to read as the sun

/**
 * The sky shader. `forEnvironment`: also draws sunlit sand below the horizon, for lighting (no
 * sun disc, no clouds). The dome itself draws the sun's disc with a corona, and clouds: puffy
 * fair-weather cumulus lit from the sun's side, and faint high wisps, drifting with `time`
 * (tickSky), thinning into the haze towards the horizon.
 */
function skyMaterial(forEnvironment: boolean) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(SKY_TOP) },
      horizon: { value: new THREE.Color(SKY_HORIZON) },
      ground: { value: new THREE.Color(GROUND_BOUNCE) },
      sunDir: { value: SUN_DIR },
      time: { value: 0 },
    },
    defines: forEnvironment ? { ENVIRONMENT: '' } : {},
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top;
      uniform vec3 horizon;
      uniform vec3 ground;
      uniform vec3 sunDir;
      uniform float time;
      varying vec3 vDir;
      ${SUN_GLOW_GLSL}
      #ifndef ENVIRONMENT
        // Value noise and fractal noise for the clouds (2D, on a flat cloud layer)
        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          mat2 turn = mat2(1.6, 1.2, -1.2, 1.6);
          // Four octaves keep the cloud detail while cutting per-pixel noise work by a fifth.
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = turn * p;
            a *= 0.5;
          }
          return v;
        }
      #endif
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizon, top, pow(h, 0.55));
        float s = max(dot(d, sunDir), 0.0);
        #ifdef ENVIRONMENT
          // Light bounced off the sand fills shadows from below; the sun disc itself is left out
          // (the directional light already is the sun), only its glow
          col = d.y < 0.0 ? mix(horizon, ground, smoothstep(0.0, -0.25, d.y)) : col;
          col += vec3(1.0, 0.85, 0.6) * pow(s, 8.0) * 0.5;
        #else
          // The sun: a disc a little darker at its rim, a tight corona, and the haze's broad glow
          float r = length(d - sunDir) / ${SUN_DISC.radius.toFixed(5)}; // 1 at the disc's edge
          float disc = 1.0 - smoothstep(0.88, 1.0, r);
          col += vec3(1.0, 0.95, 0.86) * disc * mix(0.55, 1.0, sqrt(max(1.0 - r * r, 0.0))) * ${SUN_DISC.brightness.toFixed(1)};
          // Tight and faint, so the sky round the disc stays below white and the disc's edge shows
          col += vec3(1.0, 0.9, 0.72) * (pow(s, 2400.0) * 0.4 + pow(s, 600.0) * 0.15);
          col += dlSunGlow(s); // the same glow as the haze towards the sun (haze.ts)
          if (d.y > 0.0) {
            // A flat cloud layer seen from below: nearer the horizon, the same cloud is further away
            vec2 uv = d.xz / (d.y + 0.06);
            vec2 wind = vec2(${CLOUDS.wind[0]}, ${CLOUDS.wind[1]}) * time;
            vec2 p = uv * 2.2 + wind;
            float n = fbm(p);
            float cover = smoothstep(${CLOUDS.cover.toFixed(3)}, ${(CLOUDS.cover + 0.16).toFixed(3)}, n);
            // Faint high wisps: the noise a little stretched across the wind
            vec2 q = vec2(uv.x * 1.1 + uv.y * 0.9, uv.y * 2.0 - uv.x * 0.7) + wind * 0.5;
            float wisp = smoothstep(0.62, 0.9, fbm(q + 7.3)) * 0.14;
            // Lit from the sun's side: where the cloud thins towards the sun, light gets in
            float n2 = fbm(p + normalize(sunDir.xz) * 0.12);
            float lit = clamp(0.6 + (n - n2) * 5.0, 0.0, 1.0);
            vec3 shade = mix(horizon, vec3(0.5, 0.52, 0.57), 0.55);
            vec3 cloud = mix(shade, vec3(1.0, 0.96, 0.9) * 1.3, lit);
            cloud += dlSunGlow(s) * (2.2 - cover * 1.4); // thin cloud near the sun shines
            // Far (low) cloud fades into the haze, and none sits right on the horizon
            float up = smoothstep(0.0, 0.3, d.y);
            cloud = mix(horizon * 1.05, cloud, 0.35 + 0.65 * up);
            float a = max(cover * 0.92, wisp) * smoothstep(0.015, 0.16, d.y);
            col = mix(col, cloud, a);
          }
        #endif
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Soft contact shadows on the ground around every box that stands on it ("ambient occlusion"),
 * worked out once from the map. Returns a texture for the ground's aoMap that covers
 * AO_EXTENT metres either side of the centre; outside it the ground is unoccluded.
 */
function groundOcclusion(): THREE.Texture {
  const N = 512;
  const data = new Uint8Array(N * N * 4);
  const cell = (2 * AO_EXTENT) / N;
  const grounded = MAP_BOXES.filter((b) => b.min[1] < 0.3);
  for (let j = 0; j < N; j++) {
    // Row 0 is where the ground's v = 0 is: its far (+z) edge, as the plane is laid down
    const z = AO_EXTENT - (j + 0.5) * cell;
    for (let i = 0; i < N; i++) {
      const x = -AO_EXTENT + (i + 0.5) * cell;
      let light = 1;
      for (const b of grounded) {
        const dx = Math.max(b.min[0] - x, 0, x - b.max[0]);
        const dz = Math.max(b.min[2] - z, 0, z - b.max[2]);
        if (dx > AO_REACH || dz > AO_REACH) continue;
        const d = Math.hypot(dx, dz);
        // Taller boxes block more sky; the shadow fades over about a metre
        const height = Math.min(1, (b.max[1] - b.min[1]) / 2);
        light *= 1 - 0.6 * height * Math.exp(-d / 0.55);
      }
      const v = Math.round(255 * light);
      const k = (j * N + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = v;
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, N, N);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * `renderer` is needed to prepare the sky lighting (environment map). Returns the sky (it follows
 * the camera), the sun, and the environment map.
 */
export function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  scene.background = new THREE.Color(SKY_HORIZON);
  // Dust in the air: the town fades into it, and by 280 m everything is the sky's horizon colour
  // (it barely touches the arena itself)
  scene.fog = new THREE.Fog(SKY_HORIZON, 28, 280);

  // --- Lights ---
  // Sky light comes from the environment map below; the hemisphere light only adds a little
  // warm bounce from the sand and a cool tint from the sky.
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x9a8058, 0.3));
  const sun = new THREE.DirectionalLight(0xffe2bd, 3.15); // through the dust: a little weaker and warmer
  sun.position.copy(SUN_DIR).multiplyScalar(80);
  sun.castShadow = true;
  // Two cascades are rendered every frame. Keep each at 2048: 4096 quadruples depth-map storage
  // and shadow-pass pixels for a modest sharpness gain at normal play distances.
  const size = 2048;
  sun.shadow.mapSize.set(size, size);
  const sc = sun.shadow.camera;
  sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 20; sc.far = 160;
  // Soft edges that widen with distance from the object casting them, like real sunlight
  // (softShadows.ts); the old even PCF blur (3 or 2 texels) if that shader isn't available
  sun.shadow.radius = penumbraScale(sc, size, 2);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.025;
  sc.layers.enable(SHADOW_ONLY_LAYER); // the sun draws what the camera doesn't: your own head, arms and rifle
  scene.add(sun);
  scene.add(sun.target);
  // A second, fine shadow map round the player (shadowCascade.ts), added after the sun as the
  // shader expects. It needs the soft-shadow shader, which blends the two maps.
  const cascade = SOFT_SHADOWS ? new ShadowCascade(SUN_DIR, size, sc.layers) : null;
  if (cascade) scene.add(cascade.light);
  else sc.layers.enable(FINE_SHADOW_LAYER); // no fine map: the wide one draws the small things' shadows as before

  // Image-based sky light: every material picks up the sky's colour and the sand's bounce,
  // and metal (containers, guns) reflects it
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMaterial(true)));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  scene.environment = environment;
  scene.environmentIntensity = 0.6; // a little more than before: the grade darkens the shade, and players in it must stay easy to see

  // --- Sky dome ---
  const sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), skyMaterial(false));
  sky.renderOrder = -1;
  scene.add(sky);

  // --- Ground ---
  const sand = sandTexture();
  sand.repeat.set((70 * GROUND) / 500, (70 * GROUND) / 500); // as dense as on the old 500 m ground
  // The contact shadow texture covers only the arena: scale its UVs (the plane's run 0..1 over GROUND m)
  const ao = groundOcclusion();
  ao.repeat.set(GROUND / (2 * AO_EXTENT), GROUND / (2 * AO_EXTENT));
  ao.offset.set(-(GROUND / 2 - AO_EXTENT) / (2 * AO_EXTENT), -(GROUND / 2 - AO_EXTENT) / (2 * AO_EXTENT));
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND, GROUND),
    // Weathered: broad darker patches that don't repeat with the sand texture
    weather(new THREE.MeshStandardMaterial({ map: sand, normalMap: normalFromTexture(sand, 1.6), roughness: 1, aoMap: ao, aoMapIntensity: 1 }), WEATHER.ground, 'ground'),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // --- Level boxes ---
  // Each drawn texture also gives its relief (normalFromTexture), and every material is weathered
  // (weathering.ts): grime, run-off streaks, dust on top and at the foot, and the contact shade
  const surface = (map: THREE.Texture, bump: number, kind: keyof typeof WEATHER, o: THREE.MeshStandardMaterialParameters) =>
    weather(new THREE.MeshStandardMaterial({ map, normalMap: normalFromTexture(map, bump), ...o }), WEATHER[kind], kind);
  const mats = {
    wall: surface(blockWallTexture(), 3, 'wall', { roughness: 0.95 }),
    concrete: surface(concreteTexture(), 2.5, 'concrete', { roughness: 0.93 }),
    crate: surface(crateTexture(), 3, 'crate', { roughness: 0.9 }),
    sandbag: surface(sandbagTexture(), 3, 'sandbag', { roughness: 1 }),
    barrier: surface(barrierTexture(), 2, 'barrier', { roughness: 0.92 }),
  };
  const containerMats = new Map<number, THREE.MeshStandardMaterial>();
  const containerMat = (color: number) => {
    let m = containerMats.get(color);
    if (!m) {
      // Rusty, faded steel: rougher and less metallic than new paint
      m = surface(containerTexture(color), 4, 'container', { roughness: 0.72, metalness: 0.25 });
      containerMats.set(color, m);
    }
    return m;
  };

  const tileFor: Record<Box['kind'], number | null> = {
    wall: 2.5,
    concrete: 3,
    crate: null,
    sandbag: 1,
    barrier: 1.1,
    container: 2.6,
  };

  // The level never moves, so its boxes are merged into one mesh per material: a dozen draw calls,
  // for the screen and the sun's shadow map each, instead of one per box. (Hits and surfaces are
  // worked out from MAP_BOXES, not from these meshes.)
  const boxes = new MergedMeshes();
  const doorBars: THREE.BufferGeometry[] = [];
  for (const b of MAP_BOXES) {
    const w = b.max[0] - b.min[0];
    const h = b.max[1] - b.min[1];
    const d = b.max[2] - b.min[2];
    const mat = b.kind === 'container' ? containerMat(b.color ?? 0x777777) : mats[b.kind];
    boxes.add(mat, tiledBox(w, h, d, tileFor[b.kind]).translate((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2));
    // Container door details on the short ends
    if (b.kind === 'container') doorBars.push(...containerDoorBars(b));
  }
  boxes.build(scene, true);
  const bars = merged(doorBars, new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.6 }));
  bars.castShadow = bars.receiveShadow = true;
  scene.add(bars);

  addScenery(scene);
  addClutter(scene);
  return { sky, sun, cascade, environment };
}

/** Geometries collected per material, then merged into one mesh each. */
class MergedMeshes {
  private byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(mat: THREE.Material, geo: THREE.BufferGeometry) {
    const list = this.byMat.get(mat);
    if (list) list.push(geo);
    else this.byMat.set(mat, [geo]);
  }

  build(scene: THREE.Scene, shadows: boolean) {
    for (const [mat, list] of this.byMat) {
      const mesh = merged(list, mat);
      mesh.castShadow = mesh.receiveShadow = shadows;
      scene.add(mesh);
    }
  }
}

/** One mesh from geometries already placed in world space (they are disposed). */
function merged(list: THREE.BufferGeometry[], mat: THREE.Material) {
  const mesh = new THREE.Mesh(mergeGeometries(list), mat);
  for (const g of list) g.dispose();
  return mesh;
}

/** The four vertical bars on each door end of a container, in world space. */
function containerDoorBars(b: Box): THREE.BufferGeometry[] {
  const w = b.max[0] - b.min[0];
  const d = b.max[2] - b.min[2];
  const alongX = w > d;
  const h = b.max[1] - b.min[1];
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const bars: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (const off of [-0.45, -0.15, 0.15, 0.45]) {
      const bar = new THREE.BoxGeometry(0.05, h * 0.9, 0.05);
      if (alongX) bar.translate(cx + side * (w / 2 + 0.02), h / 2, cz + off * d);
      else bar.translate(cx + off * w, h / 2, cz + side * (d / 2 + 0.02));
      bars.push(bar);
    }
  }
  return bars;
}

/** Outside the arena: broken buildings, the town beyond them, and far hills behind it, for atmosphere. */
function addScenery(scene: THREE.Scene) {
  const hillMat = new THREE.MeshStandardMaterial({ color: 0xa48c64, roughness: 1, flatShading: true });
  let seed = 42;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const hills: THREE.BufferGeometry[] = [];
  // Behind the town: broad, low ridges, pale with the haze in front of them
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + r() * 0.2;
    const dist = 215 + r() * 60;
    const rad = 45 + r() * 50;
    const hill = new THREE.ConeGeometry(rad, 22 + r() * 38, 7, 1);
    const turn = r() * Math.PI;
    hill.scale(1, 1, 0.5 + r() * 0.6).rotateY(turn).translate(Math.cos(a) * dist, 0, Math.sin(a) * dist);
    hills.push(hill);
  }
  scene.add(merged(hills, hillMat));
  addRuins(scene, tiledBox); // broken buildings (clutter.ts)
  addTown(scene, ruinSites(ruinLayout()), POWER_LINES); // the town (skyline.ts)
}

/** Moves the clouds on (`time`: seconds on any steady clock). */
export function tickSky(sky: THREE.Mesh, time: number) {
  (sky.material as THREE.ShaderMaterial).uniforms.time.value = time;
}
