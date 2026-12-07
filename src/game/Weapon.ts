// First-person weapon viewmodels (rendered in their own scene so they never clip into walls).
import * as THREE from 'three';
import type { WeaponId } from '../../shared/constants';
import { flashTexture } from './textures';

const SIGHT_H = 0.05; // how far the rifle's rail sits below the sight line
const SPRINT_ROT = new THREE.Euler(-0.25, 0.75, 0.35);

export interface WeaponFrame {
  ads: number; // 0..1
  speed: number; // horizontal speed (m/s)
  onGround: boolean;
  sprinting: boolean;
  reload: number | null; // 0..1 while reloading
  draw: number; // 0..1 while raising a weapon after a switch, 1 when it is ready
  lookDX: number; // mouse movement this frame (for sway)
  lookDY: number;
}

/** One first-person gun. Its origin sits on the sight line, so ADS = sights centred on screen. */
interface GunModel {
  group: THREE.Group;
  hip: THREE.Vector3; // where the gun sits in front of the camera from the hip
  ads: THREE.Vector3; // ... and when aiming down sights
  mag: THREE.Mesh;
  magBaseY: number; // the magazine's resting height
  muzzle: THREE.Object3D;
  flash: THREE.Mesh;
  kick: number; // how much the gun flips up when it fires
}

interface Materials {
  metal: THREE.Material;
  polymer: THREE.Material;
  glove: THREE.Material;
  sleeve: THREE.Material;
}

/** Helpers that add simple meshes to a group. */
function builder(g: THREE.Group) {
  const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    g.add(mesh);
    return mesh;
  };
  /** A box stretched between two points (used for forearms). */
  const limb = (from: THREE.Vector3, to: THREE.Vector3, thick: number, m: THREE.Material) => {
    const d = to.clone().sub(from);
    const len = d.length();
    d.normalize();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(thick, thick, len), m);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.set(Math.asin(-d.y), Math.atan2(d.x, d.z), 0);
    g.add(mesh);
  };
  return { part, limb };
}

const cyl = (r: number, len: number) => new THREE.CylinderGeometry(r, r, len, 12).rotateX(Math.PI / 2);

function addFlash(muzzle: THREE.Object3D, size: number) {
  const flash = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  flash.position.z = -0.03;
  flash.visible = false;
  muzzle.add(flash);
  return flash;
}

/** M4 carbine with a red-dot sight. */
function buildRifle({ metal, polymer, glove, sleeve }: Materials): GunModel {
  const g = new THREE.Group();
  const { part, limb } = builder(g);

  part(new THREE.BoxGeometry(0.055, 0.085, 0.32), metal, 0, -0.072, 0); // receiver
  part(new THREE.BoxGeometry(0.066, 0.072, 0.27), polymer, 0, -0.068, -0.29); // handguard
  part(new THREE.BoxGeometry(0.02, 0.012, 0.56), metal, 0, -0.026, -0.12); // top rail
  part(cyl(0.012, 0.24), metal, 0, -0.068, -0.53); // barrel
  part(cyl(0.019, 0.07), metal, 0, -0.068, -0.66); // muzzle brake
  part(new THREE.BoxGeometry(0.05, 0.075, 0.24), polymer, 0, -0.085, 0.27); // stock
  part(new THREE.BoxGeometry(0.055, 0.1, 0.03), metal, 0, -0.09, 0.4); // butt pad
  part(new THREE.BoxGeometry(0.038, 0.11, 0.05), polymer, 0, -0.15, 0.1, -0.35); // grip
  part(new THREE.BoxGeometry(0.03, 0.03, 0.02), metal, 0, -0.045, -0.38); // front sight block
  const mag = part(new THREE.BoxGeometry(0.035, 0.17, 0.075), metal, 0, -0.19, -0.07, 0.22);

  const firstSight = g.children.length;
  // Red-dot sight on a riser: a frame around a window centred on the sight line (y = 0).
  // The gun itself sits SIGHT_H below the sight line so it blocks less of the view when aiming.
  const sz = -0.03, sd = 0.055, ww = 0.05, wh = 0.04, t = 0.006;
  part(new THREE.BoxGeometry(ww + t * 2, t * 1.5, sd), metal, 0, -wh / 2 - t * 0.75, sz); // bottom
  part(new THREE.BoxGeometry(ww + t * 2, t, sd), metal, 0, wh / 2 + t / 2, sz); // top
  part(new THREE.BoxGeometry(t, wh + t * 2.5, sd), metal, -ww / 2 - t / 2, -t * 0.25, sz); // left
  part(new THREE.BoxGeometry(t, wh + t * 2.5, sd), metal, ww / 2 + t / 2, -t * 0.25, sz); // right
  part(new THREE.BoxGeometry(0.026, SIGHT_H - wh / 2 - 0.009, 0.05), metal, 0, -(SIGHT_H + wh / 2 + 0.009) / 2 - 0.0, sz); // riser
  const lens = part(
    new THREE.PlaneGeometry(ww, wh),
    new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.1, depthWrite: false }),
    0, 0, sz - sd / 2,
  );
  lens.renderOrder = 1;
  const dot = part(
    new THREE.CircleGeometry(0.0016, 16),
    new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false, depthTest: false }),
    0, 0, sz - sd / 2 - 0.0005,
  );
  dot.renderOrder = 2;
  const lastSight = g.children.length;

  // Gloved hands + forearms
  part(new THREE.BoxGeometry(0.06, 0.08, 0.1), glove, 0.01, -0.15, 0.12, -0.3);
  limb(new THREE.Vector3(0.02, -0.17, 0.15), new THREE.Vector3(0.16, -0.42, 0.45), 0.085, sleeve);
  part(new THREE.BoxGeometry(0.07, 0.06, 0.11), glove, -0.012, -0.112, -0.3, 0, 0, 0.3);
  limb(new THREE.Vector3(-0.03, -0.13, -0.27), new THREE.Vector3(-0.42, -0.42, 0.0), 0.085, sleeve);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, -0.068, -0.71);
  g.add(muzzle);

  // Drop everything except the sight so the rail sits SIGHT_H below the sight line
  g.children.forEach((c, i) => {
    if (i < firstSight || i >= lastSight) c.position.y -= SIGHT_H - 0.02;
  });

  return {
    group: g,
    hip: new THREE.Vector3(0.2, -0.16, -0.44),
    ads: new THREE.Vector3(0, 0, -0.36),
    mag,
    magBaseY: mag.position.y,
    muzzle,
    flash: addFlash(muzzle, 0.22),
    kick: 1,
  };
}

