// Third-person soldier model for other players (and bots): smoothing, procedural gait and death.
//
// The body is built from rounded parts (capsules, spheres, boxes) merged per body part and
// material, so a soldier costs about two dozen draw calls. The legs are driven by two-bone IK
// towards foot targets from a gait cycle: planted feet slide back at the speed the body moves,
// so they don't skate, and the cycle follows the direction of travel (forwards, backwards,
// strafing). The upper body keeps aiming where the player looks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PlayerSnapshot } from '../../shared/protocol';
import { angleDiff, type Vec3 } from '../../shared/math';
import { flashTexture, nameTagTexture } from './textures';

const flashTex = flashTexture();

// Proportions (metres). The head centre stays at 1.6 m standing and 1.1 m crouched, where the
// server's hitboxes are (HEAD_CENTER_Y / CROUCH_HEAD_CENTER_Y).
const HIP_Y = 0.9; // hip joints above the soles, standing still
const HIP_X = 0.1; // hip joints left/right of the middle
const THIGH = 0.42;
const SHIN = 0.43;
const ANKLE_Y = 0.08; // ankle joint above the sole
const REACH = (THIGH + SHIN) * 0.999;
const CROUCH_DROP = 0.5; // how far the hips and upper body sink when crouching
const SHOULDER_Y = 0.5; // shoulder pivot above the hips
const HEAD_Y = 0.2; // head centre above the shoulder pivot (0.9 + 0.5 + 0.2 = 1.6)

const UP = new THREE.Vector3(0, 1, 0);
const smoothstep = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Collects shapes per material and merges them into one mesh per material. */
class PartBuilder {
  private byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  add(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
  ) {
    this.q.setFromEuler(this.e.set(rot[0], rot[1], rot[2]));
    this.m.compose(new THREE.Vector3(...pos), this.q, new THREE.Vector3(...scale));
    this.push(geo.applyMatrix4(this.m), mat);
  }

  /** A capsule from point a to point b (a limb segment). */
  limb(a: [number, number, number], b: [number, number, number], r: number, mat: THREE.Material, from = 0, to = 1) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const pa = va.clone().lerp(vb, from), pb = va.lerp(vb, to);
    const dir = pb.clone().sub(pa);
    const len = dir.length();
    const geo = new THREE.CapsuleGeometry(r, Math.max(0.001, len - r), 3, 10);
    this.q.setFromUnitVectors(UP, dir.normalize());
    this.m.compose(pa.add(pb).multiplyScalar(0.5), this.q, new THREE.Vector3(1, 1, 1));
    this.push(geo.applyMatrix4(this.m), mat);
  }

  private push(geo: THREE.BufferGeometry, mat: THREE.Material) {
    // mergeGeometries needs the same attributes everywhere, and all indexed
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    if (!geo.index) geo.setIndex([...Array(geo.attributes.position.count).keys()]);
    const list = this.byMat.get(mat) ?? [];
    list.push(geo);
    this.byMat.set(mat, list);
  }

  build(parent: THREE.Object3D) {
    for (const [mat, list] of this.byMat) {
      const geo = mergeGeometries(list);
      for (const g of list) g.dispose();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    this.byMat.clear();
  }
}

interface Leg {
  side: number; // -1 left, +1 right
  hip: THREE.Group; // thigh: rolls sideways, then swings forwards/backwards
  knee: THREE.Group; // shin
  ankle: THREE.Group; // boot, kept level with the ground
}

export class Soldier {
  readonly root = new THREE.Group();
  readonly position: Vec3 = [0, 0, 0];
  alive = false;

