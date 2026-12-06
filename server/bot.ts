// Simple server-side bot: wanders the map, hunts what it hears, and fights what it sees.
import { EYE_HEIGHT, RIFLE } from '../shared/constants';
import { angleDiff, applySpread, clamp, dirFromYawPitch, dist3, yawTowards, type Vec3 } from '../shared/math';
import { lineOfSight } from '../shared/physics';
import { MAP_BOXES } from '../shared/map';
import { findPath, randomFreePoint, segmentClear } from './nav';
import type { Game, Player } from './game';

// Difficulty: set BOT_SKILL=easy|normal|hard when starting the server
const SKILLS = {
  easy: { spread: 0.06, react: [0.7, 1.2], turn: 3.5, pause: [0.6, 1.2], view: 40 },
  normal: { spread: 0.042, react: [0.45, 0.9], turn: 4.2, pause: [0.4, 0.9], view: 50 },
  hard: { spread: 0.028, react: [0.3, 0.6], turn: 5.5, pause: [0.25, 0.6], view: 60 },
} as const;
const requested = (process.env.BOT_SKILL ?? 'normal').trim().toLowerCase();
// hasOwn, not `in`: `in` also accepts inherited names such as "constructor"
export const SKILL_NAME = Object.hasOwn(SKILLS, requested) ? (requested as keyof typeof SKILLS) : 'normal';
const SKILL = SKILLS[SKILL_NAME];

