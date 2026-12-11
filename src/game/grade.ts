// The look of the picture: a colour grade folded into the tone mapping, and a film grain and
// vignette drawn over the finished frame.
//
// The grade costs nothing extra: three.js tone maps in every material's own shader, so the grade
// goes there too (CustomToneMapping): the usual filmic curve (ACES), then a little less colour, a
// dusty olive-brown cast in the shadows and the midtones, a slightly faded black and a gentle
// S-curve. Every scene drawn with the renderer gets it, the first-person gun and hands included.
//
// The grain and vignette are one quad over the screen, blended onto the frame (no extra render
// target): the grain changes every frame, fine like film, and the corners darken a little. With
// the post effects on (postFx.ts) the final pass draws the same grain and vignette itself
// (FILM_GLSL), and tone maps with the same graded curve.
import * as THREE from 'three';

/** How much of the grade applies (0: plain ACES, 1: the full grade). */
export const GRADE = 1;

const GRADED_TONE_MAP = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  vec3 c = ACESFilmicToneMapping( color );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  // Less colour: the saturated paint and sky give way to dust
  c = mix( vec3( l ), c, 0.78 );
  // An olive-brown cast, strongest in the shadows, fading out in the highlights
  float shadow = 1.0 - smoothstep( 0.0, 0.55, l );
  float mid = smoothstep( 0.05, 0.4, l ) * ( 1.0 - smoothstep( 0.45, 0.9, l ) );
  c *= mix( vec3( 1.0 ), vec3( 0.96, 0.99, 0.86 ), shadow );
  c *= mix( vec3( 1.0 ), vec3( 1.02, 1.0, 0.93 ), mid );
  // A gentle S-curve for contrast, around the middle grey
  c = clamp( c, 0.0, 1.0 );
  c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.22 );
  // A slightly faded black, as on worn film
  c = c * 0.975 + vec3( 0.012, 0.011, 0.008 );
  return mix( ACESFilmicToneMapping( color ), c, ${GRADE.toFixed(2)} );
}`;

let installed = false;
/**
 * Puts the graded curve in three.js's tone mapping (once, before any shader compiles) and makes the
 * renderer use it.
 */
export function useGrade(renderer: THREE.WebGLRenderer) {
  if (!installed) {
    const stub = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
    const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
    if (chunk.includes(stub)) THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(stub, GRADED_TONE_MAP);
    installed = true;
  }
  renderer.toneMapping = chunkHasGrade() ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping;
}
const chunkHasGrade = () => THREE.ShaderChunk.tonemapping_pars_fragment.includes('An olive-brown cast');

/**
 * The grain and vignette as a value to blend over the frame as `2 × frame × overlay` (0.5 leaves
 * it as it is): `filmOverlay(uv)`, with the uniforms `seed` (a new one every frame), `grain`,
 * `vignette` and `aspect` (width / height).
 */
export const FILM_GLSL = /* glsl */ `
  uniform float seed, grain, vignette, aspect;
  float filmHash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
  float filmOverlay(vec2 uv) {
    // Grain: a fresh pattern every frame, a little coarser than a pixel
    float n = filmHash(floor(gl_FragCoord.xy / 1.5) + seed) + filmHash(floor(gl_FragCoord.xy / 1.5) + seed * 1.37 + 17.0) - 1.0;
    // Vignette: the corners darken, the middle stays as it is
    vec2 d = (uv - 0.5) * vec2(aspect, 1.0);
    float r = length(d) / length(vec2(aspect, 1.0) * 0.5); // 0 in the middle, 1 in a corner
    float v = 1.0 - vignette * smoothstep(0.45, 1.0, r);
    return 0.5 * v + n * grain * 0.5;
  }`;

/** The film grain's and vignette's strength. */
export const FILM = { grain: 0.045, vignette: 0.32 };

/**
 * Film grain and a vignette over the finished frame. Drawn last, blended as `2 × frame × overlay`,
 * so an overlay of 0.5 leaves the frame as it is, darker values darken it and lighter ones brighten.
 */
export class FilmOverlay {
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: THREE.ShaderMaterial;

  constructor(grain = FILM.grain, vignette = FILM.vignette) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { seed: { value: 0 }, grain: { value: grain }, vignette: { value: vignette }, aspect: { value: 16 / 9 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        ${FILM_GLSL}
        void main() { gl_FragColor = vec4(vec3(filmOverlay(vUv)), 1.0); }`,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Draws the overlay onto what is on the screen. */
  render(renderer: THREE.WebGLRenderer, width: number, height: number) {
    const u = this.material.uniforms;
    u.seed.value = (u.seed.value + 7.31) % 1000;
    u.aspect.value = width / Math.max(1, height);
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.material.dispose();
    (this.scene.children[0] as THREE.Mesh).geometry.dispose();
  }
}
