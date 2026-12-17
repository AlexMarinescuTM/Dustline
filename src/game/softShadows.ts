// Realistic soft shadows: sharp where an object meets the surface, softer the further the shadow
// falls from it, the way real sunlight behaves ("contact-hardening", or PCSS).
//
// three.js's built-in filter (PCFShadowMap) blurs every shadow edge by the same amount and samples
// the shadow map through a comparison sampler, which can't say how far away the blocker is. So the
// game renders with BasicShadowMap (plain depth values) and this module replaces two functions of
// three's `shadowmap_pars_fragment` shader chunk for that mode:
//   - getShadow (directional and spot lights): PCSS. Search the shadow map around the point for
//     blockers, average their depth, size the penumbra from the blocker-to-receiver distance and
//     filter over it. A light's `shadow.radius` is its penumbra scale (see `penumbraScale`).
//   - getPointShadow (the muzzle flash): soft PCF with the same sample pattern three's PCF uses, so
//     point-light shadows keep their soft edges in this mode. `shadow.radius` is in texels, as before.
// It also patches `lights_fragment_begin` for the sun's two shadow cascades (shadowCascade.ts): in a
// scene with exactly two shadow-casting directional lights, the first is the sun with its wide map
// and the second only carries a fine map round the player. The sun's shadow is then read from the
// fine map where it covers the point, blended into the wide one at its edges, and the second light
// adds no light of its own.
//
// The patch is made once, when this module loads (before any material compiles). If the chunk
// doesn't look the way this code expects (a three.js update), nothing is patched, SOFT_SHADOWS is
// false, and the game keeps three's PCF shadows exactly as before.
import * as THREE from 'three';

/**
 * Apparent size of the sun for shadow softness, in degrees. The sun's disc is about 0.53°, but in
 * hazy desert air the bright glow around it softens shadows further; 2° gives a soft edge you can
 * see on the far end of a container's shadow while the edge where it meets the ground stays sharp.
 */
export const SUN_ANGLE_DEG = 2.0;

const HELPERS = /* glsl */ `
	#if defined( SHADOWMAP_TYPE_BASIC )

		// Dustline soft shadows (src/game/softShadows.ts)
		// Keep contact-hardening shadows, with half the depth-map taps in each pass.
		#define DL_SEARCH_SAMPLES 8
		#define DL_FILTER_SAMPLES 8
		#define DL_POINT_SAMPLES 8
		#define DL_MIN_TEXELS 1.5
		#define DL_MAX_TEXELS 12.0
		// The fine cascade's texels are about a third the size, so its widest soft edge may span more
		// of them (24 texels there is still about as wide in metres as 12 in the wide map)
		#define DL_NEAR_MAX_TEXELS 24.0
		// The share of the fine cascade, at each edge, over which it fades into the wide one
		#define DL_CASCADE_FADE 0.12

		// The same noise and disk pattern as three's PCF path (only compiled there)
		float dlNoise( vec2 position ) {

			return fract( 52.9829189 * fract( dot( position, vec2( 0.06711056, 0.00583715 ) ) ) );

		}

		vec2 dlVogel( int sampleIndex, int samplesCount, float phi ) {

			const float goldenAngle = 2.399963229728653;
			float r = sqrt( ( float( sampleIndex ) + 0.5 ) / float( samplesCount ) );
			float theta = float( sampleIndex ) * goldenAngle + phi;
			return vec2( cos( theta ), sin( theta ) ) * r;

		}

		// A depth from the shadow map, as distance from the light (0 = nearest)
		float dlDepth( float stored ) {

			#ifdef USE_REVERSED_DEPTH_BUFFER
				return 1.0 - stored;
			#else
				return stored;
			#endif

		}

		float dlPcss( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float maxTexels ) {

			// Contact-hardening soft shadow (Dustline PCSS). shadowRadius: penumbra width in texels
			// per unit of shadow-map depth between the blocker and this point; maxTexels: the widest
			// it may get (blockers are searched as far out, so its lit side isn't cut off).
			float shadow = 1.0;

			shadowCoord.xyz /= shadowCoord.w;

			#ifdef USE_REVERSED_DEPTH_BUFFER

				shadowCoord.z -= shadowBias;
				float receiver = 1.0 - shadowCoord.z;

			#else

				shadowCoord.z += shadowBias;
				float receiver = shadowCoord.z;

			#endif

			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;

			if ( frustumTest ) {

				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
				float phi = dlNoise( gl_FragCoord.xy ) * PI2;

				// 1. Blockers: the average depth of whatever lies between the light and this point, nearby.
				// The point's own texel first, so a thin shadow (an arm, a barrel) is never missed.
				float blockerDepth = dlDepth( texture2D( shadowMap, shadowCoord.xy ).r );
				float blockers = step( blockerDepth, receiver - 1e-6 );
				blockerDepth *= blockers;

				for ( int i = 0; i < DL_SEARCH_SAMPLES; i ++ ) {

					vec2 offset = dlVogel( i, DL_SEARCH_SAMPLES, phi ) * maxTexels * texelSize;
					float depth = dlDepth( texture2D( shadowMap, shadowCoord.xy + offset ).r );

					if ( depth < receiver ) {

						blockerDepth += depth;
						blockers += 1.0;

					}

				}

				if ( blockers > 0.0 ) {

					blockerDepth /= blockers;

					// 2. The penumbra widens with the distance from the blocker to this point
					float penumbra = clamp( ( receiver - blockerDepth ) * shadowRadius, DL_MIN_TEXELS, maxTexels );

					// 3. How much of the light gets past, over the penumbra
					float lit = 0.0;

					for ( int i = 0; i < DL_FILTER_SAMPLES; i ++ ) {

						vec2 offset = dlVogel( i, DL_FILTER_SAMPLES, phi ) * penumbra * texelSize;
						lit += step( receiver, dlDepth( texture2D( shadowMap, shadowCoord.xy + offset ).r ) );

					}

					shadow = lit / float( DL_FILTER_SAMPLES );

				}

			}

			return mix( 1.0, shadow, shadowIntensity );

		}

	#endif

`;

