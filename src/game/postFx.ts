// Post effects: ambient occlusion, motion blur, the scope's blur and bloom, drawn from an off-screen picture of the frame.
//
// Without them, every material tone maps and grades its own colour (grade.ts) and draws straight
// onto the screen. With them, the frame is first drawn into an off-screen picture that keeps the
// full range of light (half floats, 4× multisampled for smooth edges, linear colour), then:
//
// 1. Ambient occlusion (after the world, before the gun and hands): three.js's GTAO works out how
//    much of the sky each point can see from the depth of the picture, at half resolution, and
//    darkens the creases: where a crate stands against a container, the foot of every wall, inside
//    corners, under ledges. Real ambient occlusion only hides light that comes from all around (sky
//    and bounce), not the sun, so it is weaker on bright, sunlit points; and it fades into the haze
//    with distance. The gun and hands are drawn after it, so they are never darkened by the world.
// 1b. Motion blur (after the world, before the gun and hands): the camera's motion blur of GPU Gems 3,
//    ch. 27 (Rosado). Each pixel's place in the world comes back from the picture's depth, is seen
//    from where the camera was the frame before, and the pixel is blurred along the line between
//    the two, so turning and moving smear the world the way a camera's exposure does. Only the
//    camera's own motion blurs: other soldiers moving across a still view don't (that needs every
//    mesh drawn a second time for its velocity, which the game doesn't do). The blur is as long as
//    an exposure of `MOTION_BLUR.shutter` would make it, at any frame rate, and never longer than
//    `MOTION_BLUR.maxLength`; a change of zoom (aiming, the scope) doesn't blur. The gun and hands
//    are drawn after it, sharp, as your eyes follow them.
// 2. Bloom (the final pass): a soft glow round the brightest things (muzzle flashes, blasts, the
//    sun), the way bright light spreads in a camera lens and in the eye. Built the way Call of Duty:
//    Advanced Warfare's is (Jimenez, SIGGRAPH 2014): the picture is halved again and again with a
//    13-tap filter (the first halving weighted so single bright pixels don't flicker), then added
//    back up with a 3×3 tent filter, and a small share of the result is mixed in. No threshold: every
//    bright pixel glows in proportion to how bright it is, so it stays subtle except on real light.
// 3. Scope blur (after the world, before the gun and hands): while looking through the sniper's
//    scope the eye is focused through it, so the world round the scope is softly blurred: the
//    picture is halved, blurred across and down (a Gaussian) and mixed back over the world, as far
//    as the scope is up. The gun and the scope's own picture are drawn after it, sharp.
// 4. The final pass tone maps with the same graded curve as the materials do (CustomToneMapping,
//    grade.ts), turns the colour to sRGB and draws the film grain and vignette, onto the screen.
//
// A few materials skip tone mapping (the sights' dots). Drawn straight they set `toneMapped: false`;
// here they mark their pixels instead (`markUntoned`): they write 0 to the picture's alpha, and the
// final pass leaves those pixels as they are.
import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FILM, FILM_GLSL } from './grade';

export interface PostFxOptions {
  ao: boolean;
  bloom: boolean;
  motionBlur?: boolean;
}

/** How the ambient occlusion looks. */
export const AO = {
  radius: 1.5, // metres it looks round each point
  strength: 1, // 0: none, 1: full
  contrast: 1.7, // a power on the occlusion: deeper in the creases, the open faces left alone
  sunlit: 0.35, // how much weaker it is on the brightest, sunlit points (0: the same)
  fade: [35, 120] as [number, number], // metres over which it fades out into the haze
};

/** How the motion blur looks. */
export const MOTION_BLUR = {
  shutter: 1 / 120, // the exposure (s): half a frame at 60 FPS, a film camera's 180° shutter
  maxLength: 0.06, // the longest blur, as a share of the picture's height (a fast flick)
  samples: 8, // along the blur (shifted per pixel, so the steps don't show)
  jump: 1.5, // metres the camera can move in a frame before it counts as a jump (a respawn): no blur then
};

/** How the bloom looks. */
export const BLOOM = {
  strength: 0.06, // the share of the glow mixed into the picture
  levels: 6, // how many times the picture is halved
  radius: 0.0055, // the tent filter's reach as a share of the picture's height, when adding back up
};

