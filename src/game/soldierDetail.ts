import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

let available = false;
if (MeshoptSimplifier.supported) {
  void MeshoptSimplifier.ready.then(() => { available = true; }, () => { /* Keep full geometry without WASM. */ });
}

interface Detail {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
}

// A second index buffer shares the original attributes, UV seams and materials.
// Cap geometric error in metres. Only the distant view and its shadows use this.
export function distantGeometry(near: THREE.BufferGeometry) {
  const pos = near.attributes.position;
  const index = near.index?.array;
  if (!available || !(index instanceof Uint16Array || index instanceof Uint32Array) ||
      !(pos.array instanceof Float32Array) || index.length < 900) return near;
  const [indices] = MeshoptSimplifier.simplify(index, pos.array, 3, 3 * Math.floor(index.length / 15),
    0.004, ['ErrorAbsolute', 'Prune']);
  if (!indices.length || indices.length >= index.length) return near;
  const far = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(near.attributes)) far.setAttribute(name, attr);
  far.setIndex(new THREE.BufferAttribute(indices, 1));
  return far;
}

// Only fixed, rigid body parts are shared. Faces depend on the name and are never cached here.
const parts = new Map<string, Detail>();
const weapons = new WeakMap<THREE.BufferGeometry, Detail>();

export class SoldierDetail {
  private meshes: { mesh: THREE.Mesh; detail: Detail }[] = [];
  private smallCasters: THREE.Mesh[] = [];
  private far = false;

  /** PartBuilder emits one direct mesh per material in construction order. */
  body(part: string, group: THREE.Group) {
    let i = 0;
    for (const mesh of group.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const key = part + '/' + i++;
      let detail = parts.get(key);
      if (!detail) {
        detail = { near: mesh.geometry, far: distantGeometry(mesh.geometry) };
        parts.set(key, detail);
      } else {
        mesh.geometry.dispose();
        mesh.geometry = detail.near;
      }
      mesh.userData.shared = true;
      if (detail.near !== detail.far) this.meshes.push({ mesh, detail });
    }
  }

  weapon(mesh: THREE.Mesh) {
    const near = mesh.geometry;
    let detail = weapons.get(near);
    if (!detail) {
      detail = { near, far: distantGeometry(near) };
      weapons.set(near, detail);
    }
    this.meshes.push({ mesh, detail });
  }

  /** At distance, omit small secondary casters already covered by the body silhouette. */
  nearShadow(group: THREE.Group, material: THREE.Material) {
    for (const mesh of group.children) {
      if (mesh instanceof THREE.Mesh && mesh.material === material && mesh.castShadow) this.smallCasters.push(mesh);
    }
  }

  /** Hysteresis keeps a player straddling the boundary from switching every frame. */
  update(distanceSq: number, magnification: number) {
    const far = distanceSq > ((this.far ? 12 : 15) * magnification) ** 2;
    if (far === this.far) return;
    this.far = far;
    for (const mesh of this.smallCasters) mesh.castShadow = !far;
    for (const { mesh, detail } of this.meshes) mesh.geometry = far ? detail.far : detail.near;
  }
}
