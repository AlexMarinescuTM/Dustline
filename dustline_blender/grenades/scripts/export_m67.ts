// Export the game's M67 geometry for Blender.
// Run from the repository root:
//   npm exec -- tsx dustline_blender/grenades/scripts/export_m67.ts \
//     dustline_blender/grenades/glb/m67_grenade.glb
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildM67, grenadeMats } from '../../../src/game/grenadeModel.ts';

// GLTFExporter expects the browser FileReader API; Node provides Blob but not FileReader.
class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;

  async readAsArrayBuffer(blob: Blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }

  async readAsDataURL(blob: Blob) {
    this.result = `data:${blob.type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`;
    this.onloadend?.();
  }
}
(globalThis as typeof globalThis & { FileReader: typeof NodeFileReader }).FileReader = NodeFileReader;

const out = resolve(process.argv[2] ?? 'dustline_blender/grenades/glb/m67_grenade.glb');
const mats = grenadeMats();

// The game adds small procedural surface maps at runtime. Keep the same geometry and base
// material properties, but omit those runtime-only maps from the interchange file.
for (const material of Object.values(mats)) {
  material.map = null;
  material.normalMap = null;
  material.roughnessMap = null;
}

const { group } = buildM67();
group.name = 'M67 Grenade';
group.traverse((object) => {
  if ('isMesh' in object && object.isMesh && object.material) {
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    object.name = material.name || 'M67 part';
  }
});

const exporter = new GLTFExporter();
const data = await exporter.parseAsync(group, { binary: true });
await mkdir(resolve(out, '..'), { recursive: true });
await writeFile(out, Buffer.from(data as ArrayBuffer));
console.log(`Exported ${out}`);
