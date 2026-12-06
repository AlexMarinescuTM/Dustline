// Third-person soldier model for other players (and bots), with smoothing + simple animation.
import * as THREE from 'three';
import type { PlayerSnapshot } from '../../shared/protocol';
import { angleDiff, type Vec3 } from '../../shared/math';
import { flashTexture, nameTagTexture } from './textures';

const flashTex = flashTexture();

export class Soldier {
  readonly root = new THREE.Group();
  readonly position: Vec3 = [0, 0, 0];
  alive = false;

  private body = new THREE.Group(); // tips over on death
  private upper = new THREE.Group(); // pitches with aim
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private muzzle = new THREE.Object3D();
  private flashMesh: THREE.Mesh;
  private shield: THREE.Mesh;
  private tag: THREE.Sprite;
  private mats: THREE.MeshStandardMaterial[] = [];
  private target = new THREE.Vector3();
  private targetYaw = 0;
  private targetPitch = 0;
  private yaw = 0;
  private pitch = 0;
  private dying = 0;
  private walk = 0;
  private speed = 0;
  private hitT = 0;
  private flashT = 0;
  private initialized = false;
  private last = new THREE.Vector3();

  constructor(name: string, color: number) {
    const mat = (c: number, rough = 0.9) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough });
      this.mats.push(m);
      return m;
    };
    const pants = mat(0x545a38);
    const jacket = mat(0x6b6f47);
    const vest = mat(new THREE.Color(color).lerp(new THREE.Color(0x4a4a30), 0.45).getHex());
    const skin = mat(0xc49a74);
    const helmet = mat(0x4b5233, 0.8);
    const boots = mat(0x2a2620);
    const gun = mat(0x1e1f21, 0.5);
    const band = mat(color, 0.6);

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // Legs (pivot at the hips)
    for (const [leg, x] of [[this.legL, -0.12], [this.legR, 0.12]] as const) {
      leg.position.set(x, 0.86, 0);
      add(leg, new THREE.BoxGeometry(0.19, 0.74, 0.22), pants, 0, -0.37, 0);
      add(leg, new THREE.BoxGeometry(0.2, 0.14, 0.3), boots, 0, -0.79, -0.03);
      this.body.add(leg);
    }

    // Torso
    add(this.body, new THREE.BoxGeometry(0.5, 0.62, 0.28), jacket, 0, 1.16, 0);
    add(this.body, new THREE.BoxGeometry(0.54, 0.42, 0.34), vest, 0, 1.2, 0);
    add(this.body, new THREE.BoxGeometry(0.4, 0.14, 0.12), vest, 0, 1.05, -0.2); // pouches

    // Upper body: head, arms and rifle pitch around the shoulders
    this.upper.position.set(0, 1.38, 0);
    this.body.add(this.upper);
    add(this.upper, new THREE.SphereGeometry(0.15, 14, 10), skin, 0, 0.23, 0);
    const helm = add(this.upper, new THREE.SphereGeometry(0.185, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), helmet, 0, 0.25, 0.01);
    helm.scale.set(1, 0.9, 1.08);
    add(this.upper, new THREE.BoxGeometry(0.33, 0.03, 0.33), band, 0, 0.27, 0.01).scale.set(1.1, 1, 1.1);
    // arms
    const armR = add(this.upper, new THREE.BoxGeometry(0.13, 0.13, 0.46), jacket, 0.24, -0.1, -0.18);
    armR.rotation.set(-0.15, -0.25, 0);
    const armL = add(this.upper, new THREE.BoxGeometry(0.13, 0.13, 0.56), jacket, -0.13, -0.12, -0.3);
    armL.rotation.set(-0.1, 0.5, 0);
    add(this.upper, new THREE.BoxGeometry(0.14, 0.05, 0.14), band, 0.27, -0.08, -0.02);
    // rifle
    add(this.upper, new THREE.BoxGeometry(0.06, 0.1, 0.78), gun, 0.1, -0.12, -0.45);
    add(this.upper, new THREE.BoxGeometry(0.04, 0.16, 0.07), gun, 0.1, -0.24, -0.42).rotation.x = 0.25;
    this.muzzle.position.set(0.1, -0.11, -0.9);
    this.upper.add(this.muzzle);

    // Muzzle flash
    this.flashMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.45, 0.45),
      new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.flashMesh.visible = false;
    const cross = new THREE.Mesh(this.flashMesh.geometry, this.flashMesh.material);
    cross.rotation.y = Math.PI / 2;
    cross.scale.set(1.6, 0.7, 1);
    this.flashMesh.add(cross);
    this.muzzle.add(this.flashMesh);

    // Spawn-protection bubble
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 20, 14),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false }),
    );
    this.shield.scale.y = 1.15;
    this.shield.position.y = 0.95;
    this.shield.visible = false;

    // Name tag
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTagTexture(name, color), depthWrite: false }));
    this.tag.scale.set(1.4, 0.35, 1);
    this.tag.position.y = 2.15;

    this.root.add(this.body, this.shield, this.tag);
    this.root.rotation.order = 'YXZ';
  }

  setState(p: PlayerSnapshot) {
    const wasAlive = this.alive;
    this.target.set(p.pos[0], p.pos[1], p.pos[2]);
    this.targetYaw = p.yaw;
    this.targetPitch = p.pitch;
    const respawned = p.alive && !wasAlive;
    if (!this.initialized || respawned || this.target.distanceTo(this.root.position) > 4) {
      this.root.position.copy(this.target);
      this.last.copy(this.target);
      this.yaw = this.targetYaw;
      if (!this.initialized && !p.alive) this.dying = 1;
      this.initialized = true;
    }
    if (respawned) this.dying = 0;
    this.alive = p.alive;
    this.shield.visible = p.alive && p.shielded;
  }

  flash() {
    this.flashT = 0.05;
    this.flashMesh.rotation.z = Math.random() * Math.PI;
  }

  hit() {
    this.hitT = 0.15;
  }

  getMuzzleWorld(out = new THREE.Vector3()) {
    return this.muzzle.getWorldPosition(out);
  }

  update(dt: number) {
    const k = 1 - Math.exp(-dt * 16);
    this.root.position.lerp(this.target, k);
    this.yaw += angleDiff(this.yaw, this.targetYaw) * k;
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.root.rotation.y = this.yaw;
    this.upper.rotation.x = THREE.MathUtils.clamp(this.pitch, -1, 1);

    const p = this.root.position;
    this.position[0] = p.x; this.position[1] = p.y; this.position[2] = p.z;

    // Walk cycle from actual movement speed
    const moved = Math.hypot(p.x - this.last.x, p.z - this.last.z) / Math.max(dt, 1e-3);
    this.last.copy(p);
    this.speed += (moved - this.speed) * Math.min(1, dt * 10);
    this.walk += this.speed * dt * 2.3;
    const swing = this.alive ? Math.sin(this.walk) * Math.min(1, this.speed / 4) * 0.7 : 0;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;

    // Fall over when killed
    if (!this.alive) this.dying = Math.min(1, this.dying + dt * 2.8);
    const fall = this.dying < 1 ? 1 - Math.pow(1 - this.dying, 3) : 1;
    this.body.rotation.x = fall * Math.PI * 0.48;
    this.body.position.y = fall * 0.16;
    this.tag.visible = this.alive;

    // Hit flash + muzzle flash
    if (this.hitT > 0 || this.mats[0].emissiveIntensity > 0) {
      this.hitT = Math.max(0, this.hitT - dt);
      const v = this.hitT / 0.15;
      for (const m of this.mats) {
        m.emissive.setRGB(1, 0.15, 0.1);
        m.emissiveIntensity = v * 0.8;
      }
    }
    this.flashT -= dt;
    this.flashMesh.visible = this.flashT > 0;
  }

  dispose() {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        if (o instanceof THREE.Mesh) o.geometry.dispose(); // sprites share one geometry
        const m = o.material as THREE.Material & { map?: THREE.Texture | null };
        if (m.map && m.map !== flashTex) m.map.dispose();
        m.dispose();
      }
    });
  }
}
