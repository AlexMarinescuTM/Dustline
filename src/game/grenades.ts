// Grenades in the world: thrown, tumbling through the air, bouncing and rolling to a stop, until
// they go off. Each one runs the same fixed flight steps as the server (shared/grenade.ts) from the
// server's 'grenade' message, so it bounces and stops where the server's does. Your own throw is
// shown at once from your own numbers, then carried on from the server's when they arrive.
import * as THREE from 'three';
import { GRENADE } from '../../shared/constants';
import { GRENADE_STEP, stepGrenade, type Bounce, type GrenadeState } from '../../shared/grenade';
import { MAP_BOXES } from '../../shared/map';
import type { Vec3 } from '../../shared/math';
import { buildM67, grenadeMats } from './grenadeModel';
import { dressWeapon, weaponLook } from './rifleLook';

/** The same chipped paint in the hand and in flight. Keep the Blender export source independent. */
export function wornM67() {
  const m = buildM67();
  dressWeapon({ group: m.group, spoon: m.spoon, pin: m.pin }, grenadeMats(), weaponLook('grenade'));
  return m;
}

const PREDICT_TIMEOUT = 1.5; // seconds a throw of yours waits for the server before it is dropped
const MAX_STEPS = 240; // most steps in one frame (after a stall the rest are skipped)

interface WorldGrenade {
  id: number | null; // the server's id (null: your own throw, not yet confirmed)
  owner: string;
  state: GrenadeState;
  acc: number; // time not yet stepped (s)
  age: number; // since it was thrown (s)
  mesh: THREE.Object3D;
  spin: THREE.Vector3; // tumbling in the air (rad/s, world axis × speed)
}

export class Grenades {
  private list: WorldGrenade[] = [];
  private spare: THREE.Object3D[] = [];
  private template: THREE.Object3D;
  private q = new THREE.Quaternion();
  private axis = new THREE.Vector3();
  /** A bounce hard enough to hear. */
  onBounce: ((b: Bounce) => void) | null = null;

  constructor(private scene: THREE.Scene) {
    // In flight the lever and pin are gone (the lever flies off as debris)
    const m = wornM67();
    m.spoon.visible = false;
    m.pin.visible = false;
    this.template = m.group;
    // A hidden one in the scene, so compiling the scene while the match loads (Engine) covers its
    // shaders and the first throw doesn't stall
    const sample = this.template.clone();
    sample.visible = false;
    scene.add(sample);
  }

  private mesh() {
    const mesh = this.spare.pop() ?? this.template.clone();
    this.scene.add(mesh);
    return mesh;
  }

  private make(id: number | null, owner: string, pos: Vec3, vel: Vec3): WorldGrenade {
    // Thrown overhand it tumbles end over end, forward; a lob turns slower
    const speed = Math.hypot(vel[0], vel[1], vel[2]);
    const spin = new THREE.Vector3(vel[2], 0, -vel[0]).normalize().multiplyScalar(-(4 + speed * 0.5));
    const g: WorldGrenade = { id, owner, state: { pos: [...pos], vel: [...vel], resting: false }, acc: 0, age: 0, mesh: this.mesh(), spin };
    g.mesh.position.set(...pos);
    this.list.push(g);
    return g;
  }

  /** Your own throw, shown at once (`owner`: your id). */
  predict(owner: string, pos: Vec3, vel: Vec3, rotation: THREE.Quaternion) {
    this.make(null, owner, pos, vel).mesh.quaternion.copy(rotation);
  }

  /**
   * A grenade the server says was thrown. If it is one of yours already in the air, it carries on
   * from the server's start, flown on for as long as yours has been in the air.
   */
  add(id: number, owner: string, pos: Vec3, vel: Vec3) {
    if (this.list.some((g) => g.id === id)) return;
    const mine = this.list.find((g) => g.id === null && g.owner === owner);
    if (!mine) {
      this.make(id, owner, pos, vel).mesh.quaternion.random();
      return;
    }
    mine.id = id;
    mine.state = { pos: [...pos], vel: [...vel], resting: false };
    const steps = Math.min(MAX_STEPS * 4, Math.floor(mine.age / GRENADE_STEP));
    for (let i = 0; i < steps; i++) stepGrenade(mine.state, MAP_BOXES);
    mine.acc = mine.age - steps * GRENADE_STEP;
  }

  /** A grenade went off: it is gone. */
  remove(id: number) {
    const i = this.list.findIndex((g) => g.id === id);
    if (i < 0) return;
    this.drop(i);
  }

  private drop(i: number) {
    const g = this.list[i];
    this.scene.remove(g.mesh);
    this.spare.push(g.mesh);
    this.list.splice(i, 1);
  }

  /** Every grenade gone (a new match). */
  clear() {
    for (let i = this.list.length - 1; i >= 0; i--) this.drop(i);
  }

  /** Grenades in the world: where each is (for the sound of one rolling, or a bot's caution). */
  get positions(): readonly Vec3[] {
    return this.list.map((g) => g.state.pos);
  }

  update(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const g = this.list[i];
      g.age += dt;
      if (g.id === null && g.age > PREDICT_TIMEOUT) {
        this.drop(i); // the server never took the throw
        continue;
      }
      if (g.age > GRENADE.fuse + 2) {
        this.drop(i); // its blast was missed (it would have gone off by now)
        continue;
      }
      g.acc += dt;
      let steps = 0;
      while (g.acc >= GRENADE_STEP && steps < MAX_STEPS) {
        const b = stepGrenade(g.state, MAP_BOXES);
        g.acc -= GRENADE_STEP;
        steps++;
        if (b) {
          this.onBounce?.(b);
          g.spin.multiplyScalar(0.5); // a bounce takes some of the spin out of it
        }
      }
      if (steps === MAX_STEPS) g.acc = 0;
      const { pos, vel, resting } = g.state;
      // Drawn a little ahead of the last step, so it moves smoothly at any frame rate
      const ahead = resting ? 0 : g.acc;
      g.mesh.position.set(pos[0] + vel[0] * ahead, pos[1] + vel[1] * ahead, pos[2] + vel[2] * ahead);
      if (resting) continue;
      const flat = Math.hypot(vel[0], vel[2]);
      if (vel[1] === 0 && flat > 0.01) {
        // Rolling along a floor: turning as fast as it goes
        this.axis.set(vel[2], 0, -vel[0]).divideScalar(flat);
        this.q.setFromAxisAngle(this.axis, (flat / GRENADE.radius) * dt);
      } else {
        const w = g.spin.length();
        if (w < 1e-3) continue;
        this.q.setFromAxisAngle(this.axis.copy(g.spin).divideScalar(w), w * dt);
      }
      g.mesh.quaternion.premultiply(this.q);
    }
  }
}
