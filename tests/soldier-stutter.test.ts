import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { tiledShared, withSurface } from '../src/game/gunParts';
import { soft, softBand } from '../src/game/softShapes';
import { lookOf, sampleLooks } from '../src/game/Soldier';

// What a soldier joining mid-match costs (perf/soldier-stutter): his textures and shapes are shared,
// not made again, and every look's shaders are compiled while the match loads (sampleLooks).

describe('tiled textures', () => {
  it('are made once per texture and repeat, marked shared, and the image is not sent again', () => {
    const base = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4);
    const a = tiledShared(base, 2);
    const version = base.source.version; // the first copy flags the image once (Texture.clone)
    const b = tiledShared(base, 2);
    expect(b).toBe(a);
    expect(base.source.version).toBe(version);
    expect(a.userData.shared).toBe(true);
    expect(a.repeat.x).toBe(2);
    const c = tiledShared(base, 3);
    expect(c).not.toBe(a);
    expect(c.source).toBe(base.source); // the same image, its own repeat
  });

  it("are the same for every material of a surface (each soldier's rifle and cloth)", () => {
    const m1 = withSurface(new THREE.MeshStandardMaterial(), 'fabric', 0.7);
    const m2 = withSurface(new THREE.MeshStandardMaterial(), 'fabric', 0.9);
    expect(m2.normalMap).toBe(m1.normalMap);
    expect(m2.roughnessMap).toBe(m1.roughnessMap);
    expect(m2.normalScale.x).toBe(0.9); // the strength stays each material's own
  });
});

describe('soft shapes', () => {
  it('are made once and handed out as copies the caller owns', () => {
    for (const make of [() => soft(0.08, 0.11, 0.08, 0.016), () => softBand(0.43, 0.29, 0.065, 0.035)]) {
      const a = make();
      const b = make();
      expect(b).not.toBe(a);
      expect(b.attributes.position.array).not.toBe(a.attributes.position.array);
      expect(Array.from(b.attributes.position.array)).toEqual(Array.from(a.attributes.position.array));
      a.translate(1, 0, 0); // PartBuilder moves and disposes its copy
      a.dispose();
      expect(Array.from(make().attributes.position.array)).toEqual(Array.from(b.attributes.position.array));
    }
  });
});

describe('the looks compiled while a match loads', () => {
  it('between them wear every look: glasses or not, scarf or not, headset or not, each kind of facial hair', () => {
    const names = sampleLooks();
    const looks = names.map(lookOf);
    expect(names.length).toBeLessThanOrEqual(8); // a few soldiers, not one per combination
    for (const v of [true, false]) {
      expect(looks.some((l) => l.glasses === v)).toBe(true);
      expect(looks.some((l) => l.scarf === v)).toBe(true);
      expect(looks.some((l) => l.headset === v)).toBe(true);
    }
    for (const f of [0, 1, 2, 3]) expect(looks.some((l) => l.facialHair === f)).toBe(true);
    // a beard is grown (fur) only without the scarf: one of them shows it
    expect(looks.some((l) => !l.scarf && l.facialHair >= 2)).toBe(true);
  });
});