const PCSS_GET_SHADOW = /* glsl */ `float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {

			return dlPcss( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord, DL_MAX_TEXELS );

		}`;

const SOFT_POINT_SHADOW = /* glsl */ `float getPointShadow( samplerCube shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {

		// Soft point-light shadow (Dustline): the PCF pattern of three's PCF path, compared by hand.
		float shadow = 1.0;

		// for point lights, the uniform @vShadowCoord is re-purposed to hold
		// the vector from the light to the world-space position of the fragment.
		vec3 lightToPosition = shadowCoord.xyz;

		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );

		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {

			vec3 bd3D = normalize( lightToPosition );
			float lightDistance = length( lightToPosition );
			float depthRange = shadowCameraFar - shadowCameraNear;
			float texelSize = shadowRadius / shadowMapSize.x;

			vec3 absDir = abs( bd3D );
			vec3 tangent = absDir.x > absDir.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
			tangent = normalize( cross( bd3D, tangent ) );
			vec3 bitangent = cross( bd3D, tangent );

			float phi = dlNoise( gl_FragCoord.xy ) * PI2;

			shadow = 0.0;

			for ( int i = 0; i < DL_POINT_SAMPLES; i ++ ) {

				vec2 offset = dlVogel( i, DL_POINT_SAMPLES, phi );
				vec3 direction = bd3D + ( tangent * offset.x + bitangent * offset.y ) * texelSize;
				vec3 absDirection = abs( direction );

				// A cube face stores perspective depth along its own axis
				float viewZ = lightDistance * max( max( absDirection.x, absDirection.y ), absDirection.z );
				float dp = ( shadowCameraFar * ( viewZ - shadowCameraNear ) ) / ( viewZ * depthRange ) + shadowBias;

				float depth = textureCube( shadowMap, direction ).r;

				#ifdef USE_REVERSED_DEPTH_BUFFER

					depth = 1.0 - depth;

				#endif

				shadow += step( dp, depth );

			}

			shadow /= float( DL_POINT_SAMPLES );

		}

		return mix( 1.0, shadow, shadowIntensity );

	}`;

// The sun's shadow from its two cascades: the fine map where it covers the point, fading into the
// wide map over its outer edge. Appended to shadowmap_pars_fragment (after the shadow uniforms).
const CASCADE_SHADOW = /* glsl */ `
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_BASIC ) && NUM_DIR_LIGHT_SHADOWS == 2

	// Dustline shadow cascades (src/game/shadowCascade.ts)
	float dlCascadeShadow( sampler2D wideMap, DirectionalLightShadow wide, vec4 wideCoord, sampler2D fineMap, DirectionalLightShadow fine, vec4 fineCoord ) {

		vec3 c = fineCoord.xyz / fineCoord.w;
		float edge = min( min( c.x, 1.0 - c.x ), min( c.y, 1.0 - c.y ) );
		float w = smoothstep( 0.0, DL_CASCADE_FADE, edge ) * step( c.z, 1.0 );
		float lit = 1.0;
		if ( w > 0.0 ) lit = dlPcss( fineMap, fine.shadowMapSize, fine.shadowIntensity, fine.shadowBias, fine.shadowRadius, fineCoord, DL_NEAR_MAX_TEXELS );
		if ( w < 1.0 ) lit = mix( dlPcss( wideMap, wide.shadowMapSize, wide.shadowIntensity, wide.shadowBias, wide.shadowRadius, wideCoord, DL_MAX_TEXELS ), lit, w );
		return lit;

	}

#endif
`;

// three's shadow line for each directional light, inside its (unrolled) light loop
const DIR_SHADOW_LINE =
  'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
