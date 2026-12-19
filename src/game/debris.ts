// Things that fall out of guns and grenades: spent casings, dropped magazines and the safety
// levers that fly off thrown grenades. They fly, spin, bounce off the level and come to rest on the
// ground, where they stay for a while before sinking away.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP_BOXES } from '../../shared/map';
import { raycastWorld } from '../../shared/physics';
import type { Vec3 } from '../../shared/math';
import { grenadeMats, spoonGeometry } from './grenadeModel';
import { shellDebrisGeometry } from './shotgunModel';
import { FINE_SHADOW_LAYER } from './shadowCascade';

export type DebrisKind = 'rifle' | 'pistol' | 'sniper' | 'mp5' | 'shotgun' | 'rifleMag' | 'pistolMag' | 'sniperMag' | 'mp5Mag' | 'spoon';

const GRAVITY = 9.8;
const RESTITUTION = 0.35; // how much of the speed into a surface comes back out
const FRICTION = 0.65; // how much of the speed along a surface is kept per bounce

interface KindInfo {
  cap: number; // how many can exist at once (the oldest is reused)
  life: number; // seconds on the ground before sinking away
  rest: number; // height of the centre above the surface when lying down
  /** Which of the sun's shadow maps it casts in: only the fine one round the player (small things), or both. */
  shadows: 'fine' | 'all';
}

const KINDS: Record<DebrisKind, KindInfo> = {
  // Casings cast shadows too: only the sun's fine map round the player is sharp enough to show
  // them, so they (and the spoon) are drawn only into that one (FINE_SHADOW_LAYER)
  rifle: { cap: 80, life: 20, rest: 0.0048, shadows: 'fine' },
  pistol: { cap: 60, life: 20, rest: 0.0049, shadows: 'fine' },
  sniper: { cap: 30, life: 20, rest: 0.0075, shadows: 'fine' },
  mp5: { cap: 80, life: 20, rest: 0.0049, shadows: 'fine' }, // 9 mm, as the pistol's
  shotgun: { cap: 30, life: 20, rest: 0.0104, shadows: 'fine' }, // a 12 gauge hull, on its side
  rifleMag: { cap: 8, life: 30, rest: 0.014, shadows: 'all' },
  pistolMag: { cap: 8, life: 30, rest: 0.013, shadows: 'all' },
  sniperMag: { cap: 6, life: 30, rest: 0.0115, shadows: 'all' },
  mp5Mag: { cap: 8, life: 30, rest: 0.0125, shadows: 'all' },
  spoon: { cap: 6, life: 30, rest: 0.006, shadows: 'fine' },
};

interface Piece {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  spin: THREE.Vector3; // angular velocity (rad/s)
  age: number;
  resting: boolean;
  settle: THREE.Quaternion | null;
  bounces: number;
  born: number; // for reusing the oldest
}

