import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SOFT_SHADOWS } from '../src/game/softShadows';
import { cascadeCentre, FINE_EXTENT, lightAxes, ShadowCascade } from '../src/game/shadowCascade';
import { SUN_DIR } from '../src/game/World';

// The sun's shadow comes from two maps: the wide one over the arena and a fine one that follows
// the player (shadowCascade.ts), blended by a patch to three's shaders (softShadows.ts).

const TEXEL = FINE_EXTENT / 4096;

describe('shadow cascades', () => {
  it('patches three.js shaders for the soft shadows and the cascade blend', () => {
    expect(SOFT_SHADOWS).toBe(true);
    const lights = THREE.ShaderChunk.lights_fragment_begin;
    expect(lights).toContain('dlCascadeShadow( directionalShadowMap[ 0 ]');
    // Without the two cascades (the first-person view's single key light), three's own line is kept
    expect(lights.split('getShadow( directionalShadowMap[ i ]').length).toBe(2);
    expect(THREE.ShaderChunk.shadowmap_pars_fragment).toContain('float dlCascadeShadow(');
    // three unrolls the light loop with this pattern; the patched loop must still match it
    const unroll = /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;
    const dirLoop = [...lights.replace(/NUM_DIR_LIGHTS/g, '2').matchAll(unroll)].find((m) => m[3].includes('directionalLights'));
    expect(dirLoop?.[3]).toContain('dlCascadeShadow');
  });

  it('snaps the fine map in the same frame three aims the shadow camera in', () => {
    const c = new ShadowCascade(SUN_DIR, 4096, new THREE.Layers());
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(3.37, 1.65, -8.91);
    cam.lookAt(10, 1, 4);
    cam.updateMatrixWorld();
    c.update(cam);
    c.light.shadow.updateMatrices(c.light);
    const sc = c.light.shadow.camera;
    const { right, up } = lightAxes(SUN_DIR);
    expect(new THREE.Vector3().setFromMatrixColumn(sc.matrixWorld, 0).distanceTo(right)).toBeLessThan(1e-6);
    expect(new THREE.Vector3().setFromMatrixColumn(sc.matrixWorld, 1).distanceTo(up)).toBeLessThan(1e-6);
    // Its centre sits on whole texels along both axes
    const p = sc.position;
    for (const axis of [right, up]) {
      const t = p.dot(axis) / TEXEL;
      expect(Math.abs(t - Math.round(t))).toBeLessThan(1e-3);
    }
    // It adds no light, and looks at the sun's direction from far enough above
    expect(c.light.intensity).toBe(0);
    expect(new THREE.Vector3().subVectors(c.light.position, c.light.target.position).normalize().distanceTo(SUN_DIR)).toBeLessThan(1e-6);
  });

  it('moves only in whole texels, and stays centred a little ahead of you', () => {
    const { right, up } = lightAxes(SUN_DIR);
    const fwd = new THREE.Vector3(0.6, -0.2, -0.77).normalize();
    const a = cascadeCentre(new THREE.Vector3(5, 1.65, 5), fwd, right, up, TEXEL);
    for (let i = 1; i < 50; i++) {
      // Small steps: the centre either stays put or jumps by whole texels
      const eye = new THREE.Vector3(5 + i * 0.0013, 1.65, 5 - i * 0.0007);
      const b = cascadeCentre(eye, fwd, right, up, TEXEL);
      for (const axis of [right, up]) {
        const t = b.clone().sub(a).dot(axis) / TEXEL;
        expect(Math.abs(t - Math.round(t))).toBeLessThan(1e-3);
      }
      // Ahead of the eye along the ground (by a quarter of its width), within a texel or so
      const ahead = new THREE.Vector3(fwd.x, 0, fwd.z).normalize().multiplyScalar(FINE_EXTENT * 0.25);
      const want = new THREE.Vector3(eye.x, 0, eye.z).add(ahead);
      expect(b.clone().sub(want).projectOnPlane(SUN_DIR).length()).toBeLessThan(TEXEL * 1.5);
    }
    // Looking straight down still gives a centre (under you)
    const down = cascadeCentre(new THREE.Vector3(1, 1.65, 2), new THREE.Vector3(0, -1, 0), right, up, TEXEL);
    expect(Number.isFinite(down.x) && Number.isFinite(down.z)).toBe(true);
  });
});
