import * as THREE from 'three';

/**
 * End of a match only. Disposing cached materials detaches the old WebGLRenderer's
 * listeners. Their maps and CPU data stay reusable by the next renderer.
 */
export function releaseScene(scene: THREE.Scene) {
  const materials = new Set<THREE.Material>();
  const geometry = new Set<THREE.BufferGeometry>();
  scene.traverse((object) => {
    if (object instanceof THREE.DirectionalLight || object instanceof THREE.PointLight || object instanceof THREE.SpotLight) object.shadow.dispose();
    if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line || object instanceof THREE.Sprite) {
      if (!(object instanceof THREE.Sprite)) geometry.add(object.geometry);
      if (Array.isArray(object.material)) object.material.forEach((m) => materials.add(m));
      else materials.add(object.material);
    }
  });
  for (const material of materials) material.dispose();
  for (const shape of geometry) shape.dispose();
  scene.clear();
}
