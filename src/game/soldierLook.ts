// The soldiers' worn look, made in Blender (dustline_blender/soldiers/scripts/soldier_worn_look.py):
// a darker five-colour camouflage, baked to a seamless tile (models/camo_tile.webp), and cloth that
// doesn't look like plastic. Here the tile is loaded and worn in (camoTexture); withSoldierCloth then
// lays a cloth's maps on from three sides in its shader, and dirties it from the boots up.
import * as THREE from 'three';
import camoUrl from './models/camo_tile.webp?url';

let tile: HTMLImageElement | null = null;
let loading: Promise<boolean> | null = null;
const LOAD_WAIT = 15_000; // ms: how long a match waits for it

/**
 * Loads the camouflage tile (once; later calls share it). Wait for it before a match starts: the
 * soldiers' uniforms are drawn then. It never fails, nor keeps a match waiting more than LOAD_WAIT:
 * without it, the uniforms are drawn in the same colours from shapes (camoTexture).
 */
export function loadSoldierLook(): Promise<boolean> {
  loading ??= Promise.race([
    new Promise<boolean>((done) => {
      const img = new Image();
      img.onload = () => {
        tile = img;
        done(true);
      };
      img.onerror = () => {
        console.warn('The camouflage tile did not load; the uniforms are drawn without it.');
        done(false);
      };
      img.src = camoUrl;
    }),
    new Promise<boolean>((done) => setTimeout(() => done(tile !== null), LOAD_WAIT)),
  ]);
  return loading;
}

/** Whether the tile has loaded. */
export const camoTileLoaded = () => tile !== null;

/** The camouflage's colours (sRGB), as in Blender: ground, olive, earth brown, dark umber, sand. */
export const CAMO = { ground: '#625a48', olive: '#444a33', brown: '#4c3b2a', umber: '#29241e', sand: '#837863' } as const;

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Each of `n` soft round patches of `color`, up to `maxR` px, drawn wrapped so the tile stays seamless. */
function patches(g: CanvasRenderingContext2D, s: number, r: () => number, n: number, color: string, alpha: number, maxR: number) {
  g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    const x = r() * s, y = r() * s, rad = maxR * (0.3 + r() * 0.7);
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, color);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
      g.save();
      g.translate(ox, oy);
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      g.restore();
    }
  }
  g.globalAlpha = 1;
}

function specks(g: CanvasRenderingContext2D, s: number, r: () => number, n: number, colors: string[], size: number, alpha: number) {
  g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    const w = size * (0.5 + r());
    g.fillRect(r() * s, r() * s, w, w);
  }
  g.globalAlpha = 1;
}

