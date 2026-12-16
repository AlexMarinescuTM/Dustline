import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { eyeTexture, faceTextures, hairAt, headBake, withFur, withSkin } from '../src/game/faceTextures';
import { addHead, eyeCentres, headBase, headLook, headPositions, type HeadMaterials } from '../src/game/soldierHead';
import { PartBuilder } from '../src/game/parts';

// The soldiers' faces (soldierHead.ts, faceTextures.ts): MakeHuman's head shaped per soldier, its
// textures painted on the head's own layout, its eyes, and the skin's and hair's shading.

const pixels = (t: THREE.Texture) => t.image as { data: Uint8Array; width: number; height: number };

/** A texture's value (0..1, channel `ch`) on the face (the front of the head) at azimuth `u` and height `y`. */
function at(t: THREE.Texture, u: number, y: number, ch = 0) {
  const b = headBake();
  let best = -1, bestD = Infinity;
  for (let k = 0; k < b.covered.length; k++) {
    if (b.covered[k] !== 1) continue;
    const d = (b.u[k] - u) ** 2 * 0.01 + (b.y[k] - y) ** 2; // (an azimuth's radian is about 0.1 m round the face)
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return pixels(t).data[best * 4 + ch] / 255;
}

/** The mean of a texture's channel over a patch of the face (u0..u1, y0..y1). */
function mean(t: THREE.Texture, u0: number, u1: number, y0: number, y1: number, ch = 0) {
  let sum = 0;
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) sum += at(t, u0 + ((u1 - u0) * i) / 4, y0 + ((y1 - y0) * j) / 4, ch);
  return sum / 25;
}

