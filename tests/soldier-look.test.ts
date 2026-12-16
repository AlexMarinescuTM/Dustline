import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clothMaterial, withSoldierCloth } from '../src/game/soldierLook';
import { wholeRifle } from '../src/game/rifleLook';

// The soldiers' worn look in the game (soldierLook.ts): the cloth's shader hook and material, and
// the soldiers' rifle in the BR-7's look (rifleLook.ts, wholeRifle).

/** Runs a material's shader hook on three.js's own physical shader, as the renderer would. */
function compiled(m: THREE.Material) {
  const lib = THREE.ShaderLib.physical;
  const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} as Record<string, string> } as unknown as THREE.WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe("the soldiers' cloth", () => {
  it('lays its maps on from three sides, and its dirt from the ground', () => {
    const { material, ground } = withSoldierCloth(clothMaterial(0xffffff), { dirtUp: 0.55, dirt: 0.5 });
    const s = compiled(material);
    // every chunk it replaces was there to replace
    for (const chunk of ['map_fragment', 'roughnessmap_fragment']) expect(s.fragmentShader).not.toContain(`#include <${chunk}>`);
    expect(s.fragmentShader).toContain('clothSample(map, mapTransform)');
    expect(s.fragmentShader).toContain('clothSample(roughnessMap, roughnessMapTransform)');
    expect(s.fragmentShader).toContain('normal = normalize(normalMatrix * o) * faceDirection');
    expect(s.vertexShader).toContain('vClothPos = position;');
    expect(s.defines).toHaveProperty('CLOTH_TRIPLANAR');
    // the dirt's uniform is the one handed back, for the soldier to keep at his feet
    expect(s.uniforms.clothDirt.value).toBe(ground);
    expect([ground.y, ground.z, ground.w]).toEqual([0.55, 0.5, 1]);
    expect(material.customProgramCacheKey()).toBe('soldier-cloth-1');
  });

  it('keeps its UVs when it is not to be laid on from three sides (the boots), so it shares no program with those that are', () => {
    const { material, ground } = withSoldierCloth(clothMaterial(0xffffff), { triplanar: false, dirt: 0.45 });
    const s = compiled(material);
    expect(s.defines).not.toHaveProperty('CLOTH_TRIPLANAR');
    expect(ground.w).toBe(0);
    expect(material.customProgramCacheKey()).toBe('soldier-cloth-0');
  });

  it("has a soft sheen and little shine, as Blender's cloth", () => {
    const m = clothMaterial(0x625544, 0.86, 0.15);
    expect(m.sheen).toBe(1);
    expect(m.sheenColor.r).toBeCloseTo(0.75 * 0.15);
    expect(m.specularIntensity).toBeLessThan(0.5);
    expect(m.roughness).toBe(0.86);
  });
});

describe("the soldiers' rifle in the BR-7's look", () => {
  it("merges every part's meshes, at rest, into the rifle body's space", () => {
    const root = new THREE.Group();
    const gun = new THREE.Group();
    const body = new THREE.Group();
    body.name = 'body';
    body.position.set(0, -0.05, 0.1);
    const bolt = new THREE.Group();
    bolt.name = 'bolt';
    bolt.position.set(0, 0.02, 0);
    root.add(gun);
    gun.add(body);
    body.add(bolt);
    const box = () => new THREE.BoxGeometry(0.01, 0.01, 0.01);
    const sight = new THREE.Mesh(box());
    sight.position.set(0, 0, 0.1); // on the gun: 5 cm above the body's origin, in line with it
    gun.add(sight);
    const carrier = new THREE.Mesh(box());
    carrier.position.set(0, 0, 0.03);
    bolt.add(carrier);
    const geo = wholeRifle(root)!;
    expect(geo.attributes.position.count).toBe(48);
    geo.computeBoundingBox();
    const centre = (from: number) => {
      const b = new THREE.Box3().setFromBufferAttribute(new THREE.Float32BufferAttribute((geo.attributes.position.array as Float32Array).slice(from * 3, (from + 24) * 3), 3));
      return b.getCenter(new THREE.Vector3()).toArray().map((v) => Math.round(v * 1000) / 1000);
    };
    expect(centre(0)).toEqual([0, 0.02, 0.03]); // the bolt carrier, home (the body's meshes come first)
    expect(centre(24)).toEqual([0, 0.05, 0]); // the sight
  });

  it('has nothing to merge without the body', () => {
    expect(wholeRifle(new THREE.Group())).toBeNull();
  });
});