  private body = new THREE.Group(); // tips over on death (pivots at the feet)
  private pelvis = new THREE.Group(); // hips and legs; bobs and turns with the stride
  private trunk = new THREE.Group(); // torso; leans, and turns against the hips
  private upper = new THREE.Group(); // head, arms and rifle; pitches with aim
  private legs: Leg[] = [];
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
  private initialized = false;
  private last = new THREE.Vector3();
  private vel = new THREE.Vector3(); // smoothed world velocity of the rendered body
  private local = new THREE.Vector3(); // the same, in body space (forward is -z)
  private phase = 0; // gait cycle, 0..1
  private gait = 0; // 0 standing .. 1 moving, smoothed
  private air = 0; // 0 grounded .. 1 clearly airborne, smoothed
  private crouch = 0; // 0 standing .. 1 crouched, smoothed
  private targetCrouch = 0;
  private time = Math.random() * 10;
  private dyingT = 0; // seconds since death
  private fallAxis = new THREE.Vector3(1, 0, 0);
  private hitT = 0;
  private flashT = 0;
  private tmp = new THREE.Vector3();

  constructor(name: string, color: number) {
    const mat = (c: number, rough = 0.85, metal = 0) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
      this.mats.push(m);
      return m;
    };
    const team = new THREE.Color(color);
    const pants = mat(0x5b5e3e);
    const jacket = mat(0x6d7049);
    const vest = mat(team.clone().lerp(new THREE.Color(0x4a4a30), 0.5).getHex(), 0.8);
    const gear = mat(0x3d3b2c, 0.9); // pouches, belt, backpack, knee pads
    const skin = mat(0xc49a74, 0.7);
    const helmet = mat(0x4f5636, 0.75);
    const boots = mat(0x2b2620, 0.8);
    const glove = mat(0x26241f, 0.8);
    const gun = mat(0x1d1e20, 0.45, 0.4);
    const band = mat(color, 0.55);
    const lens = mat(0x0d1114, 0.2, 0.6);

    // Hips and belt
    const hips = new PartBuilder();
    hips.add(new THREE.CapsuleGeometry(0.12, 0.17, 3, 12), pants, [0, 0.03, 0], [0, 0, Math.PI / 2], [1, 1, 0.85]);
    hips.add(new THREE.BoxGeometry(0.4, 0.06, 0.25), gear, [0, 0.12, 0]);
    hips.add(new THREE.BoxGeometry(0.08, 0.11, 0.08), gear, [-0.19, 0.06, 0.06]);
    hips.add(new THREE.BoxGeometry(0.08, 0.11, 0.08), gear, [0.19, 0.06, 0.04]);
    hips.build(this.pelvis);

