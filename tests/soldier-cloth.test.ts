import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clothMaps, withCloth, type Cloth } from '../src/game/clothTextures';

// The soldiers' cloth (clothTextures.ts): the uniform's ripstop, the gear's Cordura and the plate
// carrier's MOLLE webbing, made once from noise and shared, each map tiled at its own size in metres.

const KINDS: Cloth[] = ['ripstop', 'cordura', 'molle'];
const pixels = (t: THREE.Texture) => t.image as { data: Uint8Array; width: number; height: number };

describe("the soldiers' cloth", () => {
  it('is made once per kind, as square maps that tile', () => {
    for (const k of KINDS) {
      const m = clothMaps(k);
      expect(clothMaps(k)).toBe(m);
      for (const t of [m.normal, m.rough, ...(m.colour ? [m.colour] : [])]) {
        const { width, height, data } = pixels(t);
        expect(width).toBe(height);
        expect(data.length).toBe(width * height * 4);
        expect(t.wrapS).toBe(THREE.RepeatWrapping);
        expect(t.wrapT).toBe(THREE.RepeatWrapping);
      }
      expect(m.tile).toBeGreaterThan(0.01);
      expect(m.tile).toBeLessThan(1);
    }
  });

  it('has normal maps that face out of the cloth and have relief', () => {
    for (const k of KINDS) {
      const { data } = pixels(clothMaps(k).normal);
      let flat = 0;
      for (let i = 0; i < data.length; i += 4) {
        expect(data[i + 2]).toBeGreaterThan(127); // z: out of the surface
        if (Math.abs(data[i] - 128) < 2 && Math.abs(data[i + 1] - 128) < 2) flat++;
      }
      expect(flat / (data.length / 4)).toBeLessThan(0.5); // most of it has some slope
    }
  });

  it('has a colour map for the gear and the carrier (wear and the webbing), in sRGB, and none for the uniform (its camouflage)', () => {
    expect(clothMaps('ripstop').colour).toBeUndefined();
    for (const k of ['cordura', 'molle'] as const) {
      const c = clothMaps(k).colour!;
      expect(c.colorSpace).toBe(THREE.SRGBColorSpace);
      const { data } = pixels(c);
      let lo = 255, hi = 0;
      for (let i = 0; i < data.length; i += 4) {
        lo = Math.min(lo, data[i]);
        hi = Math.max(hi, data[i]);
      }
      expect(lo).toBeGreaterThan(110); // tints the material's colour, never blacks it out
      expect(hi - lo).toBeGreaterThan(30); // and visibly varies it
    }
  });

  it('puts MOLLE rows 50.8 mm apart: three to a tile of 152.4 mm', () => {
    const m = clothMaps('molle');
    expect(m.tile).toBeCloseTo(0.1524, 4);
    // The colour map's rows: the shade repeats every third of the tile, top to bottom
    const { data, width } = pixels(m.colour!);
    const row = (y: number) => {
      let s = 0;
      const r = Math.round(y) % width;
      for (let x = 0; x < width; x++) s += data[(r * width + x) * 4];
      return s / width;
    };
    const third = width / 3;
    for (let y = 0; y < third; y += 7) {
      expect(Math.abs(row(y) - row(y + third))).toBeLessThan(12);
      expect(Math.abs(row(y) - row(y + 2 * third))).toBeLessThan(12);
    }
  });

  it("gives a material each map at its own size in metres, sharing the maps' pixels", () => {
    const m = withCloth(new THREE.MeshStandardMaterial(), 'cordura', 1.1);
    const c = clothMaps('cordura');
    expect(m.normalMap!.repeat.x).toBeCloseTo(1 / c.tile);
    expect(m.roughnessMap!.repeat.x).toBeCloseTo(1 / c.tile);
    expect(m.map!.repeat.x).toBeCloseTo(1 / c.colourTile!);
    expect(m.normalMap!.image).toBe(c.normal.image);
    expect(m.normalScale.x).toBeCloseTo(1.1);
    // A colour map of its own (the uniform's camouflage) takes the place of the cloth's
    const camo = new THREE.Texture();
    const u = withCloth(new THREE.MeshStandardMaterial(), 'ripstop', 0.9, camo, 0.84);
    expect(u.map!.source).toBe(camo.source);
    expect(u.map!.repeat.x).toBeCloseTo(1 / 0.84);
  });
});
