// Dusty air that the sun lights: three.js's fog, made brighter and warmer towards the sun, with a
// layer of dust that hangs low over the ground.
//
// - Towards the sun the haze glows: dust scatters sunlight forward, so looking towards the sun the
//   far side of the arena is brighter and warmer, and away from it the haze stays the sky's plain
//   horizon colour. The sky shader's glow round the sun (World.ts) uses the same `dlSunGlow`, so the
//   haze and the sky meet without a seam at the horizon.
// - Ground dust: the air is dustiest near the ground and clears with height (an exponential layer,
//   integrated along each line of sight), so the ground far away fades more than walls and
//   soldiers do, and looking down from a height the ground stays clear.
//
// three.js mixes fog in after tone mapping and colour encoding, and gives the shader its fog colour
// already in the colour space it writes out (sRGB straight to the screen, linear off-screen for
// postFx.ts). The haze decodes that colour to linear light, adds the sun's glow and the dust's tint
// there, and encodes it back (`dlFogIn`, `dlFogOut`), so with no glow and no tint it is exactly
// three's plain fog colour, either way.
//
// The patch is made once, when World.ts loads (before any material compiles). The sun's direction
// and the dust's numbers are written into the shader, so no material needs new uniforms.
import * as THREE from 'three';

/** The dust layer near the ground. */
export const DUST = {
  density: 0.012, // how thick it is at ground level (per metre)
  falloff: 0.55, // how fast it thins with height (per metre): about half as thick 1.3 m up
  tint: [1.03, 0.97, 0.86] as [number, number, number], // warmer and browner than the sky's horizon
};

const g = (n: number) => n.toFixed(5);
const v3 = (v: ArrayLike<number>) => `vec3(${g(v[0])}, ${g(v[1])}, ${g(v[2])})`;

/**
 * The glow of the sunlit dust round the sun, for a direction whose cosine to the sun is `s` (linear
 * colour, added to the sky or the haze): a tight bright halo and a broad, faint forward glow.
 */
export const SUN_GLOW_GLSL = /* glsl */ `
  vec3 dlSunGlow(float s) {
    s = max(s, 0.0);
    return vec3(1.0, 0.85, 0.6) * (pow(s, 12.0) * 0.35 + pow(s, 4.0) * 0.1);
  }`;

let installed = false;

/** Patches three's fog chunks (once). `sunDir`: towards the sun, normalised. */
export function installHaze(sunDir: THREE.Vector3) {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  const parsV = C.fog_pars_vertex, vert = C.fog_vertex, parsF = C.fog_pars_fragment, frag = C.fog_fragment;
  // Only patch the chunks as this code knows them (a three.js update leaves the plain fog)
  if (!vert.includes('vFogDepth = - mvPosition.z;') || !frag.includes('float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );')) return;

  C.fog_pars_vertex = parsV.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogRay;');
  // The eye-to-point line in world space (the view matrix's rotation, transposed)
  C.fog_vertex = vert.replace('vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z;\n\tvFogRay = mvPosition.xyz * mat3( viewMatrix );');
  C.fog_pars_fragment = parsF.replace(
    'varying float vFogDepth;',
    `varying float vFogDepth;
	varying vec3 vFogRay;
	// Dustline haze (src/game/haze.ts)
	${SUN_GLOW_GLSL}
	// How much of the view the low dust hides along a line from ro (rd normalised, len metres)
	float dlDust( vec3 ro, vec3 rd, float len ) {
		float k = ${g(DUST.falloff)};
		float base = ${g(DUST.density)} * exp( - k * max( ro.y, 0.0 ) );
		float t = rd.y * len * k;
		float amount = abs( t ) > 1e-4 ? base * len * ( 1.0 - exp( - t ) ) / t : base * len;
		return 1.0 - exp( - amount );
	}
	// The fog colour (given in the output colour space) in linear light, and back: the output is
	// sRGB when encoding lifts 0.5 (a constant, so the compiler drops the unused branch)
	vec3 dlFogIn( vec3 c ) {
		return linearToOutputTexel( vec4( 0.5 ) ).r > 0.6 ? sRGBTransferEOTF( vec4( c, 1.0 ) ).rgb : c;
	}
	vec3 dlFogOut( vec3 c ) {
		return linearToOutputTexel( vec4( c, 1.0 ) ).rgb;
	}
	// Mixes the haze (linear) over the colour as three's fog does on screen, in sRGB: off-screen the
	// colour is linear, so it is mixed through sRGB there too and the haze is just as thick either way
	vec3 dlMix( vec3 c, vec3 haze, float f ) {
		if ( linearToOutputTexel( vec4( 0.5 ) ).r > 0.6 ) return mix( c, dlFogOut( haze ), f );
		vec3 a = sRGBTransferOETF( vec4( max( c, 0.0 ), 1.0 ) ).rgb;
		vec3 b = sRGBTransferOETF( vec4( haze, 1.0 ) ).rgb;
		return sRGBTransferEOTF( vec4( mix( a, b, f ), 1.0 ) ).rgb;
	}`,
  );
  C.fog_fragment = frag.replace(
    'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
    `#ifndef FOG_EXP2
		vec3 dlRay = normalize( vFogRay );
		vec3 dlGlow = dlSunGlow( dot( dlRay, ${v3(sunDir.toArray())} ) );
		// The low dust first (it is nearer), then the haze over everything far away
		vec3 dlFog = dlFogIn( fogColor );
		float dlDustAmount = dlDust( cameraPosition, dlRay, length( vFogRay ) );
		gl_FragColor.rgb = dlMix( gl_FragColor.rgb, dlFog * ${v3(DUST.tint)} + dlGlow * 0.6, dlDustAmount );
		gl_FragColor.rgb = dlMix( gl_FragColor.rgb, dlFog + dlGlow, fogFactor );
	#else
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
	#endif`,
  );
}
