import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { installHaze } from '../src/game/haze';
import { markLayer, markUntoned, setOffscreenMarks, unmark } from '../src/game/postFx';

describe('sunlit dust haze', () => {
  it("patches three's fog chunks once, keeping the plain fog for exponential fog", () => {
    const sun = new THREE.Vector3(0.55, 0.75, 0.35).normalize();
    installHaze(sun);
    const C = THREE.ShaderChunk;
    expect(C.fog_pars_vertex).toContain('varying vec3 vFogRay;');
    expect(C.fog_vertex).toContain('vFogRay = mvPosition.xyz * mat3( viewMatrix );');
    expect(C.fog_pars_fragment).toContain('float dlDust(');
    expect(C.fog_pars_fragment).toContain('vec3 dlSunGlow(');
    expect(C.fog_fragment).toContain('dlMix(');
    expect(C.fog_fragment).toContain('#ifdef FOG_EXP2'); // three's own fog factors are kept
    expect(C.fog_fragment).toContain('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );');
    const once = C.fog_fragment;
    installHaze(sun);
    expect(C.fog_fragment).toBe(once);
  });
});

describe('post effects marks', () => {
  it('an untoned material writes alpha 0 off-screen and is put back as it was', () => {
    const m = markUntoned(new THREE.MeshBasicMaterial({ color: 0xff2020 }));
    expect(m.opacity).toBe(1);
    setOffscreenMarks(true);
    expect(m.toneMapped).toBe(false);
    expect(m.blending).toBe(THREE.NoBlending);
    expect(m.opacity).toBe(0);
    setOffscreenMarks(false);
    expect(m.blending).toBe(THREE.NormalBlending);
    expect(m.opacity).toBe(1);
    unmark(m);
  });

  it('a see-through layer swaps between its two opacities', () => {
    const m = markLayer(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.1 }), 0.03);
    setOffscreenMarks(true);
    expect(m.opacity).toBe(0.03);
    setOffscreenMarks(false);
    expect(m.opacity).toBe(0.1);
    unmark(m);
  });
});