/** How the world round the scope is blurred while looking through it. */
export const SCOPE_BLUR = {
  sigma: 0.0035, // the Gaussian's spread, as a share of the picture's height
  strength: 1, // how much of the blurred picture replaces the sharp one, fully scoped
};

const tmpPos = new THREE.Vector3();

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// The picture blurred along each pixel's motion on the screen since the last frame (the camera's)
const MOTION_BLUR_FRAG = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform mat4 clipToWorld; // this frame's: screen and depth back to the world
  uniform mat4 prevViewProj; // the world onto the screen as the camera was the frame before (this frame's zoom)
  uniform float scale; // the exposure over the frame's time
  uniform float maxLength; // share of the height
  uniform float aspect;
  uniform vec2 size; // pixels
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D(tColor, vUv);
    float d = texture2D(tDepth, vUv).x;
    vec4 world = clipToWorld * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    world /= world.w;
    vec4 prev = prevViewProj * world;
    // behind the camera the frame before: no line to blur along
    if (prev.w < 1e-4) { gl_FragColor = c; return; }
    vec2 v = (vUv - (prev.xy / prev.w * 0.5 + 0.5)) * scale;
    float len = length(v * vec2(aspect, 1.0));
    if (len > maxLength) v *= maxLength / len;
    if (len * size.y < 0.5) { gl_FragColor = c; return; } // under half a pixel
    // interleaved gradient noise (Jimenez): a different start along the line at each pixel
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 sum = vec3(0.0);
    for (int i = 0; i < SAMPLES; i++) {
      float t = (float(i) + n) / float(SAMPLES) - 0.5;
      sum += texture2D(tColor, vUv + v * t).rgb;
    }
    gl_FragColor = vec4(sum / float(SAMPLES), c.a); // the pixel's own alpha: the untoned marks stay
  }`;

const COPY_WITH_ALPHA = /* glsl */ `
  uniform sampler2D tSource;
  varying vec2 vUv;
  void main() { gl_FragColor = texture2D(tSource, vUv); }`;

// --- Untoned materials --------------------------------------------------------------------

const untoned = new Set<THREE.Material>();
let untonedOn = false;

function setUntoned(m: THREE.Material, on: boolean) {
  m.toneMapped = false; // drawn straight: no tone mapping (off-screen nothing tone maps anyway)
  m.blending = on ? THREE.NoBlending : THREE.NormalBlending; // NoBlending: three then writes the alpha as it is
  m.opacity = on ? 0 : 1; // the mark: alpha 0 in the off-screen picture
  m.needsUpdate = true;
}

/** A material that keeps its colour as it is, never tone mapped or graded (an opaque, unlit material). */
export function markUntoned<M extends THREE.Material>(m: M): M {
  untoned.add(m);
  setUntoned(m, untonedOn);
  return m;
}

// --- See-through layers ------------------------------------------------------------------

// A faint layer over the picture (the sight's glass) is blended after tone mapping when drawn
// straight, but before it here, in linear light: the same opacity then counts for much more against a
// dark background. Such a layer gives the opacity it should have here, to look as it did.
const layers = new Map<THREE.Material, [number, number]>();

/** A see-through material whose `opacity` is `offscreen` with the post effects on (it is as made otherwise). */
export function markLayer<M extends THREE.Material>(m: M, offscreen: number): M {
  layers.set(m, [m.opacity, offscreen]);
  m.opacity = untonedOn ? offscreen : m.opacity;
  return m;
}

const setLayers = (on: boolean) => layers.forEach(([straight, offscreen], m) => (m.opacity = on ? offscreen : straight));

// A light source drawn as a picture (the muzzle flash) skips tone mapping when drawn straight, to
// stay bright. Here everything is tone mapped, so its hot core is made as bright as real fire
// instead: each pixel is brightened by how bright it already is (the faint glow round it stays as
// it was, so the sprite's edge never shows), the core comes out white-hot and the bloom spreads from
// it. One uniform shared by every such material: 0 drawn straight.
const brightBoost = { value: 0 };
const BRIGHT_SCALE = 2; // how many times brighter the hottest pixels get, at most

/** An unlit, additive light source (a flame) whose hot core is drawn brighter with the post effects on. */
export function markBright<M extends THREE.Material>(m: M): M {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.brightBoost = brightBoost;
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float brightBoost;\nvoid main() {')
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        float heat = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)) * gl_FragColor.a;
        gl_FragColor.rgb *= 1.0 + brightBoost * smoothstep(0.35, 0.9, heat);`,
      );
  };
  return m;
}

