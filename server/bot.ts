// Simple server-side bot: wanders the map, hunts what it hears, and fights what it sees.
// Every bot fights every other player, bots included (free-for-all).
import { EYE_HEIGHT, RIFLE, chestHeight, isBotSkill, reloadPlan, type BotSkill } from '../shared/constants';
import { angleDiff, applySpread, clamp, dirFromYawPitch, dist3, yawTowards, type Vec3 } from '../shared/math';
import { lineOfSight } from '../shared/physics';
import { MAP_BOXES } from '../shared/map';
import { findPath, randomFreePoint, segmentClear } from './nav';
import type { Game, Player } from './game';

interface Skill {
  spread: number; // extra aim spread, radians
  react: [number, number]; // seconds before firing at a new target
  turn: number; // rad/s
  pause: [number, number]; // seconds between bursts
  burst: [number, number]; // shots per burst
  view: number; // metres
  aimError: number; // initial yaw error on a new target, radians (pitch error is a third of it)
  aimSettle: number; // how fast that error shrinks while tracking (1/s)
  strafe: boolean; // dodges sideways while fighting
  hunt: boolean; // chases where an enemy was last seen or heard
  speed: number; // multiplier on BOT_SPEED
}

/**
 * Hard: the original "hard" bot's aim and reactions. Hard bots are HardBot (server/hardBot.ts):
 *   the same numbers, plus tactics and learning.
 * Medium: about 20% weaker than the original "normal" bot. Each number (spread, reaction,
 *   turn speed, burst pauses, view distance, aim error and how fast it settles) is 10% worse;
 *   together that gave 18% fewer kills head-to-head against the old "normal" over 100
 *   simulated matches. (20% worse on every number compounded to about 35% fewer kills.)
 * Easy: not meant to be a challenge: wide spread, slow reactions and turning, short
 *   bursts, no dodging and no chasing. It takes about 12 s to kill a player who stands still
 *   in its view at 15 m (Hard: under 2 s).
 */
export const SKILLS: Record<BotSkill, Skill> = {
  easy: {
    spread: 0.1,
    react: [1.1, 1.8],
    turn: 2.4,
    pause: [0.9, 1.6],
    burst: [2, 4],
    view: 30,
    aimError: 0.55,
    aimSettle: 0.9,
    strafe: false,
    hunt: false,
    speed: 0.8,
  },
  medium: {
    spread: 0.0462,
    react: [0.495, 0.99],
    turn: 3.78,
    pause: [0.44, 0.99],
    burst: [3, 8],
    view: 45,
    aimError: 0.33,
    aimSettle: 1.62,
    strafe: true,
    hunt: true,
    speed: 1,
  },
  hard: {
    spread: 0.028,
    react: [0.3, 0.6],
    turn: 5.5,
    pause: [0.25, 0.6],
    burst: [3, 8],
    view: 60,
    aimError: 0.3,
    aimSettle: 1.8,
    strafe: true,
    hunt: true,
    speed: 1,
  },
};

/** Reads a difficulty name such as BOT_SKILL. "normal" (the old name) means medium; anything unknown is medium. */
export function parseSkill(raw: string | undefined): BotSkill {
  const v = (raw ?? '').trim().toLowerCase();
  return isBotSkill(v) ? v : 'medium';
}

export const BOT_SPEED = 4.6;
export const HALF_FOV = 1.25; // rad

export const rand = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * The bot used for Easy and Medium. Hard uses HardBot (server/hardBot.ts), which builds on
 * the aiming, shooting, movement and path-following helpers here.
 */
export class Bot {
  protected readonly s: Skill;
  protected path: Vec3[] = [];
  protected targetId: string | null = null;
  protected reactAt = 0;
  protected nextThink = 0;
  protected nextShot = 0;
  protected burstLeft = 4;
  protected ammo: number = RIFLE.magSize;
  protected reloadUntil = 0;
  protected reloadTo: number = RIFLE.magSize; // rounds in the gun once the reload is done
  protected aimErrYaw = 0;
  protected aimErrPitch = 0;
  protected strafe = 0;
  protected strafeUntil = 0;
  protected lastSeenPos: Vec3 | null = null;
  protected lastSeenAt = -99;
  protected lastAttacker: string | null = null;
  protected lastHurtAt = -99;
  protected stuckCheckAt = 0;
  protected stuckFrom: Vec3 = [0, 0, 0];