/** Geometry of each kind. Its long axis is local Y, centred on the origin. */
function geometry(kind: DebrisKind): THREE.BufferGeometry {
  switch (kind) {
    case 'rifle': {
      // 7.62 mm case: body, shoulder, neck
      const pts = [[0, 0], [0.006, 0], [0.006, 0.002], [0.0058, 0.039], [0.0044, 0.0435], [0.0044, 0.0512], [0, 0.0512]];
      return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 10).translate(0, -0.0256, 0);
    }
    case 'sniper': {
      // .338 Lapua Magnum case: long and fat, a sharp shoulder and a short neck
      const pts = [[0, 0], [0.0075, 0], [0.0075, 0.0015], [0.0071, 0.002], [0.0073, 0.0026], [0.0071, 0.0595], [0.0049, 0.0645], [0.0049, 0.0693], [0, 0.0693]];
      return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 12).translate(0, -0.0346, 0);
    }
    case 'sniperMag': {
      // the sniper rifle's (sniperModel.ts): a short, deep steel box with a floor plate
      const a = new THREE.BoxGeometry(0.023, 0.075, 0.095);
      const b = new THREE.BoxGeometry(0.026, 0.005, 0.099).translate(0, -0.039, 0);
      const g = mergeGeometries([a, b]);
      a.dispose(); b.dispose();
      return g;
    }
    case 'pistol':
    case 'mp5': {
      // 9×19 mm case (the pistol's and the MP5's)
      const pts = [[0, 0], [0.0049, 0], [0.0049, 0.019], [0, 0.019]];
      return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 10).translate(0, -0.0095, 0);
    }
    case 'rifleMag': {
      // the battle rifle's: long, nearly straight, steel, a floor plate across its foot
      const a = new THREE.BoxGeometry(0.028, 0.1, 0.08).translate(0, 0.045, 0);
      const b = new THREE.BoxGeometry(0.028, 0.09, 0.082).rotateX(0.08).translate(0, -0.045, -0.006);
      const c = new THREE.BoxGeometry(0.031, 0.005, 0.088).rotateX(0.08).translate(0, -0.092, -0.01);
      const g = mergeGeometries([a, b, c]);
      a.dispose(); b.dispose(); c.dispose();
      return g;
    }
    case 'mp5Mag': {
      // the MP5's (mp5Model.ts): a slim steel magazine, curved forward towards its foot, a floor plate across it
      const a = new THREE.BoxGeometry(0.025, 0.09, 0.034).translate(0, 0.04, 0);
      const b = new THREE.BoxGeometry(0.025, 0.08, 0.034).rotateX(-0.3).translate(0, -0.042, -0.011);
      const c = new THREE.BoxGeometry(0.028, 0.005, 0.04).rotateX(-0.3).translate(0, -0.083, -0.024);
      const g = mergeGeometries([a, b, c]);
      a.dispose(); b.dispose(); c.dispose();
      return g;
    }
    case 'shotgun':
      // a spent 12 gauge hull (shotgunModel.ts): red plastic, a brass head
      return shellDebrisGeometry();
    case 'spoon':
      return spoonGeometry();
    case 'pistolMag': {
      // as the pistol's (Weapon.ts): the body, and the base plate level across the raked grip's foot
      const a = new THREE.BoxGeometry(0.024, 0.092, 0.034);
      const b = new THREE.BoxGeometry(0.0285, 0.0034, 0.051).rotateX(0.28).translate(0, -0.0486, -0.0005);
      const g = mergeGeometries([a, b]);
      a.dispose(); b.dispose();
      return g;
    }
  }
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

class Pool {
  readonly mesh: THREE.InstancedMesh;
  readonly pieces: (Piece | null)[];
  constructor(readonly kind: DebrisKind, material: THREE.Material) {
    const info = KINDS[kind];
    this.mesh = new THREE.InstancedMesh(geometry(kind), material, info.cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; // instances move anywhere; the bounds would go stale
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    if (info.shadows === 'fine') this.mesh.layers.set(FINE_SHADOW_LAYER);
    for (let i = 0; i < info.cap; i++) this.mesh.setMatrixAt(i, HIDDEN);
    this.mesh.count = 0; // only up to the last piece in use is drawn (fit)
    this.pieces = new Array(info.cap).fill(null);
  }

  /** Draws only up to the last slot in use: empty ones (hidden, at the end) aren't drawn at all. */
  fit() {
    let n = this.pieces.length;
    while (n > 0 && !this.pieces[n - 1]) n--;
    this.mesh.count = n;
  }
}

export class Debris {
  private pools: Record<DebrisKind, Pool>;
  private clock = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private o: Vec3 = [0, 0, 0];
  private d: Vec3 = [0, 0, 0];
  /** Actual contact point and speed perpendicular to the struck face, in m/s. */
  onImpact: ((kind: DebrisKind, at: Vec3, normal: Vec3, speed: number) => void) | null = null;