describe("the soldiers' faces", () => {
  const tex = faceTextures();

  it('makes its textures once, shared', () => {
    const again = faceTextures();
    expect(again.tint).toBe(tex.tint);
    expect(again.hair[2]).toBe(tex.hair[2]);
    expect(eyeTexture(0x4a2c17)).toBe(eyeTexture(0x4a2c17));
    for (const t of [tex.tint, tex.surface, ...tex.hair]) expect(pixels(t).data.length).toBe(pixels(t).width * pixels(t).height * 4);
  });

  it('paints the creases darker and the lips redder than the cheek', () => {
    const b = headBake();
    const cheek = at(tex.tint, 0.62, -0.02, 1);
    let creases = 0, n = 0;
    for (let k = 0; k < b.covered.length; k++) {
      if (b.covered[k] === 1 && b.ao[k] < 0.55 && Math.abs(b.u[k]) < 1) {
        creases += pixels(tex.tint).data[k * 4 + 1] / 255;
        n++;
      }
    }
    expect(n).toBeGreaterThan(50);
    expect(creases / n).toBeLessThan(cheek * 0.8);
    expect(at(tex.tint, 0, -0.066, 1) / at(tex.tint, 0, -0.066, 0)).toBeLessThan(0.85); // the lower lip: less green than red
    expect(at(tex.surface, 0, -0.066, 1)).toBeLessThan(at(tex.surface, 0.62, -0.02, 1)); // wet lips shine more than the cheek
    expect(mean(tex.surface, 1.55, 1.7, -0.02, 0.02, 2)).toBeGreaterThan(0.6); // the ears let light through
    expect(at(tex.surface, 0.62, -0.02, 2)).toBeLessThan(0.15); // the cheek hardly does
  });

  it('grows hair where it should and nowhere else', () => {
    const [clean, stubble, short, full] = tex.hair;
    for (const t of tex.hair) expect(Math.max(...[0.3, -0.3].map((u) => at(t, u, 0.045, 2)))).toBe(0); // no beard on the forehead
    expect(mean(full, -0.15, 0.15, -0.1, -0.09, 2)).toBeGreaterThan(0.7); // a full beard is thick on the chin
    expect(mean(short, -0.15, 0.15, -0.1, -0.09, 2)).toBeGreaterThan(0.6);
    const stubbleChin = mean(stubble, -0.15, 0.15, -0.1, -0.09, 2);
    expect(stubbleChin).toBeGreaterThan(0.3); // stubble: thinner
    expect(stubbleChin).toBeLessThan(0.65);
    expect(mean(clean, -0.15, 0.15, -0.1, -0.09, 2)).toBeLessThan(0.25); // a clean shave's shadow
    expect(mean(full, -0.08, 0.08, -0.067, -0.065, 2)).toBeLessThan(0.15); // the lower lip stays bare
    for (const t of tex.hair) expect(mean(t, 0.25, 0.35, 0.026, 0.03, 0)).toBeGreaterThan(0.3); // eyebrows on everyone
  });

  it('builds a head on its own layout, with eyes, and a beard only where hair grows', () => {
    const m = new THREE.MeshStandardMaterial();
    const face = new THREE.MeshStandardMaterial(), fur = new THREE.MeshStandardMaterial(), eyeR = new THREE.MeshStandardMaterial();
    const mats = new Proxy({ face, fur, eyeR } as Partial<HeadMaterials>, { get: (o, k) => (o as Record<string | symbol, unknown>)[k] ?? m }) as HeadMaterials;
    const look = { ...headLook(12345, 2), scarf: false, facialHair: 3 as const };
    const b = new PartBuilder(true);
    addHead(b, mats, look, [0, 0, 0], hairAt(tex.hair[3]));
    const g = new THREE.Group();
    b.build(g, true);
    const mesh = (mat: THREE.Material) => g.children.find((o) => (o as THREE.Mesh).material === mat) as THREE.Mesh;
    const uv = mesh(face).geometry.getAttribute('uv');
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < uv.count; i++) for (const v of [uv.getX(i), uv.getY(i)]) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(lo).toBeGreaterThanOrEqual(0); // the layout's own (0..1), not projected in metres
    expect(hi).toBeLessThanOrEqual(1);
    expect(mesh(eyeR)).toBeDefined();
    // The shells: a full beard's on the chin and jaw, none up on the forehead
    const pos = mesh(fur).geometry.getAttribute('position');
    let chin = 0, brow = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) > -0.05) continue;
      if (pos.getY(i) < -0.08) chin++;
      if (pos.getY(i) > 0.04) brow++;
    }
    expect(chin).toBeGreaterThan(100);
    expect(brow).toBe(0);
  });

  it('gives each soldier its own face, anchored at the eyes', () => {
    const hb = headBase();
    const faces = [1, 2, 3, 4].map((h) => headPositions(headLook(h * 7919, h % 5)));
    let differ = 0;
    for (let k = 0; k < faces[0].length; k++) differ = Math.max(differ, Math.abs(faces[0][k] - faces[1][k]));
    expect(differ).toBeGreaterThan(0.002); // shapes that show
    for (const [i, f] of faces.entries()) {
      // the eyes stay where the helmet and lids expect them, within a couple of millimetres
      const e = eyeCentres(headLook((i + 1) * 7919, (i + 1) % 5));
      expect(Math.abs(e[0][1] - hb.eyes[0][1])).toBeLessThan(0.002);
      expect(Math.abs(e[0][2] - hb.eyes[0][2])).toBeLessThan(0.002);
      let top = -1;
      for (let k = 1; k < f.length; k += 3) top = Math.max(top, f[k]);
      expect(top).toBeLessThan(0.13); // under the helmet's shell (its top inside at 0.148)
    }
  });

  it('covers many faces: a shemagh over the nose and mouth on about 2 in 5, glasses on 3 in 5', () => {
    let scarf = 0, glasses = 0;
    for (let i = 0; i < 2000; i++) {
      const look = headLook((i * 2654435761) >>> 0, i % 5);
      if (look.scarf) scarf++;
      if (look.glasses) glasses++;
    }
    expect(scarf / 2000).toBeGreaterThan(0.33);
    expect(scarf / 2000).toBeLessThan(0.47);
    expect(glasses / 2000).toBeGreaterThan(0.53);
    expect(glasses / 2000).toBeLessThan(0.67);
  });

  it('shades as skin and fur from three.js lighting', () => {
    const shader = () => ({ uniforms: {} as Record<string, THREE.IUniform>, fragmentShader: THREE.ShaderLib.standard.fragmentShader, vertexShader: THREE.ShaderLib.standard.vertexShader });
    const run = (mat: THREE.Material) => {
      const s = shader();
      mat.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
      return s;
    };
    const skin = run(withSkin(new THREE.MeshStandardMaterial(), 0.5));
    expect(skin.uniforms.skinThin.value).toBe(0.5);
    expect(skin.fragmentShader).toContain('specularColor = vec3( 0.025 )');
    expect(skin.fragmentShader).not.toContain('#include <lights_physical_pars_fragment>');
    expect(skin.fragmentShader).toContain('skinWrap');
    const furMat = withFur(new THREE.MeshStandardMaterial(), tex.hair[3], tex.strands, 40);
    const fur = run(furMat);
    expect(fur.vertexShader).toContain('vFurUv = uv;');
    expect(fur.fragmentShader).toContain('discard');
    expect(furMat.customProgramCacheKey()).toBe('fur');
  });
});
