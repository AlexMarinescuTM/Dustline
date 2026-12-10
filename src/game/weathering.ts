// Weathering for the level: grime, run-off and dust worked out in each material's shader from the
// world position, so it never repeats with the texture underneath and costs no extra texture.
//
// - Grime: broad, uneven darker patches over everything.
// - Run-off: dark streaks down the walls, as rain and dirty water leave on concrete and steel.
// - Dust: sand settled on every face that looks up, and blown up against the foot of every wall.
// - Contact shade: the foot of a wall is darker where less sky reaches (this was addBaseShading).
//
// normalFromTexture turns a drawn texture into a normal map, its light parts raised, so the block
// joints, the corrugation, the planks and the cracks catch the light.
import * as THREE from 'three';

export interface Weather {
  grime: number; // 0..1: how dark the grime patches get
  streaks: number; // 0..1: how dark the run-off streaks get
  dust: number; // 0..1: how much sand settles on top faces and at the foot
  base: number; // how dark the very foot gets (contact shade), 0..1
}

export const WEATHER: Record<'wall' | 'concrete' | 'crate' | 'sandbag' | 'barrier' | 'container' | 'ruin' | 'ground', Weather> = {
  wall: { grime: 0.35, streaks: 0.45, dust: 0.55, base: 0.38 },
  concrete: { grime: 0.3, streaks: 0.45, dust: 0.6, base: 0.38 },
  crate: { grime: 0.3, streaks: 0.15, dust: 0.7, base: 0.38 },
  sandbag: { grime: 0.25, streaks: 0, dust: 0.5, base: 0.3 },
  barrier: { grime: 0.35, streaks: 0.4, dust: 0.6, base: 0.38 },
  container: { grime: 0.35, streaks: 0.55, dust: 0.65, base: 0.38 },
  ruin: { grime: 0.5, streaks: 0.6, dust: 0.4, base: 0.2 },
  ground: { grime: 0.3, streaks: 0, dust: 0, base: 0 },
};

const NOISE = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
uniform vec4 weather; // grime, streaks, dust, base
float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), f.x), mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), f.x), mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float wFbm(vec3 x) { return 0.5 * wNoise(x) + 0.3 * wNoise(x * 2.03 + 7.1) + 0.2 * wNoise(x * 4.11 + 3.7); }
`;

// World position and normal, instanced meshes included
const WORLD_VERTEX = /* glsl */ `
{
  vec4 wPos = vec4(transformed, 1.0);
  vec3 wNor = objectNormal;
  #ifdef USE_INSTANCING
    wPos = instanceMatrix * wPos;
    wNor = mat3(instanceMatrix) * wNor;
  #endif
  vWorldPos = (modelMatrix * wPos).xyz;
  vWorldNormal = mat3(modelMatrix) * wNor;
}
`;

const APPLY = /* glsl */ `
{
  vec3 wp = vWorldPos;
  vec3 wn = normalize(vWorldNormal);
  // Grime: broad patches, a few metres across
  float g = wFbm(wp * 0.45);
  diffuseColor.rgb *= 1.0 - weather.x * smoothstep(0.35, 0.8, g);
  float vertical = 1.0 - abs(wn.y);
  // (Each part is skipped where it is 0, as on the ground: the same for every pixel, so it's cheap)
  if (weather.y > 0.0) {
    // Run-off: on walls, long streaks down the face (stretched in height)
    float along = dot(wp.xz, vec2(-wn.z, wn.x)); // across the face
    float s = wNoise(vec3(along * 3.1, wp.y * 0.22, along * 0.7)) * wNoise(vec3(along * 11.0, wp.y * 0.5, 1.7));
    diffuseColor.rgb *= 1.0 - weather.y * vertical * smoothstep(0.18, 0.55, s) * 0.6;
  }
  if (weather.z > 0.0) {
    // Dust: sand on faces that look up, in uneven drifts, and blown against the foot of the walls
    vec3 sand = vec3(0.62, 0.5, 0.34);
    float up = smoothstep(0.55, 0.95, wn.y) * smoothstep(0.3, 0.7, wFbm(wp * 1.7 + 11.0));
    float foot = (1.0 - smoothstep(0.0, 0.55 + 0.35 * wNoise(wp * 2.3), wp.y)) * vertical;
    diffuseColor.rgb = mix(diffuseColor.rgb, sand * (0.85 + 0.3 * wNoise(wp * 9.0)), weather.z * clamp(up * 0.75 + foot * 0.7, 0.0, 0.9));
  }
  // Contact shade at the very foot
  diffuseColor.rgb *= mix(1.0 - weather.w, 1.0, smoothstep(0.0, 0.9, wp.y));
}
`;

/**
 * Weathers a level material (see the top of this file). Its shader gets world-space position and
 * normal; `w` sets how strong each part is.
 */
export function weather<M extends THREE.MeshStandardMaterial>(m: M, w: Weather, key: string): M {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.weather = { value: new THREE.Vector4(w.grime, w.streaks, w.dust, w.base) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNormal;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\n' + WORLD_VERTEX,
      );
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE).replace('#include <map_fragment>', '#include <map_fragment>\n' + APPLY);
  };
  m.customProgramCacheKey = () => 'weather-' + key;
  return m;
}

/**
 * A normal map from a drawn (canvas) texture: its brightness taken as height, so light parts stand
 * out and dark lines (joints, cracks, grooves) sink in. Same size and wrapping as the texture.
 */
export function normalFromTexture(tex: THREE.Texture, strength: number, blur = 1): THREE.DataTexture {
  const src = tex.image as HTMLCanvasElement;
  const w = src.width, h = src.height;
  const px = src.getContext('2d')!.getImageData(0, 0, w, h).data;
  let height = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) height[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
  const at = (a: Float32Array, x: number, y: number) => a[((y + h) % h) * w + ((x + w) % w)];
  for (let k = 0; k < blur; k++) {
    // A small blur, wrapped, so speckle doesn't become noise in the normals
    const b = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) b[y * w + x] = (at(height, x, y) * 4 + at(height, x - 1, y) + at(height, x + 1, y) + at(height, x, y - 1) + at(height, x, y + 1)) / 8;
    height = b;
  }
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Canvas rows run top to bottom, texture v bottom to top (flipY): so +y in the image is -v
      const dx = (at(height, x + 1, y) - at(height, x - 1, y)) * strength;
      const dy = (at(height, x, y - 1) - at(height, x, y + 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = ((h - 1 - y) * w + x) * 4; // bottom row first, as the canvas texture is shown (flipY)
      d[o] = (-dx / len) * 127.5 + 127.5;
      d[o + 1] = (-dy / len) * 127.5 + 127.5;
      d[o + 2] = (1 / len) * 127.5 + 127.5;
      d[o + 3] = 255;
    }
  const n = new THREE.DataTexture(d, w, h);
  n.flipY = false;
  n.wrapS = tex.wrapS;
  n.wrapT = tex.wrapT;
  n.repeat.copy(tex.repeat);
  n.generateMipmaps = true;
  n.minFilter = THREE.LinearMipmapLinearFilter;
  n.magFilter = THREE.LinearFilter;
  n.anisotropy = 8;
  n.needsUpdate = true;
  return n;
}
