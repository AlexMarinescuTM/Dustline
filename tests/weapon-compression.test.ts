import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { hasWeaponMaps } from '../src/game/weaponAssets';

const folder = 'src/game/models/';
const files = readdirSync(folder).filter((name) => name.endsWith('.glb'));

it.each(files)('%s has an up-to-date GPU variant with a full mip chain', (file) => {
  const src = readFileSync(folder + file);
  const packed = readFileSync(folder + 'gpu/' + file);
  const end = 20 + packed.readUInt32LE(12);
  const doc = JSON.parse(packed.toString('utf8', 20, end));
  const original = JSON.parse(src.toString('utf8', 20, 20 + src.readUInt32LE(12)));
  expect(doc.asset.extras.sourceSha256, 'Run tools/compress-weapons.py after re-baking').toBe(createHash('sha256').update(src).digest('hex'));
  expect(doc.nodes).toEqual(original.nodes);
  expect(doc.meshes).toEqual(original.meshes);
  expect(doc.materials).toEqual(original.materials);
  expect(doc.extensionsRequired).toContain('KHR_texture_basisu');
  expect(doc.images).toHaveLength(3);
  for (const image of doc.images) {
    expect(image.mimeType).toBe('image/ktx2');
    const view = doc.bufferViews[image.bufferView];
    const start = end + 8 + view.byteOffset;
    expect(start + view.byteLength).toBeLessThanOrEqual(packed.length);
    expect(packed.toString('ascii', start + 1, start + 7)).toBe('KTX 20');
    const width = packed.readUInt32LE(start + 20);
    expect(width).toBeGreaterThanOrEqual(1024);
    expect(packed.readUInt32LE(start + 24)).toBe(width);
    expect(packed.readUInt32LE(start + 40)).toBe(Math.floor(Math.log2(width)) + 1);
  }
});

it('rejects a partial texture decode even when the mesh loaded', () => {
  const packed = new THREE.Texture();
  const mat = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), roughnessMap: packed, metalnessMap: packed });
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
  expect(hasWeaponMaps(scene)).toBe(false);
  mat.normalMap = new THREE.Texture();
  expect(hasWeaponMaps(scene)).toBe(true);
});
