// Bullet tracers, impact particles and bullet-hole decals.
import * as THREE from 'three';
import type { Vec3 } from '../../shared/math';
import { bulletHoleTexture } from './textures';
import { Debris } from './debris';

const TRACER_SPEED = 380;
const TRACER_LENGTH = 4;

interface Tracer {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  dir: THREE.Vector3;
  length: number;
  traveled: number;
}

/** GPU particles with per-particle colour, alpha and size. */
class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private alpha: Float32Array;
  private size: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private baseSize: Float32Array;
  private grow: Float32Array;
  private gravity: Float32Array;
  private opacity: Float32Array;
  private next = 0;
  readonly material: THREE.ShaderMaterial;

  constructor(private cap: number, additive: boolean) {
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.alpha = new Float32Array(cap);
    this.size = new Float32Array(cap);
    this.vel = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.maxLife = new Float32Array(cap).fill(1);
    this.baseSize = new Float32Array(cap);
    this.grow = new Float32Array(cap);
    this.gravity = new Float32Array(cap);
    this.opacity = new Float32Array(cap);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute float alpha;
        attribute float size;
        attribute vec3 color;
        uniform float uScale;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vAlpha = alpha;
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = vAlpha * (1.0 - smoothstep(0.25, 0.5, d));
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, life: number, size: number, grow: number, gravity: number, opacity = 1) {
    const i = this.next;
    this.next = (this.next + 1) % this.cap;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.life[i] = life;
    this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.grow[i] = grow;
    this.gravity[i] = gravity;
    this.opacity[i] = opacity;
  }

  update(dt: number) {
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      this.vel[i * 3 + 1] -= this.gravity[i] * dt;
      const damp = Math.exp(-dt * 2);
      this.vel[i * 3] *= damp;
      this.vel[i * 3 + 2] *= damp;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.alpha[i] = (1 - t) * this.opacity[i];
      this.size[i] = this.baseSize[i] * (1 + this.grow[i] * t);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.alpha.needsUpdate = true;
    g.attributes.size.needsUpdate = true;
  }
}