    // Legs: thigh (hip joint), shin (knee joint), boot (ankle joint)
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * HIP_X, 0, 0);
      hip.rotation.order = 'ZYX'; // roll applied after the forward/backward swing
      const thigh = new PartBuilder();
      thigh.limb([0, 0, 0], [0, -THIGH, 0], 0.085, pants, 0.05, 1);
      thigh.add(new THREE.BoxGeometry(0.06, 0.12, 0.1), gear, [side * 0.085, -0.2, -0.01]); // thigh pocket
      thigh.build(hip);

      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      hip.add(knee);
      const shin = new PartBuilder();
      shin.limb([0, 0, 0], [0, -SHIN, 0], 0.07, pants, 0, 0.92);
      shin.add(new THREE.BoxGeometry(0.12, 0.11, 0.06), gear, [0, -0.02, -0.07], [0.1, 0, 0]); // knee pad
      shin.build(knee);

      const ankle = new THREE.Group();
      ankle.position.y = -SHIN;
      knee.add(ankle);
      const boot = new PartBuilder();
      boot.add(new THREE.CylinderGeometry(0.075, 0.08, 0.13, 12), boots, [0, 0.0, 0]);
      boot.add(new THREE.BoxGeometry(0.13, 0.09, 0.27), boots, [0, -0.035, -0.055]);
      boot.add(new THREE.BoxGeometry(0.14, 0.025, 0.28), gear, [0, -0.07, -0.055]); // sole
      boot.build(ankle);

      this.pelvis.add(hip);
      this.legs.push({ side, hip, knee, ankle });
    }

    // Torso: jacket, plate carrier in the team colour, pouches, backpack
    const torso = new PartBuilder();
    torso.add(new THREE.CapsuleGeometry(0.15, 0.16, 4, 14), jacket, [0, 0.33, 0], [0, 0, 0], [1.25, 1, 0.8]);
    torso.add(new THREE.BoxGeometry(0.42, 0.3, 0.29), vest, [0, 0.36, -0.005]);
    torso.add(new THREE.BoxGeometry(0.36, 0.08, 0.27), vest, [0, 0.2, 0]);
    for (const x of [-0.11, 0, 0.11]) torso.add(new THREE.BoxGeometry(0.085, 0.12, 0.05), gear, [x, 0.3, -0.165]); // magazine pouches
    torso.add(new THREE.BoxGeometry(0.3, 0.33, 0.14), gear, [0, 0.38, 0.21]); // backpack
    torso.add(new THREE.CylinderGeometry(0.06, 0.06, 0.32, 10), pants, [0, 0.57, 0.2], [0, 0, Math.PI / 2]); // bedroll
    torso.add(new THREE.BoxGeometry(0.06, 0.04, 0.3), gear, [-0.14, 0.52, 0.02]); // straps
    torso.add(new THREE.BoxGeometry(0.06, 0.04, 0.3), gear, [0.14, 0.52, 0.02]);
    torso.build(this.trunk);

    // Upper body: neck, head, helmet, arms and rifle, all pivoting at the shoulders
    this.upper.position.y = SHOULDER_Y;
    this.trunk.add(this.upper);
    const up = new PartBuilder();
    up.add(new THREE.CylinderGeometry(0.055, 0.065, 0.14, 10), skin, [0, 0.08, 0.005]);
    up.add(new THREE.SphereGeometry(0.115, 16, 12), skin, [0, HEAD_Y, 0], [0, 0, 0], [0.95, 1.1, 1]);
    up.add(new THREE.SphereGeometry(0.035, 8, 6), skin, [0, HEAD_Y - 0.02, -0.115]); // nose
    up.add(
      new THREE.SphereGeometry(0.145, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      helmet, [0, HEAD_Y + 0.025, 0.008], [0, 0, 0], [1, 0.9, 1.08],
    );
    up.add(new THREE.CylinderGeometry(0.149, 0.149, 0.028, 18, 1, true), band, [0, HEAD_Y + 0.045, 0.008], [0, 0, 0], [1, 1, 1.08]);
    up.add(new THREE.BoxGeometry(0.19, 0.045, 0.05), lens, [0, HEAD_Y + 0.085, -0.138], [-0.25, 0, 0]); // goggles
    up.add(new THREE.BoxGeometry(0.04, 0.05, 0.03), skin, [-0.12, HEAD_Y - 0.005, 0]); // ears
    up.add(new THREE.BoxGeometry(0.04, 0.05, 0.03), skin, [0.12, HEAD_Y - 0.005, 0]);
    // shoulders
    up.add(new THREE.SphereGeometry(0.08, 12, 8), jacket, [-0.2, -0.02, 0.01]);
    up.add(new THREE.SphereGeometry(0.08, 12, 8), jacket, [0.2, -0.02, 0.01]);
    // arms: right hand on the grip, left hand on the handguard
    const rS: [number, number, number] = [0.2, -0.03, 0.01], rE: [number, number, number] = [0.25, -0.26, -0.09], rH: [number, number, number] = [0.115, -0.17, -0.22];
    const lS: [number, number, number] = [-0.2, -0.03, 0.01], lE: [number, number, number] = [-0.17, -0.25, -0.23], lH: [number, number, number] = [0.07, -0.13, -0.46];
    up.limb(rS, rE, 0.062, jacket);
    up.limb(rE, rH, 0.052, jacket, 0, 0.85);
    up.limb(lS, lE, 0.062, jacket);
    up.limb(lE, lH, 0.052, jacket, 0, 0.88);
    up.limb(rS, rE, 0.068, band, 0.35, 0.6); // armband
    up.add(new THREE.SphereGeometry(0.045, 10, 8), glove, rH);
    up.add(new THREE.SphereGeometry(0.045, 10, 8), glove, lH);
    // rifle
    const gx = 0.1;
    up.add(new THREE.BoxGeometry(0.055, 0.09, 0.36), gun, [gx, -0.1, -0.3]); // receiver
    up.add(new THREE.BoxGeometry(0.065, 0.075, 0.24), gun, [gx, -0.095, -0.52]); // handguard
    up.add(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 8), gun, [gx, -0.085, -0.72], [Math.PI / 2, 0, 0]); // barrel
    up.add(new THREE.CylinderGeometry(0.022, 0.022, 0.06, 8), gun, [gx, -0.085, -0.82], [Math.PI / 2, 0, 0]); // muzzle brake
    up.add(new THREE.BoxGeometry(0.045, 0.11, 0.22), gun, [gx, -0.12, -0.05]); // stock
    up.add(new THREE.BoxGeometry(0.036, 0.1, 0.05), gun, [gx, -0.18, -0.22], [0.3, 0, 0]); // grip
    up.add(new THREE.BoxGeometry(0.04, 0.16, 0.07), gun, [gx, -0.21, -0.36], [-0.25, 0, 0]); // magazine
    up.add(new THREE.BoxGeometry(0.035, 0.05, 0.13), gun, [gx, -0.03, -0.3]); // optic
    up.add(new THREE.CylinderGeometry(0.02, 0.02, 0.01, 10), lens, [gx, -0.03, -0.367], [Math.PI / 2, 0, 0]);
    up.build(this.upper);
    this.muzzle.position.set(gx, -0.085, -0.86);
    this.upper.add(this.muzzle);

    this.body.add(this.pelvis, this.trunk);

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
      // Appear in place (first sight, respawn or teleport) without a burst of speed
      this.root.position.copy(this.target);
      this.last.copy(this.target);
      this.vel.set(0, 0, 0);
      this.yaw = this.targetYaw;
      if (!this.initialized && !p.alive) this.dyingT = 10; // already lying there
      this.initialized = true;
    }
    if (respawned) {
      this.dyingT = 0;
      this.body.quaternion.identity();
      this.body.position.set(0, 0, 0);
    }
    if (wasAlive && !p.alive) {
      // Fall in a random direction, most often backwards
      const a = Math.random() < 0.55 ? Math.PI + (Math.random() - 0.5) * 1.6 : Math.random() * Math.PI * 2;
      const dx = Math.sin(a), dz = Math.cos(a); // a = 0 tips the soldier backwards (+z)
      this.fallAxis.set(dz, 0, -dx); // rotating up about this axis tips it towards (dx, dz)
    }
    this.alive = p.alive;
    this.targetCrouch = p.alive && p.crouching ? 1 : 0;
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
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const k = 1 - Math.exp(-dt * 16);
    this.root.position.lerp(this.target, k);
    this.yaw += angleDiff(this.yaw, this.targetYaw) * k;
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.root.rotation.y = this.yaw;

    const p = this.root.position;
    this.position[0] = p.x; this.position[1] = p.y; this.position[2] = p.z;

    // Velocity of the body as drawn, smoothed over ~0.1 s (snapshots arrive at 30 Hz)
    const inv = 1 / Math.max(dt, 1e-3);
    this.tmp.set((p.x - this.last.x) * inv, (p.y - this.last.y) * inv, (p.z - this.last.z) * inv);
    this.last.copy(p);
    this.vel.lerp(this.tmp, Math.min(1, dt * 10));
    this.local.set(this.vel.x, 0, this.vel.z).applyAxisAngle(UP, -this.yaw);
    const speed = this.alive ? Math.hypot(this.local.x, this.local.z) : 0;

    this.crouch += (this.targetCrouch - this.crouch) * (1 - Math.exp(-dt * 14));
    this.gait += (smoothstep(0.25, 1.4, speed) - this.gait) * Math.min(1, dt * 8);
    const airborne = this.alive && Math.abs(this.vel.y) > 1.4 ? 1 : 0;
    this.air += (airborne - this.air) * Math.min(1, dt * 8);

    // Gait: the share of the cycle a foot is planted falls from a walk to a sprint, and the
    // stride grows with speed. Planted feet move back exactly as fast as the body moves on.
    const run = smoothstep(1.5, 7.5, speed);
    const duty = THREE.MathUtils.lerp(0.62, 0.32, run);
    const dirX = speed > 1e-3 ? this.local.x / speed : 0;
    const dirZ = speed > 1e-3 ? this.local.z / speed : -1;
    // foot travel while planted; side steps are shorter (and quicker) so the legs don't cross
    const stride = Math.min(0.92, 0.3 + 0.1 * speed) * (1 - 0.25 * this.crouch) * (1 - 0.4 * Math.abs(dirX));
    const cycle = stride / duty; // ground covered per cycle
    this.phase = (this.phase + (Math.max(speed, 0.8) / cycle) * dt) % 1;
    const g = this.gait * (1 - this.air);
    const forward = -dirZ; // 1 walking forwards, -1 backwards, 0 strafing

    // Hips: sink a little while moving, lowest as each foot takes the weight; turn with the stride
    const bob = (0.012 + 0.03 * run) * g * Math.cos(4 * Math.PI * (this.phase - duty / 2));
    const idle = 1 - this.gait;
    const breathe = Math.sin(this.time * 1.8);
    let hipY = HIP_Y - CROUCH_DROP * this.crouch - (0.03 + 0.05 * run) * g - bob - 0.012 * idle * (1 + Math.sin(this.time * 0.6));
    const hipYaw = 0.14 * g * forward * Math.sin(2 * Math.PI * this.phase);
    const sway = 0.012 * idle * Math.sin(this.time * 0.6); // idle weight shift

    // Death: the knees give way, then the body falls over its feet
    let buckle = 0;
    let fall = 0;
    if (!this.alive) {
      this.dyingT += dt;
      buckle = smoothstep(0, 0.28, this.dyingT);
      const f = THREE.MathUtils.clamp((this.dyingT - 0.12) / 0.62, 0, 1);
      fall = f * f; // speeds up like a real fall and lands hard
      hipY = HIP_Y - CROUCH_DROP * this.crouch - 0.38 * buckle * (1 - 0.7 * fall);
    }

    this.pelvis.position.set(sway, hipY, 0);
    this.pelvis.rotation.set(0, hipYaw, 0);

    // Legs: foot targets in body space, then two-bone IK
    const lift = (0.07 + 0.1 * run) * (1 - 0.4 * this.crouch);
    this.legs.forEach((leg, i) => {
      const u = (this.phase + (i === 0 ? 0 : 0.5)) % 1;
      let s: number; // position along the direction of travel, -stride/2 .. +stride/2
      let h = 0; // foot lift
      let toe = 0; // foot pitch, toes up positive
      if (u < duty) {
        const t = u / duty;
        s = stride * (0.5 - t);
        toe = -0.55 * smoothstep(0.65, 1, t); // heel rises before toe-off
      } else {
        const t = (u - duty) / (1 - duty);
        const e = t * t * (3 - 2 * t);
        s = stride * (e - 0.5);
        h = lift * Math.sin(Math.PI * Math.pow(t, 0.75)); // highest early: heel kicks up behind
        toe = THREE.MathUtils.lerp(-0.6, 0.25, t);
      }
      // Side steps: a wider stance, and a foot never crosses over to the other side
      let fx = leg.side * (HIP_X + 0.015 + 0.07 * Math.abs(dirX) * g) + dirX * s * g;
      if (leg.side * fx < 0.05) fx = leg.side * 0.05;
      fx += sway;
      let fz = dirZ * s * g + 0.02;
      let fy = ANKLE_Y + h * g;
      toe *= g * Math.max(0, forward);
      // In the air: one knee drawn up, the other leg trailing
      if (this.air > 0.01) {
        const a = this.air;
        fx = THREE.MathUtils.lerp(fx, leg.side * HIP_X, a);
        fy = THREE.MathUtils.lerp(fy, hipY - (i === 0 ? 0.5 : 0.72), a);
        fz = THREE.MathUtils.lerp(fz, i === 0 ? -0.18 : 0.12, a);
        toe = THREE.MathUtils.lerp(toe, -0.4, a);
      }
      this.solveLeg(leg, fx, fy, fz, hipY, hipYaw, sway, toe);
    });

    // Torso: lean into the run and the crouch, turn against the hips, flinch when hit
    const lean = -(0.2 * run * Math.max(0, forward) + 0.05 * g + 0.18 * this.crouch);
    const flinch = this.hitT > 0 ? (this.hitT / 0.15) * 0.18 : 0;
    this.trunk.position.set(sway * 0.6, hipY + bob * 0.3, 0);
    this.trunk.rotation.set(lean + flinch, -hipYaw * 0.6, -0.06 * g * dirX * run + 0.01 * breathe * idle);
    // Aim: the rifle follows the view whatever the torso does
    this.upper.rotation.set(THREE.MathUtils.clamp(this.pitch, -1, 1) - this.trunk.rotation.x, hipYaw * 0.6, -this.trunk.rotation.z);
    this.upper.position.y = SHOULDER_Y + 0.006 * breathe * idle + 0.01 * g * Math.cos(4 * Math.PI * this.phase);

    if (!this.alive) {
      // Slump, then tip over around the feet; the rifle drops with the arms
      this.upper.rotation.x = THREE.MathUtils.lerp(this.upper.rotation.x, -1.15, buckle);
      this.trunk.rotation.x = THREE.MathUtils.lerp(this.trunk.rotation.x, -0.25, buckle * (1 - fall));
      this.body.quaternion.setFromAxisAngle(this.fallAxis, fall * Math.PI * 0.47);
      this.body.position.y = fall * 0.14;
    }

    this.tag.position.y = 2.15 - CROUCH_DROP * this.crouch;
    this.shield.position.y = 0.95 - CROUCH_DROP * 0.5 * this.crouch;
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

  /** Points the leg at an ankle target given in body space, keeping the boot level (plus `toe`). */
  private solveLeg(leg: Leg, fx: number, fy: number, fz: number, hipY: number, hipYaw: number, sway: number, toe: number) {
    // Into the pelvis frame (it is turned by hipYaw), relative to this hip joint
    let x = fx - sway, z = fz;
    const c = Math.cos(-hipYaw), s = Math.sin(-hipYaw);
    [x, z] = [x * c + z * s, -x * s + z * c];
    const dx = x - leg.side * HIP_X;
    const dy = fy - hipY;
    const dz = z;
    const roll = Math.atan2(dx, -dy);
    const v = Math.hypot(dx, dy); // length in the leg's plane, downwards
    const d = Math.min(REACH, Math.hypot(v, dz));
    const thighToFoot = Math.acos(THREE.MathUtils.clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1));
    const bend = Math.PI - Math.acos(THREE.MathUtils.clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
    const swing = Math.atan2(-dz, v) + thighToFoot; // positive swings the leg forwards (-z)
    leg.hip.rotation.set(swing, 0, roll);
    leg.knee.rotation.x = -bend;
    leg.ankle.rotation.set(bend - swing + toe, 0, -roll);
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