// With the two cascades, light 0 (the sun) takes its shadow from both maps, and light 1 (the fine
// cascade's carrier) adds nothing. UNROLLED_LOOP_INDEX is a number once three unrolls the loop.
const CASCADE_LINE = `#if defined( SHADOWMAP_TYPE_BASIC ) && NUM_DIR_LIGHT_SHADOWS == 2
		#if UNROLLED_LOOP_INDEX == 0
		directLight.color *= ( directLight.visible && receiveShadow ) ? dlCascadeShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ], vDirectionalShadowCoord[ 0 ], directionalShadowMap[ 1 ], directionalLightShadows[ 1 ], vDirectionalShadowCoord[ 1 ] ) : 1.0;
		#else
		directLight.color = vec3( 0.0 );
		#endif
		#else
		${DIR_SHADOW_LINE}
		#endif`;

/** The `{ ... }` body that starts at or after `from`: returns the index just past its closing brace. */
function blockEnd(src: string, from: number): number {
  let i = src.indexOf('{', from);
  if (i < 0) return -1;
  for (let depth = 0; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

/** Replaces the function starting at `signature` (searched from `from`) with `replacement`. */
function replaceFunction(src: string, signature: string, from: number, replacement: string): string | null {
  const start = src.indexOf(signature, from);
  if (start < 0 || src.indexOf(signature, start + 1) >= 0) return null; // missing or ambiguous
  const end = blockEnd(src, start);
  if (end < 0) return null;
  return src.slice(0, start) + replacement + src.slice(end);
}

function patchShadowChunk(): boolean {
  const original = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (original.includes('Dustline soft shadows')) return true; // already patched (hot reload)
  // Anchors are code, not comments: three's build strips comments and blank lines from shaders

  // The helpers go just before three's PCF helpers, inside #ifdef USE_SHADOWMAP
  const pcfNoise = original.indexOf('float interleavedGradientNoise(');
  const helperAt = pcfNoise < 0 ? -1 : original.lastIndexOf('#if defined( SHADOWMAP_TYPE_PCF )', pcfNoise);
  if (helperAt < 0) return false;
  let src = original.slice(0, helperAt) + HELPERS + '\t' + original.slice(helperAt);

  // Two getShadow functions take a sampler2D, VSM's then BASIC's: replace the second
  const sig = 'float getShadow( sampler2D shadowMap,';
  const vsm = src.indexOf(sig, src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )'));
  const basic = vsm < 0 ? -1 : src.indexOf(sig, vsm + sig.length);
  if (basic < 0) return false;
  const withPcss = replaceFunction(src, sig, basic, PCSS_GET_SHADOW);
  if (!withPcss) return false;
  const withPoint = replaceFunction(withPcss, 'float getPointShadow( samplerCube shadowMap,', 0, SOFT_POINT_SHADOW);
  if (!withPoint) return false;
  src = withPoint + CASCADE_SHADOW;

  // The lights loop (cascades): only if its shadow line is exactly where expected
  const lights = THREE.ShaderChunk.lights_fragment_begin;
  if (lights.split(DIR_SHADOW_LINE).length !== 2) return false;

  THREE.ShaderChunk.shadowmap_pars_fragment = src;
  THREE.ShaderChunk.lights_fragment_begin = lights.replace(DIR_SHADOW_LINE, CASCADE_LINE);
  return true;
}

/** True when the soft-shadow shader is in place. Then render with SHADOW_MAP_TYPE. */
export const SOFT_SHADOWS = patchShadowChunk();
if (!SOFT_SHADOWS) console.warn('[shadows] three.js shadow shader not recognised: using the standard PCF shadows');

/** The renderer's shadow map type to use with this module. */
export const SHADOW_MAP_TYPE: THREE.ShadowMapType = SOFT_SHADOWS ? THREE.BasicShadowMap : THREE.PCFShadowMap;

/**
 * `shadow.radius` for a directional light with an orthographic shadow camera.
 *
 * With soft shadows it is the penumbra scale: a light of apparent size `angleDeg` spreads its
 * shadow edge by 2·tan(angle/2) metres per metre between blocker and receiver, expressed in
 * shadow-map texels per unit of (linear) shadow-map depth. Without them it is `pcfRadius`, the
 * plain PCF blur in texels. Call it after the camera's extent and near/far are set.
 */
export function penumbraScale(cam: THREE.OrthographicCamera, mapSize: number, pcfRadius: number, angleDeg = SUN_ANGLE_DEG): number {
  if (!SOFT_SHADOWS) return pcfRadius;
  const depthRange = cam.far - cam.near; // metres covered by shadow-map depth 0..1
  const texel = (cam.right - cam.left) / mapSize; // metres per texel
  const spread = 2 * Math.tan(THREE.MathUtils.degToRad(angleDeg) / 2);
  return (depthRange * spread) / texel;
}
