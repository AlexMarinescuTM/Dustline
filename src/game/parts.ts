// Builds models from simple shapes, merged into one mesh per material (few draw calls).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { projectUVs } from './gunParts';

const UP = new THREE.Vector3(0, 1, 0);

export type V3 = [number, number, number];

/**
 * Collects shapes per material and merges them into one mesh per material. `metreUVs`: give every
 * shape box-projected UVs in metres (projectUVs), so a texture repeats at the same size on every
 * part, whatever its shape or size; a shape whose geometry has `userData.ownUVs` keeps its own.
 */
export class PartBuilder {
  private byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  constructor(private metreUVs = false) {}

  add(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: V3,
    rot: V3 = [0, 0, 0],
    scale: V3 = [1, 1, 1],
  ) {
    this.q.setFromEuler(this.e.set(rot[0], rot[1], rot[2]));
    this.m.compose(new THREE.Vector3(...pos), this.q, new THREE.Vector3(...scale));
    this.push(geo.applyMatrix4(this.m), mat);
  }

  /** A capsule from point a to point b (a limb segment). */
  limb(a: V3, b: V3, r: number, mat: THREE.Material, from = 0, to = 1, radial = 10) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const pa = va.clone().lerp(vb, from), pb = va.lerp(vb, to);
    const dir = pb.clone().sub(pa);
    const len = dir.length();
    const geo = new THREE.CapsuleGeometry(r, Math.max(0.001, len - r), 3, radial);
    this.q.setFromUnitVectors(UP, dir.normalize());
    this.m.compose(pa.add(pb).multiplyScalar(0.5), this.q, new THREE.Vector3(1, 1, 1));
    this.push(geo.applyMatrix4(this.m), mat);
  }

  private push(geo: THREE.BufferGeometry, mat: THREE.Material) {
    // mergeGeometries needs the same attributes everywhere, and all indexed
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    // a part made with its own UVs (geo.userData.ownUVs: a loft's, round and down it; the head's, on its grid) keeps them
    if (this.metreUVs && !geo.userData.ownUVs) projectUVs(geo);
    if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
    const list = this.byMat.get(mat) ?? [];
    list.push(geo);
    this.byMat.set(mat, list);
  }

  /**
   * Adds one merged mesh per material to `parent`. `shadows`: whether they cast and receive shadows;
   * or which materials' meshes cast them (all still receive), to keep small details out of the
   * shadow maps.
   */
  build(parent: THREE.Object3D, shadows: boolean | ((mat: THREE.Material) => boolean) = true) {
    for (const [mat, list] of this.byMat) {
      const geo = mergeGeometries(list);
      for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = typeof shadows === 'function' ? shadows(mat) : shadows;
      mesh.receiveShadow = shadows !== false;
      parent.add(mesh);
    }
    this.byMat.clear();
  }
}

