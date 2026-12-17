// The Blender exports remain the fallback. Their GPU copies have the same geometry,
// pivots and UVs, with mipmapped KTX2 textures (tools/compress-weapons.py).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

let decoder: KTX2Loader | null = null;
let pending = 0;

// The menu starts loading before the match has a renderer. Probe once for the whole
// batch, and release the probe immediately. Keep WebP on unsupported devices.
function probe() {
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return null;
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
  if (!gl) return null;
  try {
    if (!['WEBGL_compressed_texture_astc', 'EXT_texture_compression_bptc', 'WEBGL_compressed_texture_etc',
      'WEBGL_compressed_texture_s3tc'].some((ext) => gl.getExtension(ext))) return null;
    const renderer = new THREE.WebGLRenderer({ context: gl, canvas: gl.canvas as HTMLCanvasElement });
    try {
      return new KTX2Loader().setWorkerLimit(2).detectSupport(renderer);
    } finally {
      renderer.dispose();
    }
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

// GLTFLoader can resolve successfully after a texture decode error. Reject an
// incomplete finish as a unit so the original maps can still be loaded.
export function hasWeaponMaps(scene: THREE.Object3D) {
  let found = false;
  let complete = true;
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    found = true;
    const m = object.material as THREE.MeshStandardMaterial;
    if (!m.map || !m.normalMap || !m.roughnessMap || !m.metalnessMap) complete = false;
  });
  return found && complete;
}

export async function loadWeaponAsset(original: string, compressed: string) {
  pending++;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (pending === 1) decoder = probe();
    if (decoder) {
      const loaded = await Promise.race([
        new GLTFLoader().setKTX2Loader(decoder).loadAsync(compressed),
        // Leave time in the model loader's 15-second budget for a WebP retry.
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Texture transcoder timed out')), 10_000);
        }),
      ]);
      if (hasWeaponMaps(loaded.scene)) return loaded;
      throw new Error('Missing compressed texture');
    }
  } catch (error) {
    console.warn('Could not load compressed weapon textures, using the Blender export.', error);
  } finally {
    clearTimeout(timer);
    if (--pending === 0) {
      decoder?.dispose();
      decoder = null;
    }
  }
  return new GLTFLoader().loadAsync(original);
}