/** Pistol with iron sights, held in both hands. */
function buildPistol({ metal, polymer, glove, sleeve }: Materials): GunModel {
  const g = new THREE.Group();
  const { part, limb } = builder(g);
  const rake = -0.25; // the grip leans back

  part(new THREE.BoxGeometry(0.03, 0.034, 0.19), metal, 0, -0.025, -0.035); // slide (top at y = -0.008)
  part(new THREE.BoxGeometry(0.028, 0.022, 0.15), polymer, 0, -0.053, -0.045); // frame
  part(new THREE.BoxGeometry(0.03, 0.095, 0.045), polymer, 0, -0.1, 0.04, rake); // grip
  part(new THREE.BoxGeometry(0.006, 0.006, 0.045), polymer, 0, -0.08, -0.012); // trigger guard
  part(new THREE.BoxGeometry(0.006, 0.022, 0.006), polymer, 0, -0.07, -0.034);
  part(new THREE.BoxGeometry(0.004, 0.016, 0.005), metal, 0, -0.068, -0.004); // trigger
  const mag = part(new THREE.BoxGeometry(0.024, 0.1, 0.034), metal, 0, -0.106, 0.042, rake);

  // Iron sights: the tops of the rear notch and the front post sit on the sight line (y = 0)
  part(new THREE.BoxGeometry(0.009, 0.009, 0.008), metal, -0.0075, -0.0045, 0.05); // rear sight, left
  part(new THREE.BoxGeometry(0.009, 0.009, 0.008), metal, 0.0075, -0.0045, 0.05); // rear sight, right
  part(
    new THREE.BoxGeometry(0.004, 0.009, 0.006),
    new THREE.MeshBasicMaterial({ color: 0xff8a1a, toneMapped: false }),
    0, -0.0045, -0.12,
  ); // front post, bright so it is easy to find

  // Two-handed grip: right hand on the grip, left hand wrapped under it
  part(new THREE.BoxGeometry(0.044, 0.065, 0.06), glove, 0.006, -0.105, 0.045, rake);
  part(new THREE.BoxGeometry(0.03, 0.06, 0.065), glove, -0.024, -0.11, 0.04, rake);
  limb(new THREE.Vector3(0.02, -0.14, 0.07), new THREE.Vector3(0.13, -0.4, 0.42), 0.075, sleeve);
  limb(new THREE.Vector3(-0.03, -0.14, 0.06), new THREE.Vector3(-0.18, -0.4, 0.42), 0.075, sleeve);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, -0.025, -0.135);
  g.add(muzzle);

  return {
    group: g,
    hip: new THREE.Vector3(0.12, -0.1, -0.3),
    ads: new THREE.Vector3(0, 0, -0.3),
    mag,
    magBaseY: mag.position.y,
    muzzle,
    flash: addFlash(muzzle, 0.13),
    kick: 2,
  };
}

export class Weapon {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private root = new THREE.Group();
  private guns: Record<WeaponId, GunModel>;
  private gun: GunModel;
  private kick = 0;
  private kickSide = 0;
  private flashT = 0;
  private bob = 0;
  private sway = new THREE.Vector2();
  private sprintT = 0;
  private landDip = 0;
  private wasGround = true;

  constructor(fov: number, aspect: number) {
    this.camera = new THREE.PerspectiveCamera(fov, aspect, 0.01, 10);
    this.scene.add(this.camera);
    this.camera.add(this.root);

    this.scene.add(new THREE.HemisphereLight(0xe8eeff, 0x6b5a40, 1.4));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.2);
    key.position.set(1, 2, 1.5);
    this.scene.add(key);