/** Switches every mark to drawing off-screen (`on`, while a PostFx exists) or straight to the screen. */
export function setOffscreenMarks(on: boolean) {
  untonedOn = on;
  for (const m of untoned) setUntoned(m, on);
  setLayers(on);
  brightBoost.value = on ? BRIGHT_SCALE - 1 : 0;
}

/** A match can fail partway through assembling the weapon, before its scene is reachable. */
export function clearOffscreenMarks() {
  setOffscreenMarks(false);
  untoned.clear();
  layers.clear();
}

/** Forgets a material marked with markUntoned or markLayer (when it is disposed). */
export function unmark(m: THREE.Material) {
  untoned.delete(m);
  layers.delete(m);
}

// --- Shaders --------------------------------------------------------------------------------

/** Multiplied onto the picture: the ambient occlusion, faded on sunlit points and into the haze. */
const AO_APPLY = /* glsl */ `
  #include <packing>
  uniform sampler2D tAo, tDepth, tColor;
  uniform float strength, sunlit, cameraNear, cameraFar, fadeNear, fadeFar;
  varying vec2 vUv;
  void main() {
    float depth = texture2D(tDepth, vUv).r;
    if (depth >= 1.0) { gl_FragColor = vec4(1.0); return; } // the sky
    float ao = texture2D(tAo, vUv).r;
    float dist = -perspectiveDepthToViewZ(depth, cameraNear, cameraFar);
    ao = mix(ao, 1.0, smoothstep(fadeNear, fadeFar, dist));
    #ifdef SUNLIT
      // Bright points are mostly lit by the sun, which ambient occlusion doesn't hide
      float l = dot(texture2D(tColor, vUv).rgb, vec3(0.2126, 0.7152, 0.0722));
      ao = mix(ao, 1.0, sunlit * smoothstep(0.12, 0.6, l));
    #endif
    gl_FragColor = vec4(vec3(mix(1.0, ao, strength)), 1.0);
  }`;

/** One halving of the bloom chain: Jimenez's 13 taps, the first halving weighted against fireflies. */
const DOWNSAMPLE = /* glsl */ `
  uniform sampler2D tSource;
  uniform vec2 texel; // the source's texel size
  varying vec2 vUv;
  vec3 tap(vec2 o) { return min(texture2D(tSource, vUv + o * texel).rgb, vec3(64.0)); }
  float weight(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
  void main() {
    vec3 a = tap(vec2(-2, 2)), b = tap(vec2(0, 2)), c = tap(vec2(2, 2));
    vec3 d = tap(vec2(-2, 0)), e = tap(vec2(0, 0)), f = tap(vec2(2, 0));
    vec3 g = tap(vec2(-2, -2)), h = tap(vec2(0, -2)), i = tap(vec2(2, -2));
    vec3 j = tap(vec2(-1, 1)), k = tap(vec2(1, 1)), l = tap(vec2(-1, -1)), m = tap(vec2(1, -1));
    #ifdef FIRST
      // Karis average: each group of four weighted by 1 / (1 + brightness)
      vec3 g0 = (a + b + d + e) * 0.25, g1 = (b + c + e + f) * 0.25, g2 = (d + e + g + h) * 0.25, g3 = (e + f + h + i) * 0.25, g4 = (j + k + l + m) * 0.25;
      float w0 = weight(g0) * 0.125, w1 = weight(g1) * 0.125, w2 = weight(g2) * 0.125, w3 = weight(g3) * 0.125, w4 = weight(g4) * 0.5;
      vec3 sum = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
    #else
      vec3 sum = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
    #endif
    gl_FragColor = vec4(max(sum, vec3(0.0001)), 1.0);
  }`;