  /** `slot`: this bot's place in the lobby's bot list; it decides the name and difficulty. */
  constructor(
    readonly skill: BotSkill,
    readonly slot: number,
  ) {
    this.s = SKILLS[skill];
  }

  onSpawn() {
    this.path = [];
    this.targetId = null;
    this.lastSeenPos = null;
    this.ammo = RIFLE.magSize;
    this.reloadUntil = 0;
  }

  onHurt(attacker: Player, now: number, _amount = 0) {
    this.lastAttacker = attacker.id;
    this.lastHurtAt = now;
    // "Hear" where the shots came from
    if (!this.targetId && this.s.hunt) {
      this.lastSeenPos = [...attacker.pos] as Vec3;
      this.lastSeenAt = now;
      this.path = [];
    }
  }

  /** Called when this bot's shot wounded someone (`killed`: and finished them). */
  onDealt(_victim: Player, _amount: number, _killed: boolean) {}

  /** Called when this bot dies. */
  onDeath(_killer: Player, _now: number) {}

  /** Called when this bot is taken out of the lobby (its slot is no longer wanted). */
  onRemove() {}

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
    this.finishReload(now);
  }

  /**
   * Starts a reload with the same rules as players: from empty it is slower, with rounds left it
   * is a tactical reload that keeps the chambered round. The bot can't fire until it is done.
   */
  protected startReload(now: number) {
    const plan = reloadPlan(RIFLE, this.ammo);
    this.reloadTo = plan.capacity;
    this.ammo = 0; // marks the reload as in progress (see finishReload)
    this.reloadUntil = now + plan.time + 0.2;
  }

  protected finishReload(now: number) {
    if (now >= this.reloadUntil && this.ammo <= 0) this.ammo = this.reloadTo;
  }

  private pickTarget(me: Player, game: Game, eye: Vec3, now: number) {
    let best: Player | null = null;
    let bestScore = Infinity;
    for (const o of game.players.values()) {
      if (o === me || !o.alive) continue;
      const chest: Vec3 = [o.pos[0], o.pos[1] + chestHeight(o.crouching), o.pos[2]];
      const d = dist3(eye, chest);
      if (d > this.s.view) continue;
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
      if (best.id !== this.targetId) this.newTarget(now);
      this.targetId = best.id;
      this.lastSeenPos = [...best.pos] as Vec3;
      this.lastSeenAt = now;
      this.path = [];
    } else {
      this.targetId = null;
    }
  }

  /** Human-like reaction time and initial aim error on a new target. `scale` < 1 when pre-aimed. */
  protected newTarget(now: number, scale = 1) {
    this.reactAt = now + rand(this.s.react[0], this.s.react[1]) * scale;
    this.aimErrYaw = rand(-this.s.aimError, this.s.aimError) * scale;
    this.aimErrPitch = rand(-this.s.aimError / 3, this.s.aimError / 3) * scale;
  }

  private fight(me: Player, target: Player, game: Game, eye: Vec3, dt: number, now: number) {
    // Mid-chest, lower when the target crouches (standing: 1.25 as before)
    const aimY = target.pos[1] + chestHeight(target.crouching) + 0.05;
    this.aimAndShoot(me, game, eye, [target.pos[0], aimY, target.pos[2]], dt, now);
    this.fightMove(me, target.pos, now, 7, 24);
  }

  /** Turns towards `aim` (with the shrinking aim error) and fires in bursts once on target. */
  protected aimAndShoot(me: Player, game: Game, eye: Vec3, aim: Vec3, dt: number, now: number) {
    const tx = aim[0] - eye[0];
    const tz = aim[2] - eye[2];
    const ty = aim[1] - eye[1];
    const flat = Math.hypot(tx, tz);

    // Aim error shrinks while tracking
    const decay = Math.exp(-this.s.aimSettle * dt);
    this.aimErrYaw *= decay;
    this.aimErrPitch *= decay;
    const wantYaw = yawTowards(tx, tz) + this.aimErrYaw;
    const wantPitch = Math.atan2(ty, flat) + this.aimErrPitch;
    this.turnTowards(me, wantYaw, wantPitch, dt);

    // Shooting (in bursts, with reloads)
    const aimed = Math.abs(angleDiff(me.yaw, wantYaw)) < 0.07;
    if (aimed && now >= this.reactAt && now >= this.nextShot && now >= this.reloadUntil && this.ammo > 0) {
      const moving = Math.hypot(me.body.vel[0], me.body.vel[2]) > 0.5;
      const dir = applySpread(dirFromYawPitch(me.yaw, me.pitch), this.s.spread + (moving ? 0.015 : 0));
      game.fire(me, eye, dir);
      this.ammo--;
      if (this.ammo <= 0) this.startReload(now);
      if (--this.burstLeft <= 0) {
        this.burstLeft = Math.floor(rand(this.s.burst[0], this.s.burst[1]));
        this.nextShot = now + rand(this.s.pause[0], this.s.pause[1]);
      } else {
        this.nextShot = now + RIFLE.fireInterval;
      }
    }
  }

  /** Fight movement: strafe, and move in when further than `far` or back off when closer than `near`. */
  protected fightMove(me: Player, targetPos: Vec3, now: number, near: number, far: number) {
    const tx = targetPos[0] - me.pos[0];
    const tz = targetPos[2] - me.pos[2];
    const flat = Math.hypot(tx, tz);
    if (now >= this.strafeUntil) {
      this.strafe = this.s.strafe ? [-1, 0, 1][Math.floor(Math.random() * 3)] : 0;
      this.strafeUntil = now + rand(0.4, 1.3);
    }
    const fwdAmt = flat > far ? 1 : flat < near ? -0.8 : 0;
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
    const speed = BOT_SPEED * 0.8 * this.s.speed;
    me.body.vel[0] = mx * speed;
    me.body.vel[2] = mz * speed;
  }

  private roam(me: Player, dt: number, now: number) {
    // Go where the enemy was last seen/heard, otherwise wander
    if (this.path.length === 0) {
      const hunting = this.s.hunt && this.lastSeenPos && now - this.lastSeenAt < 5;
      this.setPath(me, hunting ? this.lastSeenPos! : randomFreePoint(), now);
      if (hunting) this.lastSeenPos = null;
    }
    this.followPath(me, dt, now);
  }

  protected setPath(me: Player, goal: Vec3, now: number, extraCost?: (x: number, z: number) => number) {
    this.path = findPath(me.pos, goal, extraCost) ?? [];
    this.stuckCheckAt = now + 1.2;
    this.stuckFrom = [...me.pos] as Vec3;
  }

  /**
   * Walks along `path`. The bot faces where it walks, unless `lookYaw` is a direction to face
   * instead (e.g. to watch a corner while moving) or false (don't turn: it is aiming at someone).
   * Returns false when there is no path left.
   */
  protected followPath(me: Player, dt: number, now: number, lookYaw: number | null | false = null): boolean {
    // Drop waypoints we can already walk to in a straight line (smoother paths)
    while (this.path.length > 1 && segmentClear(me.pos, this.path[1])) this.path.shift();

    const wp = this.path[0];
    if (!wp) {
      me.body.vel[0] = me.body.vel[2] = 0;
      return false;
    }
    const dx = wp[0] - me.pos[0];
    const dz = wp[2] - me.pos[2];
    const d = Math.hypot(dx, dz);
    if (d < 0.45) {
      this.path.shift();
      return this.path.length > 0;
    }
    me.body.vel[0] = (dx / d) * BOT_SPEED * this.s.speed;
    me.body.vel[2] = (dz / d) * BOT_SPEED * this.s.speed;
    if (lookYaw !== false) this.turnTowards(me, lookYaw ?? yawTowards(dx, dz), 0, dt);

    // Unstick
    if (now >= this.stuckCheckAt) {
      const moved = Math.hypot(me.pos[0] - this.stuckFrom[0], me.pos[2] - this.stuckFrom[2]);
      if (moved < 0.4) this.path = [];
      this.stuckCheckAt = now + 1.2;
      this.stuckFrom = [...me.pos] as Vec3;
    }
    return true;
  }

  protected turnTowards(me: Player, yaw: number, pitch: number, dt: number) {
    const maxTurn = this.s.turn * dt;
    me.yaw += clamp(angleDiff(me.yaw, yaw), -maxTurn, maxTurn);
    me.yaw = Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw));
    me.pitch += clamp(pitch - me.pitch, -maxTurn, maxTurn);
    me.pitch = clamp(me.pitch, -1.2, 1.2);
  }
}