const BOT_SPEED = 4.6;
const TURN_SPEED = SKILL.turn; // rad/s
const VIEW_DISTANCE = SKILL.view;
const HALF_FOV = 1.25; // rad
const BOT_SPREAD = SKILL.spread;

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Bot {
  private path: Vec3[] = [];
  private targetId: string | null = null;
  private reactAt = 0;
  private nextThink = 0;
  private nextShot = 0;
  private burstLeft = 4;
  private ammo: number = RIFLE.magSize;
  private reloadUntil = 0;
  private aimErrYaw = 0;
  private aimErrPitch = 0;
  private strafe = 0;
  private strafeUntil = 0;
  private lastSeenPos: Vec3 | null = null;
  private lastSeenAt = -99;
  private lastAttacker: string | null = null;
  private lastHurtAt = -99;
  private stuckCheckAt = 0;
  private stuckFrom: Vec3 = [0, 0, 0];

  onSpawn() {
    this.path = [];
    this.targetId = null;
    this.lastSeenPos = null;
    this.ammo = RIFLE.magSize;
    this.reloadUntil = 0;
  }

  onHurt(attacker: Player, now: number) {
    this.lastAttacker = attacker.id;
    this.lastHurtAt = now;
    // "Hear" where the shots came from
    if (!this.targetId) {
      this.lastSeenPos = [...attacker.pos] as Vec3;
      this.lastSeenAt = now;
      this.path = [];
    }
  }

  update(me: Player, game: Game, dt: number) {
    const now = game.time;
    const vel = me.body.vel;
    if (!me.alive || game.phase !== 'playing') {
      vel[0] = vel[2] = 0;
      return;
    }
    const eye: Vec3 = [me.pos[0], me.pos[1] + EYE_HEIGHT, me.pos[2]];

    if (now >= this.nextThink) {
      this.nextThink = now + 0.12;
      this.pickTarget(me, game, eye, now);
    }
    const target = this.targetId ? game.players.get(this.targetId) : undefined;

    if (target && target.alive) {
      this.fight(me, target, game, eye, dt, now);
    } else {
      this.targetId = null;
      this.roam(me, dt, now);
    }
    if (now >= this.reloadUntil && this.ammo <= 0) this.ammo = RIFLE.magSize;
  }

  private pickTarget(me: Player, game: Game, eye: Vec3, now: number) {
    let best: Player | null = null;
    let bestScore = Infinity;
    for (const o of game.players.values()) {
      if (o === me || !o.alive) continue;
      const chest: Vec3 = [o.pos[0], o.pos[1] + 1.2, o.pos[2]];
      const d = dist3(eye, chest);
      if (d > VIEW_DISTANCE) continue;
      const yawTo = yawTowards(chest[0] - eye[0], chest[2] - eye[2]);
      const inFov = Math.abs(angleDiff(me.yaw, yawTo)) < HALF_FOV;
      const alerted = this.lastAttacker === o.id && now - this.lastHurtAt < 2.5;
      if (!inFov && !alerted && d > 5) continue;
      if (!lineOfSight(eye, chest, MAP_BOXES)) continue;
      // Prefer the current target, then whoever is closest
      const score = d - (o.id === this.targetId ? 8 : 0) - (alerted ? 6 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = o;
      }
    }
    if (best) {
      if (best.id !== this.targetId) {
        // Human-like reaction time and initial aim error
        this.reactAt = now + rand(SKILL.react[0], SKILL.react[1]);
        this.aimErrYaw = rand(-0.3, 0.3);
        this.aimErrPitch = rand(-0.1, 0.1);
      }
      this.targetId = best.id;
      this.lastSeenPos = [...best.pos] as Vec3;
      this.lastSeenAt = now;
      this.path = [];
    } else {
      this.targetId = null;
    }
  }

  private fight(me: Player, target: Player, game: Game, eye: Vec3, dt: number, now: number) {
    const tx = target.pos[0] - eye[0];
    const tz = target.pos[2] - eye[2];
    const ty = target.pos[1] + 1.25 - eye[1];
    const flat = Math.hypot(tx, tz);

    // Aim error shrinks while tracking
    const decay = Math.exp(-1.8 * dt);
    this.aimErrYaw *= decay;
    this.aimErrPitch *= decay;
    const wantYaw = yawTowards(tx, tz) + this.aimErrYaw;
    const wantPitch = Math.atan2(ty, flat) + this.aimErrPitch;
    this.turnTowards(me, wantYaw, wantPitch, dt);

    // Shooting (in bursts, with reloads)
    const aimed = Math.abs(angleDiff(me.yaw, wantYaw)) < 0.07;
    if (aimed && now >= this.reactAt && now >= this.nextShot && now >= this.reloadUntil && this.ammo > 0) {
      const moving = Math.hypot(me.body.vel[0], me.body.vel[2]) > 0.5;
      const dir = applySpread(dirFromYawPitch(me.yaw, me.pitch), BOT_SPREAD + (moving ? 0.015 : 0));
      game.fire(me, eye, dir);
      this.ammo--;
      if (this.ammo <= 0) this.reloadUntil = now + RIFLE.reloadTime + 0.2;
      if (--this.burstLeft <= 0) {
        this.burstLeft = Math.floor(rand(3, 8));
        this.nextShot = now + rand(SKILL.pause[0], SKILL.pause[1]);
      } else {
        this.nextShot = now + RIFLE.fireInterval;
      }
    }

    // Movement: strafe, keep a comfortable distance
    if (now >= this.strafeUntil) {
      this.strafe = [-1, 0, 1][Math.floor(Math.random() * 3)];
      this.strafeUntil = now + rand(0.4, 1.3);
    }
    const fwdAmt = flat > 24 ? 1 : flat < 7 ? -0.8 : 0;
    const y = yawTowards(tx, tz);
    const fx = -Math.sin(y), fz = -Math.cos(y);
    const rx = Math.cos(y), rz = -Math.sin(y);
    let mx = fx * fwdAmt + rx * this.strafe;
    let mz = fz * fwdAmt + rz * this.strafe;
    const ml = Math.hypot(mx, mz);
    if (ml > 0.01) {
      mx /= ml; mz /= ml;
      // Don't strafe into walls
      const ahead: Vec3 = [me.pos[0] + mx * 0.9, 0, me.pos[2] + mz * 0.9];
      if (!segmentClear(me.pos, ahead)) {
        this.strafe = -this.strafe;
        mx = mz = 0;
      }
    }
    const speed = BOT_SPEED * 0.8;
    me.body.vel[0] = mx * speed;
    me.body.vel[2] = mz * speed;
  }

  private roam(me: Player, dt: number, now: number) {
    // Go where the enemy was last seen/heard, otherwise wander
    if (this.path.length === 0) {
      const hunting = this.lastSeenPos && now - this.lastSeenAt < 5;
      const goal = hunting ? this.lastSeenPos! : randomFreePoint();
      this.path = findPath(me.pos, goal) ?? [];
      if (hunting) this.lastSeenPos = null;
      this.stuckCheckAt = now + 1.2;
      this.stuckFrom = [...me.pos] as Vec3;
    }

    // Drop waypoints we can already walk to in a straight line (smoother paths)
    while (this.path.length > 1 && segmentClear(me.pos, this.path[1])) this.path.shift();

    const wp = this.path[0];
    if (!wp) {
      me.body.vel[0] = me.body.vel[2] = 0;
      return;
    }
    const dx = wp[0] - me.pos[0];
    const dz = wp[2] - me.pos[2];
    const d = Math.hypot(dx, dz);
    if (d < 0.45) {
      this.path.shift();
      return;
    }
    me.body.vel[0] = (dx / d) * BOT_SPEED;
    me.body.vel[2] = (dz / d) * BOT_SPEED;
    this.turnTowards(me, yawTowards(dx, dz), 0, dt);

    // Unstick
    if (now >= this.stuckCheckAt) {
      const moved = Math.hypot(me.pos[0] - this.stuckFrom[0], me.pos[2] - this.stuckFrom[2]);
      if (moved < 0.4) this.path = [];
      this.stuckCheckAt = now + 1.2;
      this.stuckFrom = [...me.pos] as Vec3;
    }
  }

  private turnTowards(me: Player, yaw: number, pitch: number, dt: number) {
    const maxTurn = TURN_SPEED * dt;
    me.yaw += clamp(angleDiff(me.yaw, yaw), -maxTurn, maxTurn);
    me.yaw = Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw));
    me.pitch += clamp(pitch - me.pitch, -maxTurn, maxTurn);
    me.pitch = clamp(me.pitch, -1.2, 1.2);
  }
}