    const materials: Materials = {
      metal: new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.55, metalness: 0.15 }),
      polymer: new THREE.MeshStandardMaterial({ color: 0x8c7d58, roughness: 0.8 }),
      glove: new THREE.MeshStandardMaterial({ color: 0x3e352a, roughness: 0.9 }),
      sleeve: new THREE.MeshStandardMaterial({ color: 0x555b3b, roughness: 0.95 }),
    };
    this.guns = { rifle: buildRifle(materials), pistol: buildPistol(materials) };
    for (const g of Object.values(this.guns)) {
      g.group.visible = false;
      this.root.add(g.group);
    }
    this.gun = this.guns.rifle;
    this.gun.group.visible = true;
    this.root.position.copy(this.gun.hip);
  }

  set visible(v: boolean) {
    this.root.visible = v;
  }

  /** Show another gun. The caller animates the switch through WeaponFrame.draw. */
  setGun(id: WeaponId) {
    const next = this.guns[id];
    if (next === this.gun) return;
    this.gun.group.visible = false;
    this.gun.flash.visible = false;
    this.gun.mag.position.y = this.gun.magBaseY; // in case it was put away mid-reload
    this.gun.mag.visible = true;
    this.gun = next;
    this.gun.group.visible = true;
    this.kick = 0;
    this.flashT = 0;
  }

  fire() {
    this.kick = 1;
    this.kickSide = (Math.random() - 0.5) * 2;
    this.flashT = 0.045;
    this.gun.flash.rotation.z = Math.random() * Math.PI * 2;
    this.gun.flash.scale.setScalar(0.8 + Math.random() * 0.5);
  }

  /** Muzzle position in camera space (multiply by the world camera matrix to get world space). */
  getMuzzleCameraSpace(out = new THREE.Vector3()) {
    this.scene.updateMatrixWorld();
    return this.gun.muzzle.getWorldPosition(out);
  }

  update(dt: number, f: WeaponFrame) {
    const gun = this.gun;
    // Kick recovery
    this.kick *= Math.exp(-dt * 20);
    this.flashT -= dt;
    gun.flash.visible = this.flashT > 0;

    this.sprintT += ((f.sprinting ? 1 : 0) - this.sprintT) * (1 - Math.exp(-dt * 10));
    if (f.onGround && !this.wasGround) this.landDip = 1;
    this.wasGround = f.onGround;
    this.landDip *= Math.exp(-dt * 8);

    // Bob
    const moving = f.onGround ? Math.min(1, f.speed / 5.5) : 0;
    this.bob += dt * (6 + f.speed * 1.2) * (moving > 0.05 ? 1 : 0);
    const bobAmt = moving * (1 - f.ads * 0.85) * (1 + this.sprintT * 0.8);
    const bx = Math.sin(this.bob) * 0.012 * bobAmt;
    const by = -Math.abs(Math.cos(this.bob)) * 0.012 * bobAmt;

    // Sway lags behind mouse look
    const swayScale = 1 - f.ads * 0.8;
    this.sway.x += (-f.lookDX * 0.0004 * swayScale - this.sway.x) * Math.min(1, dt * 8);
    this.sway.y += (f.lookDY * 0.0004 * swayScale - this.sway.y) * Math.min(1, dt * 8);
    this.sway.clampScalar(-0.04, 0.04);

    // Reload dip
    let dip = 0;
    let magDrop = 0;
    if (f.reload !== null) {
      dip = Math.sin(Math.min(1, f.reload) * Math.PI);
      const p = f.reload;
      magDrop = p < 0.2 ? p / 0.2 : p < 0.55 ? 1 : p < 0.75 ? 1 - (p - 0.55) / 0.2 : 0;
    }
    gun.mag.position.y = gun.magBaseY - magDrop * 0.3;
    gun.mag.visible = magDrop < 0.95;

    // After a switch the gun comes up from below the screen, fast at first then settling
    const lower = Math.pow(1 - Math.min(1, Math.max(0, f.draw)), 3);

    const pos = new THREE.Vector3().lerpVectors(gun.hip, gun.ads, f.ads);
    pos.x += bx + this.sway.x + this.sprintT * -0.05;
    pos.y += by + this.sway.y - dip * 0.08 - this.landDip * 0.03 - this.sprintT * 0.04 - lower * 0.25;
    pos.z += this.kick * (0.045 - f.ads * 0.02);
    this.root.position.copy(pos);

    this.root.rotation.set(
      this.kick * gun.kick * 0.07 * (1 - f.ads * 0.6) - dip * 0.45 + SPRINT_ROT.x * this.sprintT - lower * 0.6,
      this.kick * this.kickSide * 0.015 + SPRINT_ROT.y * this.sprintT + this.sway.x * 1.5,
      dip * 0.5 + SPRINT_ROT.z * this.sprintT,
    );
  }

  setFov(fov: number, aspect: number) {
    this.camera.fov = fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
