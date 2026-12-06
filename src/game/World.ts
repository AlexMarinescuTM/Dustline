// Builds the level meshes, lights, sky and distant scenery.
import * as THREE from 'three';
import { MAP_BOXES, type Box } from '../../shared/map';
import {
  barrierTexture,
  blockWallTexture,
  concreteTexture,
  containerTexture,
  crateTexture,
  sandTexture,
  sandbagTexture,
} from './textures';

export const SKY_HORIZON = 0xd9cbb0;
const SKY_TOP = 0x5b8fc7;
export const SUN_DIR = new THREE.Vector3(0.55, 0.75, 0.35).normalize();

/** Box geometry whose UVs are scaled so textures tile at `tile` metres (null = one texture per face). */
function tiledBox(w: number, h: number, d: number, tile: number | null) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (tile) {
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) {
      for (let v = 0; v < 4; v++) {
        const i = f * 4 + v;
        uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
      }
    }
  }
  return g;
}

export function buildWorld(scene: THREE.Scene) {
  scene.background = new THREE.Color(SKY_HORIZON);
  scene.fog = new THREE.Fog(SKY_HORIZON, 45, 230);

  // --- Lights ---
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x8a7655, 1.25));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.position.copy(SUN_DIR).multiplyScalar(80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -42; sc.right = 42; sc.top = 42; sc.bottom = -42; sc.near = 10; sc.far = 200;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);
  scene.add(sun.target);

  // --- Sky dome ---
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(450, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(SKY_TOP) },
        horizon: { value: new THREE.Color(SKY_HORIZON) },
        sunDir: { value: SUN_DIR },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top;
        uniform vec3 horizon;
        uniform vec3 sunDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(horizon, top, pow(h, 0.55));
          float s = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.92, 0.75) * pow(s, 600.0) * 4.0;
          col += vec3(1.0, 0.85, 0.6) * pow(s, 12.0) * 0.35;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  // --- Ground ---
  const sand = sandTexture();
  sand.repeat.set(70, 70);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(500, 500),
    new THREE.MeshStandardMaterial({ map: sand, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // --- Level boxes ---
  const mats = {
    wall: new THREE.MeshStandardMaterial({ map: blockWallTexture(), roughness: 0.95 }),
    concrete: new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.92 }),
    crate: new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.85 }),
    sandbag: new THREE.MeshStandardMaterial({ map: sandbagTexture(), roughness: 1 }),
    barrier: new THREE.MeshStandardMaterial({ map: barrierTexture(), roughness: 0.9 }),
  };
  const containerMats = new Map<number, THREE.MeshStandardMaterial>();
  const containerMat = (color: number) => {
    let m = containerMats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ map: containerTexture(color), roughness: 0.6, metalness: 0.35 });
      containerMats.set(color, m);
    }
    return m;
  };

  const tileFor: Record<Box['kind'], number | null> = {
    wall: 2.5,
    concrete: 3,
    crate: null,
    sandbag: 1,
    barrier: 1.1,
    container: 2.6,
  };

  for (const b of MAP_BOXES) {
    const w = b.max[0] - b.min[0];
    const h = b.max[1] - b.min[1];
    const d = b.max[2] - b.min[2];
    const mat = b.kind === 'container' ? containerMat(b.color ?? 0x777777) : mats[b.kind];
    const mesh = new THREE.Mesh(tiledBox(w, h, d, tileFor[b.kind]), mat);
    mesh.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    // Container door details on the short ends
    if (b.kind === 'container') addContainerDoors(scene, b);
  }

  addScenery(scene);
  return { sky, sun };
}

function addContainerDoors(scene: THREE.Scene, b: Box) {
  const w = b.max[0] - b.min[0];
  const d = b.max[2] - b.min[2];
  const alongX = w > d;
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.6 });
  const h = b.max[1] - b.min[1];
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  for (const side of [-1, 1]) {
    for (const off of [-0.45, -0.15, 0.15, 0.45]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, h * 0.9, 0.05), mat);
      if (alongX) bar.position.set(cx + side * (w / 2 + 0.02), h / 2, cz + off * d);
      else bar.position.set(cx + off * w, h / 2, cz + side * (d / 2 + 0.02));
      scene.add(bar);
    }
  }
}

/** Distant hills and ruined buildings outside the arena, for atmosphere. */
function addScenery(scene: THREE.Scene) {
  const hillMat = new THREE.MeshStandardMaterial({ color: 0xb59a6a, roughness: 1, flatShading: true });
  let seed = 42;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + r() * 0.2;
    const dist = 120 + r() * 70;
    const rad = 25 + r() * 35;
    const hill = new THREE.Mesh(new THREE.ConeGeometry(rad, 10 + r() * 22, 7, 1), hillMat);
    hill.position.set(Math.cos(a) * dist, 0, Math.sin(a) * dist);
    hill.rotation.y = r() * Math.PI;
    hill.scale.z = 0.6 + r() * 0.8;
    scene.add(hill);
  }
  const ruinMat = new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.95 });
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2;
    const dist = 48 + r() * 40;
    const w = 6 + r() * 10, h = 5 + r() * 12, d = 6 + r() * 10;
    const g = tiledBox(w, h, d, 3);
    const m = new THREE.Mesh(g, ruinMat);
    m.position.set(Math.cos(a) * dist, h / 2, Math.sin(a) * dist);
    m.rotation.y = r() * Math.PI;
    scene.add(m);
  }
}