/** Without the tile: the same colours in blotches (as the old desert camouflage was drawn). */
function blotchCamo(g: CanvasRenderingContext2D, s: number, r: () => number) {
  g.fillStyle = CAMO.ground;
  g.fillRect(0, 0, s, s);
  const blob = (color: string, n: number, size: number) => {
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const cx = r() * s, cy = r() * s;
      for (let k = 0; k < 5; k++) {
        const x = cx + (r() - 0.5) * size * 1.4, y = cy + (r() - 0.5) * size;
        const rx = size * (0.25 + r() * 0.35), ry = size * (0.2 + r() * 0.3), a = r() * Math.PI;
        for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
          g.beginPath();
          g.ellipse(x + ox, y + oy, rx, ry, a, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  };
  const k = s / 512;
  blob(CAMO.olive, 60, 40 * k);
  blob(CAMO.brown, 60, 36 * k);
  blob(CAMO.umber, 70, 10 * k);
  blob(CAMO.sand, 24, 6 * k);
}

/**
 * The uniform's camouflage, worn: the tile from Blender (or, until it has loaded, the same colours in
 * blotches), then the field's wear over it: grime and sweat stains, pale patches where the sun has
 * bleached it or it has rubbed, and `dust` (0..1) of fine sand ground in (the trousers get more).
 * 1024 px for CAMO_TILE metres; seamless. The dirt from the ground up is the shader's (withSoldierCloth).
 */
export function camoTexture(dust = 0): THREE.CanvasTexture {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const r = rng(9 + Math.round(dust * 10));
  if (tile) g.drawImage(tile, 0, 0, S, S);
  else blotchCamo(g, S, r);
  patches(g, S, r, 30, 'rgb(28,22,16)', 0.16, 150); // grime
  patches(g, S, r, 50, 'rgb(40,32,24)', 0.14, 46); // sweat and oil stains
  patches(g, S, r, 26, 'rgb(150,142,124)', 0.16, 170); // sun-bleached, rubbed
  patches(g, S, r, Math.round(8 + 36 * dust), 'rgb(156,138,104)', 0.1 + 0.14 * dust, 120); // dust in drifts
  specks(g, S, r, Math.round(5000 + 12000 * dust), ['#9a8a6a', '#b0a07e', '#3a3226'], 2, 0.12 + 0.1 * dust); // grains
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.userData.fromTile = tile !== null;
  return t;
}

// ---- The cloth's shader -------------------------------------------------------------------------

/** The dark earth the trousers and boots pick up (linear, as in Blender). */
const EARTH = new THREE.Color().setRGB(0.062, 0.047, 0.031);

const VERTEX = /* glsl */ `
varying vec3 vClothPos;
varying vec3 vClothNormal;
varying float vClothY;
`;

const FRAGMENT = /* glsl */ `
varying vec3 vClothPos;
varying vec3 vClothNormal;
varying float vClothY;
uniform vec4 clothDirt; // x: the ground's height (world), y: how high the dirt reaches, z: how dirty, w: triplanar on (1) or the UVs (0)
uniform vec3 clothEarth;
#ifdef CLOTH_TRIPLANAR
  uniform mat3 normalMatrix;
  #ifdef USE_MAP
    uniform mat3 mapTransform;
  #endif
  #ifdef USE_NORMALMAP
    uniform mat3 normalMapTransform;
  #endif
  #ifdef USE_ROUGHNESSMAP
    uniform mat3 roughnessMapTransform;
  #endif
  // Each side's share of the blend. A share under 2% is dropped (and the rest scaled back up to the
  // whole), so it isn't sampled at all: most of a part faces mostly one way, where one projection is
  // read instead of three (it was about 1 ms a frame with soldiers filling the screen).
  vec3 clothWeights() {
    vec3 w = pow(abs(normalize(vClothNormal)), vec3(4.0));
    w /= w.x + w.y + w.z;
    w *= step(vec3(0.02), w);
    return w / (w.x + w.y + w.z);
  }
  // The three projections, as projectUVs lays them (x: zy, y: xz, z: xy), each mirrored on one
  // side so its tangent frame is right-handed (u across, v up, the face's normal out)
  void clothUVs(out vec2 ux, out vec2 uy, out vec2 uz) {
    vec3 n = vClothNormal, p = vClothPos;
    vec3 s = vec3(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0, n.z < 0.0 ? -1.0 : 1.0);
    ux = vec2(-p.z * s.x, p.y);
    uy = vec2(-p.x * s.y, p.z);
    uz = vec2(p.x * s.z, p.y);
  }
  // A projection's texel, only where it has a share. The UVs' slopes (for the mipmap) are taken
  // before the branch: inside one that differs between neighbouring pixels there are none.
  vec4 clothTap(sampler2D t, vec2 uv, float w) {
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    vec4 c = vec4(0.0);
    if (w > 0.0) c = w * textureGrad(t, uv, dx, dy);
    return c;
  }
  vec4 clothSample(sampler2D t, mat3 tr) {
    vec2 ux, uy, uz;
    clothUVs(ux, uy, uz);
    vec3 w = clothWeights();
    return clothTap(t, (tr * vec3(ux, 1.0)).xy, w.x) + clothTap(t, (tr * vec3(uy, 1.0)).xy, w.y) + clothTap(t, (tr * vec3(uz, 1.0)).xy, w.z);
  }
#endif
float clothHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float clothNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(clothHash(i), clothHash(i + vec3(1, 0, 0)), f.x), mix(clothHash(i + vec3(0, 1, 0)), clothHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(clothHash(i + vec3(0, 0, 1)), clothHash(i + vec3(1, 0, 1)), f.x), mix(clothHash(i + vec3(0, 1, 1)), clothHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`;

const MAP = /* glsl */ `
#ifdef USE_MAP
  #ifdef CLOTH_TRIPLANAR
    diffuseColor *= clothSample(map, mapTransform);
  #else
    diffuseColor *= texture2D(map, vMapUv);
  #endif
#endif
if (clothDirt.z > 0.0) {
  // Dirt from the ground up: dark earth, thickest at the boots, its edge ragged
  float ragged = clothNoise(vClothPos * 9.0) * 0.6 + clothNoise(vClothPos * 31.0) * 0.4;
  float up = 1.0 - smoothstep(0.0, clothDirt.y, vClothY - clothDirt.x + (ragged - 0.5) * 0.35 * clothDirt.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, clothEarth * (0.8 + 0.4 * ragged), clothDirt.z * up);
}
`;

const ROUGHNESS = /* glsl */ `
float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  #ifdef CLOTH_TRIPLANAR
    roughnessFactor *= clothSample(roughnessMap, roughnessMapTransform).g;
  #else
    roughnessFactor *= texture2D(roughnessMap, vRoughnessMapUv).g;
  #endif
#endif
`;

// Each projection's tangent-space normal turned into the part's space and added to the surface's
// normal (a "UDN" blend), the three blended, then into view space
const NORMAL = /* glsl */ `
#if defined(CLOTH_TRIPLANAR) && defined(USE_NORMALMAP_TANGENTSPACE)
  {
    vec2 ux, uy, uz;
    clothUVs(ux, uy, uz);
    vec3 w = clothWeights();
    vec3 n = normalize(vClothNormal);
    vec3 s = vec3(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0, n.z < 0.0 ? -1.0 : 1.0);
    // (each weighted already: clothTap; a projection with no share adds nothing)
    vec2 tx = (clothTap(normalMap, (normalMapTransform * vec3(ux, 1.0)).xy, w.x).xy * 2.0 - w.x) * normalScale;
    vec2 ty = (clothTap(normalMap, (normalMapTransform * vec3(uy, 1.0)).xy, w.y).xy * 2.0 - w.y) * normalScale;
    vec2 tz = (clothTap(normalMap, (normalMapTransform * vec3(uz, 1.0)).xy, w.z).xy * 2.0 - w.z) * normalScale;
    vec3 o = n
      + (tx.x * vec3(0.0, 0.0, -s.x) + tx.y * vec3(0.0, 1.0, 0.0))
      + (ty.x * vec3(-s.y, 0.0, 0.0) + ty.y * vec3(0.0, 0.0, 1.0))
      + (tz.x * vec3(s.z, 0.0, 0.0) + tz.y * vec3(0.0, 1.0, 0.0));
    normal = normalize(normalMatrix * o) * faceDirection;
  }
#else
  #include <normal_fragment_maps>
#endif
`;

export interface ClothLook {
  /** Lay the maps on from three sides in the shader (a rigid part), not by the shape's UVs. */
  triplanar?: boolean;
  /** How high (m) the dirt from the ground reaches, and how dirty (0..1). */
  dirtUp?: number;
  dirt?: number;
}

/**
 * The soldiers' cloth, as in Blender. `triplanar`: its colour, normal and roughness maps are laid on
 * from three sides in the part's own space and blended where they meet, so they don't stretch or
 * seam on rounded shapes (box-projected UVs, PartBuilder, smear across a rounded edge). Only for parts
 * that don't change shape (the soldier's, not the first-person sleeves). `dirt`: dark earth rising
 * from the ground `dirtUp` metres, ragged; the ground's height is the returned uniform's `x`, which the
 * soldier keeps at his feet. The same program serves every soldier: only the uniforms differ.
 */
export function withSoldierCloth<M extends THREE.MeshStandardMaterial>(m: M, look: ClothLook = {}): { material: M; ground: THREE.Vector4 } {
  const tri = look.triplanar ?? true;
  const dirt = new THREE.Vector4(0, look.dirtUp ?? 0.3, look.dirt ?? 0, tri ? 1 : 0);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.clothDirt = { value: dirt };
    shader.uniforms.clothEarth = { value: EARTH };
    if (tri) shader.defines = { ...shader.defines, CLOTH_TRIPLANAR: '' };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERTEX)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvClothPos = position;\nvClothNormal = normal;\nvClothY = (modelMatrix * vec4(position, 1.0)).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAGMENT)
      .replace('#include <map_fragment>', MAP)
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace('#include <normal_fragment_maps>', NORMAL);
  };
  m.customProgramCacheKey = () => `soldier-cloth-${tri ? 1 : 0}`;
  return { material: m, ground: dirt };
}

/**
 * A cloth material that doesn't look like plastic: a soft sheen at grazing angles, little specular.
 * (As Blender's cloth: sheen 0.22, tinted warm; specular 0.2 of the usual.)
 */
export function clothMaterial(color: THREE.ColorRepresentation, roughness = 0.92, sheen = 0.22): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    sheen: 1,
    sheenColor: new THREE.Color().setRGB(0.75 * sheen, 0.7 * sheen, 0.6 * sheen),
    sheenRoughness: 0.75,
    specularIntensity: 0.4,
  });
}