/** One step back up the chain: a 3×3 tent filter, added onto the next larger level. */
const UPSAMPLE = /* glsl */ `
  uniform sampler2D tSource;
  uniform vec2 radius; // in uv
  varying vec2 vUv;
  vec3 tap(float x, float y) { return texture2D(tSource, vUv + vec2(x, y) * radius).rgb; }
  void main() {
    vec3 sum = tap(0.0, 0.0) * 4.0
      + (tap(0.0, 1.0) + tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0)) * 2.0
      + tap(-1.0, 1.0) + tap(1.0, 1.0) + tap(-1.0, -1.0) + tap(1.0, -1.0);
    gl_FragColor = vec4(sum / 16.0, 1.0);
  }`;

/** Halves the picture (one bilinear tap between four pixels) for the scope blur. */
const COPY = /* glsl */ `
  uniform sampler2D tSource;
  varying vec2 vUv;
  void main() { gl_FragColor = vec4(texture2D(tSource, vUv).rgb, 1.0); }`;

/** One direction of the scope blur: 9 taps of a Gaussian (σ = 2 taps), `step` apart. */
const GAUSS = /* glsl */ `
  uniform sampler2D tSource;
  uniform vec2 step; // between taps, in uv
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(tSource, vUv).rgb * 0.2042;
    sum += (texture2D(tSource, vUv + step).rgb + texture2D(tSource, vUv - step).rgb) * 0.1802;
    sum += (texture2D(tSource, vUv + step * 2.0).rgb + texture2D(tSource, vUv - step * 2.0).rgb) * 0.1238;
    sum += (texture2D(tSource, vUv + step * 3.0).rgb + texture2D(tSource, vUv - step * 3.0).rgb) * 0.0663;
    sum += (texture2D(tSource, vUv + step * 4.0).rgb + texture2D(tSource, vUv - step * 4.0).rgb) * 0.0276;
    gl_FragColor = vec4(sum, 1.0);
  }`;

/** Lays the blurred picture over the world, `amount` of it (the picture's alpha, its marks, kept). */
const BLEND = /* glsl */ `
  uniform sampler2D tSource;
  uniform float amount;
  varying vec2 vUv;
  void main() { gl_FragColor = vec4(texture2D(tSource, vUv).rgb, amount); }`;

/** The final pass: bloom, the graded tone mapping, sRGB, and the film grain and vignette. */
const FINAL = /* glsl */ `
  uniform sampler2D tScene, tBloom;
  uniform float bloomStrength;
  varying vec2 vUv;
  #include <tonemapping_pars_fragment>
  // (sRGBTransferOETF comes with every ShaderMaterial)
  ${FILM_GLSL}
  void main() {
    vec4 scene = texture2D(tScene, vUv);
    vec3 c = scene.rgb;
    #ifdef BLOOM
      // (each level added back up carries the whole picture's light once: divide by how many)
      c = mix(c, texture2D(tBloom, vUv).rgb / float(BLOOM_LEVELS), bloomStrength);
    #endif
    vec3 toned = CustomToneMapping(max(c, vec3(0.0)));
    // Pixels marked untoned (alpha 0) keep their colour, as drawn straight they would
    c = mix(clamp(scene.rgb, 0.0, 1.0), toned, clamp(scene.a, 0.0, 1.0));
    c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
    c = clamp(c * 2.0 * filmOverlay(vUv), 0.0, 1.0);
    gl_FragColor = vec4(c, 1.0);
  }`;

// --- The pipeline -----------------------------------------------------------------------------

/** Whether this browser can draw into a half-float picture (WebGL 2 with float colour buffers). */
export function postFxSupported(renderer: THREE.WebGLRenderer): boolean {
  const ext = renderer.extensions;
  return renderer.capabilities.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
}

export class PostFx {
  /** The off-screen picture the frame is drawn into. */
  readonly target: THREE.WebGLRenderTarget;
  private gtao: GTAOPass | null = null;
  private aoMaterial: THREE.ShaderMaterial | null = null;
  private down: THREE.ShaderMaterial[] = [];
  private up: THREE.ShaderMaterial | null = null;
  private mips: THREE.WebGLRenderTarget[] = [];
  private final: THREE.ShaderMaterial;
  /** The scope blur's two half-size pictures, and its passes (made when first wanted). */
  private blurTargets: THREE.WebGLRenderTarget[] = [];
  private blurCopy: THREE.ShaderMaterial | null = null;
  private blurGauss: THREE.ShaderMaterial | null = null;
  private blurBlend: THREE.ShaderMaterial | null = null;
  /** The motion blur's picture and its passes. */
  private motionTarget: THREE.WebGLRenderTarget | null = null;
  private motionMaterial: THREE.ShaderMaterial | null = null;
  private motionCopy: THREE.ShaderMaterial | null = null;
  private prevView = new THREE.Matrix4(); // the camera's view the frame before (world to camera)
  private prevPos = new THREE.Vector3();
  private hasPrev = false;
  private quad = new FullScreenQuad();
  private width = 1;
  private height = 1;