export class Effects {
  private tracers: Tracer[] = [];
  private tracerPool: THREE.Mesh[] = [];
  private tracerGeo = new THREE.BoxGeometry(0.025, 0.025, 1).translate(0, 0, 0.5);
  private tracerMat = new THREE.MeshBasicMaterial({
    color: 0xffd98a,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private sparks = new Particles(400, true);
  private dust = new Particles(500, false);
  private decals: THREE.Mesh[] = [];
  private decalGeo = new THREE.PlaneGeometry(0.11, 0.11);
  private decalMat = new THREE.MeshBasicMaterial({
    map: bulletHoleTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
  });
  private decalIndex = 0;
  /** Spent casings and dropped magazines. */
  readonly debris: Debris;
  private tmp = new THREE.Vector3();
  private tmpColor = new THREE.Color();

  constructor(private scene: THREE.Scene) {
    scene.add(this.sparks.points, this.dust.points);
    this.debris = new Debris(scene);
  }

  setPointScale(scale: number) {
    this.sparks.material.uniforms.uScale.value = scale;
    this.dust.material.uniforms.uScale.value = scale;
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    const dir = to.clone().sub(from);
    const length = dir.length();
    if (length < 0.5) return;
    dir.divideScalar(length);
    let mesh = this.tracerPool.pop();
    if (!mesh) {
      if (this.tracers.length > 60) mesh = this.tracers.shift()!.mesh;
      else {
        mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
        mesh.frustumCulled = false;
        this.scene.add(mesh);
      }
    }
    mesh.visible = false;
    this.tracers.push({ mesh, start: from.clone(), dir, length, traveled: 1.5 });
  }

  /** Bullet hitting the level: sparks, a dust puff and a bullet hole. */
  impact(at: Vec3, normal: Vec3) {
    const p = new THREE.Vector3(...at);
    const n = new THREE.Vector3(...normal);
    for (let i = 0; i < 6; i++) {
      const v = this.randomHemi(n).multiplyScalar(3 + Math.random() * 5);
      this.sparks.emit(p, v, this.tmpColor.setRGB(1, 0.75, 0.35), 0.18 + Math.random() * 0.12, 0.035, 0, 9);
    }
    for (let i = 0; i < 5; i++) {
      const v = this.randomHemi(n).multiplyScalar(0.4 + Math.random() * 1.2);
      const shade = 0.55 + Math.random() * 0.15;
      this.dust.emit(p, v, this.tmpColor.setRGB(shade, shade * 0.9, shade * 0.72), 0.5 + Math.random() * 0.4, 0.18, 2.5, -0.4);
    }
    // decal
    let d = this.decals[this.decalIndex];
    if (!d) {
      d = new THREE.Mesh(this.decalGeo, this.decalMat);
      this.decals[this.decalIndex] = d;
      this.scene.add(d);
    }
    this.decalIndex = (this.decalIndex + 1) % 120;
    d.position.copy(p).addScaledVector(n, 0.004);
    d.lookAt(this.tmp.copy(d.position).add(n));
    d.rotateZ(Math.random() * Math.PI * 2);
  }

  /**
   * Gun smoke drifting from a muzzle, and a few sparks of burning powder. `own`: your own gun,
   * close to the camera, so less of it to keep the view clear.
   */
  muzzleSmoke(at: THREE.Vector3, dir: THREE.Vector3, own: boolean) {
    const smoke = own ? 2 : 3;
    for (let i = 0; i < smoke; i++) {
      const v = this.tmp.copy(dir).multiplyScalar(0.6 + Math.random() * 1.2);
      v.x += (Math.random() - 0.5) * 0.3;
      v.y += 0.15 + Math.random() * 0.25;
      v.z += (Math.random() - 0.5) * 0.3;
      const shade = 0.62 + Math.random() * 0.12;
      const p = at.clone().addScaledVector(dir, own ? 0.25 : 0.05);
      this.dust.emit(p, v, this.tmpColor.setRGB(shade, shade * 0.97, shade * 0.92), 0.7 + Math.random() * 0.5, own ? 0.05 : 0.1, 4, -0.25, own ? 0.22 : 0.35);
    }
    for (let i = 0; i < 3; i++) {
      const v = this.tmp.copy(dir).multiplyScalar(8 + Math.random() * 8);
      v.x += (Math.random() - 0.5) * 3;
      v.y += (Math.random() - 0.5) * 3;
      v.z += (Math.random() - 0.5) * 3;
      this.sparks.emit(at, v, this.tmpColor.setRGB(1, 0.7, 0.3), 0.05 + Math.random() * 0.06, 0.012, 0, 4);
    }
  }

  /** Bullet hitting a soldier. */
  blood(at: Vec3) {
    const p = new THREE.Vector3(...at);
    for (let i = 0; i < 9; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(3);
      this.dust.emit(p, v, this.tmpColor.setRGB(0.45 + Math.random() * 0.15, 0.03, 0.03), 0.35 + Math.random() * 0.2, 0.07, 0.5, 7);
    }
  }

  private randomHemi(n: THREE.Vector3) {
    const v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
    if (v.dot(n) < 0) v.negate();
    return v.addScaledVector(n, 0.6).normalize();
  }

  update(dt: number) {
    this.debris.update(dt);
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.traveled += TRACER_SPEED * dt;
      const head = Math.min(t.traveled, t.length);
      const tail = Math.max(0, t.traveled - TRACER_LENGTH);
      if (tail >= t.length) {
        t.mesh.visible = false;
        this.tracerPool.push(t.mesh);
        this.tracers.splice(i, 1);
        continue;
      }
      t.mesh.visible = true;
      t.mesh.position.copy(t.start).addScaledVector(t.dir, tail);
      t.mesh.scale.set(1, 1, Math.max(0.01, head - tail));
      t.mesh.lookAt(this.tmp.copy(t.start).addScaledVector(t.dir, head + 0.01));
    }
    this.sparks.update(dt);
    this.dust.update(dt);
  }
}