  constructor(scene: THREE.Scene) {
    const brass = new THREE.MeshStandardMaterial({ color: 0xd2a650, roughness: 0.3, metalness: 0.85 });
    const mag = new THREE.MeshStandardMaterial({ color: 0x34363a, roughness: 0.5, metalness: 0.35 });
    this.pools = {
      rifle: new Pool('rifle', brass),
      pistol: new Pool('pistol', brass),
      sniper: new Pool('sniper', brass),
      mp5: new Pool('mp5', brass),
      shotgun: new Pool('shotgun', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 })),
      rifleMag: new Pool('rifleMag', mag),
      pistolMag: new Pool('pistolMag', mag),
      sniperMag: new Pool('sniperMag', mag),
      mp5Mag: new Pool('mp5Mag', mag),
      spoon: new Pool('spoon', grenadeMats().paint),
    };
    for (const p of Object.values(this.pools)) scene.add(p.mesh);
  }

  spawn(kind: DebrisKind, pos: THREE.Vector3, vel: THREE.Vector3, quat: THREE.Quaternion, spin?: THREE.Vector3) {
    const pool = this.pools[kind];
    // A free slot, or else the oldest piece
    let slot = pool.pieces.indexOf(null);
    if (slot < 0) {
      slot = 0;
      for (let i = 1; i < pool.pieces.length; i++) if (pool.pieces[i]!.born < pool.pieces[slot]!.born) slot = i;
    }
    pool.pieces[slot] = {
      pos: pos.clone(),
      vel: vel.clone(),
      quat: quat.clone(),
      spin: spin ? spin.clone() : new THREE.Vector3((Math.random() - 0.5) * 50, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 50),
      age: 0,
      resting: false,
      settle: null,
      bounces: 0,
      born: this.clock,
    };
    pool.fit();
  }

  update(dt: number) {
    if (dt <= 0) return;
    this.clock += dt;
    for (const pool of Object.values(this.pools)) {
      const info = KINDS[pool.kind];
      let changed = false;
      pool.pieces.forEach((p, i) => {
        if (!p) return;
        p.age += dt;
        const moving = !p.resting;
        if (moving) this.step(pool.kind, p, Math.min(dt, 0.05));
        const settling = p.settle !== null;
        if (p.settle) {
          p.quat.slerp(p.settle, 1 - Math.exp(-dt * 32));
          if (p.quat.angleTo(p.settle) < 0.004) {
            p.quat.copy(p.settle);
            p.settle = null;
          }
        }
        // After a while on the ground it sinks into the sand
        const sink = p.resting ? Math.max(0, p.age - info.life) : 0;
        if (sink >= 1) {
          pool.pieces[i] = null;
          pool.mesh.setMatrixAt(i, HIDDEN);
          changed = true;
          return;
        }
        if (moving || settling || sink > 0) {
          const k = 1 - sink;
          this.m.compose(this.v.copy(p.pos).setY(p.pos.y - sink * info.rest * 2), p.quat, this.s.set(k, k, k));
          pool.mesh.setMatrixAt(i, this.m);
          changed = true;
        }
      });
      if (changed) {
        pool.mesh.instanceMatrix.needsUpdate = true;
        pool.fit();
      }
    }
  }

  private step(kind: DebrisKind, p: Piece, dt: number) {
    p.vel.y -= GRAVITY * dt;
    p.vel.multiplyScalar(Math.exp(-dt * 0.3)); // a little air drag
    const dist = p.vel.length() * dt;
    const r = KINDS[kind].rest;
    if (dist > 1e-6) {
      this.o[0] = p.pos.x; this.o[1] = p.pos.y; this.o[2] = p.pos.z;
      this.d[0] = p.vel.x * dt / dist; this.d[1] = p.vel.y * dt / dist; this.d[2] = p.vel.z * dt / dist;
      const hit = raycastWorld(this.o, this.d, dist + r, MAP_BOXES);
      if (hit) {
        const n = this.v.set(hit.normal[0], hit.normal[1], hit.normal[2]);
        // Stop just short of the surface, then bounce: lose most of the speed into it, some along it
        p.pos.set(this.o[0] + this.d[0] * Math.max(0, hit.t - r), this.o[1] + this.d[1] * Math.max(0, hit.t - r), this.o[2] + this.d[2] * Math.max(0, hit.t - r));
        const into = p.vel.dot(n);
        p.vel.addScaledVector(n, -into).multiplyScalar(FRICTION).addScaledVector(n, -into * RESTITUTION);
        p.spin.multiplyScalar(0.55);
        if (-into > 0.8 && p.bounces < 3 && this.onImpact) {
          const at: Vec3 = [this.o[0] + this.d[0] * hit.t, this.o[1] + this.d[1] * hit.t, this.o[2] + this.d[2] * hit.t];
          this.onImpact(kind, at, hit.normal, -into);
        }
        p.bounces++;
        // Settled on a floor: lie down (long axis flat) where it stopped
        if (n.y > 0.7 && p.vel.length() < 0.5) {
          p.resting = true;
          p.vel.set(0, 0, 0);
          const yaw = Math.atan2(2 * (p.quat.w * p.quat.y + p.quat.x * p.quat.z), 1 - 2 * (p.quat.y * p.quat.y + p.quat.z * p.quat.z));
          p.settle = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, Math.PI / 2, 'YXZ'));
          p.pos.y = this.o[1] + this.d[1] * hit.t + r;
          return;
        }
      } else {
        p.pos.addScaledVector(p.vel, dt);
      }
    }
    const w = p.spin.length();
    if (w > 1e-4) {
      this.q.setFromAxisAngle(this.v.copy(p.spin).divideScalar(w), w * dt);
      p.quat.premultiply(this.q);
    }
  }
}