  constructor(
    private renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    readonly options: PostFxOptions,
  ) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      // The game already caps device pixel ratio; 2× MSAA is a better bandwidth tradeoff for this
      // full-resolution half-float target than 4×.
      samples: 2,
      depthTexture: new THREE.DepthTexture(1, 1),
    });
    if (options.ao) {
      this.gtao = new GTAOPass(scene, camera, 1, 1, { depthTexture: this.target.depthTexture ?? undefined });
      this.gtao.updateGtaoMaterial({ radius: AO.radius, distanceExponent: 1, thickness: 1, scale: AO.contrast, samples: 16 });
      this.gtao.output = GTAOPass.OUTPUT.Off; // keep its result (pdRenderTarget) for AO_APPLY
      // Sampling the picture while drawing into it is only safe with a separate resolve (no
      // multisampled-render-to-texture extension); without it, AO skips the sunlit fade
      const sunlit = !renderer.extensions.has('EXT_multisampled_render_to_texture');
      this.aoMaterial = new THREE.ShaderMaterial({
        uniforms: {
          tAo: { value: this.gtao.pdRenderTarget.texture },
          tDepth: { value: this.target.depthTexture },
          tColor: { value: this.target.texture },
          strength: { value: AO.strength },
          sunlit: { value: AO.sunlit },
          cameraNear: { value: camera.near },
          cameraFar: { value: camera.far },
          fadeNear: { value: AO.fade[0] },
          fadeFar: { value: AO.fade[1] },
        },
        defines: sunlit ? { SUNLIT: '' } : {},
        vertexShader: QUAD_VERTEX,
        fragmentShader: AO_APPLY,
        depthTest: false,
        depthWrite: false,
        // picture × ao (and its alpha × 1, so the marks stay)
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.ZeroFactor,
      });
    }
    if (options.motionBlur) {
      this.motionTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      this.motionMaterial = new THREE.ShaderMaterial({
        uniforms: {
          tColor: { value: this.target.texture },
          tDepth: { value: this.target.depthTexture },
          clipToWorld: { value: new THREE.Matrix4() },
          prevViewProj: { value: new THREE.Matrix4() },
          scale: { value: 1 },
          maxLength: { value: MOTION_BLUR.maxLength },
          aspect: { value: 16 / 9 },
          size: { value: new THREE.Vector2(1, 1) },
        },
        defines: { SAMPLES: MOTION_BLUR.samples },
        vertexShader: QUAD_VERTEX,
        fragmentShader: MOTION_BLUR_FRAG,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      });
      this.motionCopy = new THREE.ShaderMaterial({
        uniforms: { tSource: { value: this.motionTarget.texture } },
        vertexShader: QUAD_VERTEX,
        fragmentShader: COPY_WITH_ALPHA,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending, // the alpha as it is (the untoned marks)
      });
    }
    if (options.bloom) {
      for (let i = 0; i < BLOOM.levels; i++) {
        this.mips.push(new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
        this.down.push(
          new THREE.ShaderMaterial({
            uniforms: { tSource: { value: null }, texel: { value: new THREE.Vector2() } },
            defines: i === 0 ? { FIRST: '' } : {},
            vertexShader: QUAD_VERTEX,
            fragmentShader: DOWNSAMPLE,
            depthTest: false,
            depthWrite: false,
            blending: THREE.NoBlending,
          }),
        );
      }
      this.up = new THREE.ShaderMaterial({
        uniforms: { tSource: { value: null }, radius: { value: new THREE.Vector2() } },
        vertexShader: QUAD_VERTEX,
        fragmentShader: UPSAMPLE,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
    }
    this.final = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: this.target.texture },
        tBloom: { value: this.mips[0]?.texture ?? null },
        bloomStrength: { value: BLOOM.strength },
        toneMappingExposure: { value: renderer.toneMappingExposure },
        seed: { value: 0 },
        grain: { value: FILM.grain },
        vignette: { value: FILM.vignette },
        aspect: { value: 16 / 9 },
      },
      defines: options.bloom ? { BLOOM: '', BLOOM_LEVELS: BLOOM.levels } : {},
      vertexShader: QUAD_VERTEX,
      fragmentShader: FINAL,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    setOffscreenMarks(true);
  }

  /** The size of the canvas's drawing buffer, in device pixels. */
  setSize(width: number, height: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.target.setSize(this.width, this.height);
    this.gtao?.setSize(Math.ceil(this.width / 2), Math.ceil(this.height / 2));
    let w = this.width, h = this.height;
    this.mips.forEach((m, i) => {
      w = Math.max(1, Math.ceil(w / 2));
      h = Math.max(1, Math.ceil(h / 2));
      m.setSize(w, h);
      // Each halving reads the level above it (or the picture), at that level's texel size
      const src = i === 0 ? [this.width, this.height] : [this.mips[i - 1].width, this.mips[i - 1].height];
      this.down[i].uniforms.texel.value.set(1 / src[0], 1 / src[1]);
    });
    this.final.uniforms.aspect.value = this.width / this.height;
    for (const t of this.blurTargets) t.setSize(Math.ceil(this.width / 2), Math.ceil(this.height / 2));
    this.motionTarget?.setSize(this.width, this.height);
    if (this.motionMaterial) {
      this.motionMaterial.uniforms.aspect.value = this.width / this.height;
      this.motionMaterial.uniforms.size.value.set(this.width, this.height);
    }
  }

  /** Starts a frame: everything drawn from here goes into the off-screen picture. */
  begin() {
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
  }

  /** Darkens the world's creases (after the world is drawn, before the gun and hands). */
  applyAo() {
    if (!this.gtao || !this.aoMaterial) return;
    const r = this.renderer;
    const none = null as unknown as THREE.WebGLRenderTarget; // its output is Off: it writes only to its own targets
    this.gtao.render(r, none, none, 0, false); // reads the picture's depth (resolved after the world)
    const u = this.aoMaterial.uniforms;
    u.cameraNear.value = this.camera.near;
    u.cameraFar.value = this.camera.far;
    r.setRenderTarget(this.target);
    this.quad.material = this.aoMaterial;
    this.quad.render(r);
  }

  /**
   * Blurs the world drawn so far, `amount` (0..1) of the way: the scope blur, while looking
   * through the sniper's scope (after the world and its AO, before the gun and hands).
   */
  blurWorld(amount: number) {
    if (amount <= 0.001) return;
    const r = this.renderer;
    if (!this.blurGauss) {
      const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, blend?: Partial<THREE.ShaderMaterial>) =>
        Object.assign(new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VERTEX, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending }), blend);
      const w = Math.ceil(this.width / 2), h = Math.ceil(this.height / 2);
      this.blurTargets = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }));
      this.blurCopy = pass(COPY, { tSource: { value: null } });
      this.blurGauss = pass(GAUSS, { tSource: { value: null }, step: { value: new THREE.Vector2() } });
      // colour: blurred × amount + world × (1 − amount); alpha: the world's (its marks) kept
      this.blurBlend = pass(BLEND, { tSource: { value: null }, amount: { value: 0 } }, {
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      });
    }
    const [a, b] = this.blurTargets;
    // Halve the picture...
    this.blurCopy!.uniforms.tSource.value = this.target.texture;
    r.setRenderTarget(a);
    this.quad.material = this.blurCopy!;
    this.quad.render(r);
    // ...blur it across, then down (σ a share of the height, so the same at any resolution)...
    const g = this.blurGauss.uniforms;
    const stepUv = SCOPE_BLUR.sigma / 2; // σ is 2 taps
    this.quad.material = this.blurGauss;
    g.tSource.value = a.texture;
    g.step.value.set((stepUv * this.height) / this.width, 0);
    r.setRenderTarget(b);
    this.quad.render(r);
    g.tSource.value = b.texture;
    g.step.value.set(0, stepUv);
    r.setRenderTarget(a);
    this.quad.render(r);
    // ...and lay it over the world
    this.blurBlend!.uniforms.tSource.value = a.texture;
    this.blurBlend!.uniforms.amount.value = Math.min(1, amount) * SCOPE_BLUR.strength;
    r.setRenderTarget(this.target);
    this.quad.material = this.blurBlend!;
    this.quad.render(r);
  }

  /**
   * Blurs the world along the camera's motion since the last frame (after the world is drawn, and
   * its ambient occlusion, before the gun and hands). `dt`: the frame's time (s).
   */
  applyMotionBlur(dt: number) {
    if (!this.motionMaterial || !this.motionCopy || !this.motionTarget) return;
    const cam = this.camera;
    cam.updateMatrixWorld();
    const pos = cam.getWorldPosition(tmpPos);
    // The first frame, a pause or a jump (a respawn): nothing to blur from
    const fresh = !this.hasPrev || dt <= 0 || dt > 0.1 || pos.distanceTo(this.prevPos) > MOTION_BLUR.jump;
    const u = this.motionMaterial.uniforms;
    if (!fresh) {
      (u.clipToWorld.value as THREE.Matrix4).multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
      (u.prevViewProj.value as THREE.Matrix4).multiplyMatrices(cam.projectionMatrix, this.prevView);
      u.scale.value = MOTION_BLUR.shutter / dt;
      this.drawMotionBlur();
    }
    this.prevView.copy(cam.matrixWorld).invert();
    this.prevPos.copy(pos);
    this.hasPrev = true;
  }

  /** The motion blur's two passes: the smeared picture, then copied back over the world. */
  private drawMotionBlur() {
    if (!this.motionMaterial || !this.motionCopy || !this.motionTarget) return;
    const r = this.renderer;
    r.setRenderTarget(this.motionTarget);
    this.quad.material = this.motionMaterial;
    this.quad.render(r);
    r.setRenderTarget(this.target);
    this.quad.material = this.motionCopy;
    this.quad.render(r);
  }

  /**
   * Draws every pass once (while the match loads), so their shaders are compiled and their
   * pictures made now: the first frame, and the first look through the sniper's scope (the scope
   * blur), would otherwise stall on it. What it draws is cleared by the next frame's begin.
   */
  warmUp() {
    this.begin();
    this.applyAo();
    this.drawMotionBlur();
    this.blurWorld(1);
    this.end();
  }

  /** Finishes the frame: bloom, then tone mapping, grain and vignette onto the screen. */
  end() {
    const r = this.renderer;
    if (this.up) {
      // Halve the picture down the chain...
      let src: THREE.Texture = this.target.texture;
      this.mips.forEach((m, i) => {
        this.down[i].uniforms.tSource.value = src;
        r.setRenderTarget(m);
        this.quad.material = this.down[i];
        this.quad.render(r);
        src = m.texture;
      });
      // ...and add it back up, each level onto the next larger one
      this.quad.material = this.up;
      for (let i = this.mips.length - 1; i > 0; i--) {
        this.up.uniforms.tSource.value = this.mips[i].texture;
        this.up.uniforms.radius.value.set((BLOOM.radius * this.height) / this.width, BLOOM.radius);
        r.setRenderTarget(this.mips[i - 1]);
        this.quad.render(r);
      }
    }
    const u = this.final.uniforms;
    u.seed.value = (u.seed.value + 7.31) % 1000;
    u.toneMappingExposure.value = r.toneMappingExposure;
    r.setRenderTarget(null);
    this.quad.material = this.final;
    this.quad.render(r);
  }

  dispose() {
    setOffscreenMarks(false);
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.gtao?.dispose();
    this.aoMaterial?.dispose();
    this.motionTarget?.dispose();
    this.motionMaterial?.dispose();
    this.motionCopy?.dispose();
    for (const m of this.mips) m.dispose();
    for (const m of this.down) m.dispose();
    this.up?.dispose();
    this.final.dispose();
    for (const t of this.blurTargets) t.dispose();
    this.blurCopy?.dispose();
    this.blurGauss?.dispose();
    this.blurBlend?.dispose();
    this.quad.dispose();
  }
}
