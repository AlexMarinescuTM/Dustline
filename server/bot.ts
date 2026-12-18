// Simple server-side bot: wanders the map, hunts what it hears, and fights what it sees.
// Every bot fights every other player, bots included (free-for-all).
import {
  CROUCH_EYE_HEIGHT,
  CROUCH_HEAD_CENTER_Y,
  CROUCH_SPEED,
  CROUCH_SPREAD,
  damageAt,
  HEAD_CENTER_Y,
  PISTOL,
  MP5,
  SHOTGUN,
  RIFLE,
  SNIPER,
  SPRINT_SPEED,
  WALK_SPEED,
  WEAPONS,
  WEAPON_SWITCH_TIME,
  chestHeight,
  eyeHeight,
  isBotSkill,
  reloadPlan,
  fullLoad,
  type BotSkill,
  type PrimaryId,
  type WeaponId,
} from '../shared/constants';
import { angleDiff, applySpread, clamp, dirFromYawPitch, dist3, yawTowards, type Vec3 } from '../shared/math';
import { bodyPoint, leanLimit, lineOfSight } from '../shared/physics';
import { MAP_BOXES } from '../shared/map';
import { coverNear, findPath, randomFreePoint, segmentClear } from './nav';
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
  speed: number; // multiplier on BOT_SPEED (and on BOT_SPRINT_SPEED)
  sprint: boolean; // sprints when travelling far with no enemy in sight
  sidearm: boolean; // draws the pistol when the rifle runs dry in a fight (or it is shot while reloading)
  posture: number; // seconds it keeps a posture (crouched or standing) before it changes again
  coverFight: boolean; // fights crouched from behind low cover (sandbags, crates, barriers)
  kneel: number; // 0..1: chance to kneel for a long fight in the open (steadier aim)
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
 *   in its view at 15 m (Hard: under 2 s). It sprints, but never draws the pistol: it reloads.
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
    sprint: true,
    sidearm: false,
    posture: 0.7,
    coverFight: false,
    kneel: 0,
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
    sprint: true,
    sidearm: true,
    posture: 0.4,
    coverFight: true,
    kneel: 0.35,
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
    sprint: true,
    sidearm: true,
    posture: 0.25,
    coverFight: true,
    kneel: 0.6,
  },
};

/** Reads a difficulty name such as BOT_SKILL. "normal" (the old name) means medium; anything unknown is medium. */
export function parseSkill(raw: string | undefined): BotSkill {
  const v = (raw ?? '').trim().toLowerCase();
  return isBotSkill(v) ? v : 'medium';
}

export const BOT_SPEED = 4.6;
/** Sprinting: as much faster than walking as it is for players (5.5 → 8.5 m/s), so about 7.1 m/s. */
export const BOT_SPRINT_SPEED = BOT_SPEED * (SPRINT_SPEED / WALK_SPEED);
export const HALF_FOV = 1.25; // rad
/** Sprint only when the path ahead is at least this long (m): chasing a lead, or just wandering. */
const SPRINT_CHASE = 6;
const SPRINT_ROAM = 15;
/** Hit this recently (s): still in the fight even without an enemy in view (not in the clear). */
export const COMBAT_MEMORY = 2.5;
/** Hit this recently (s): under fire. Caught reloading the rifle, it draws the pistol instead. */
const UNDER_FIRE = 1.5;
/** Crouched, bots move as much slower as players do (5.5 → 2.6 m/s), so about 2.2 m/s. */
export const BOT_CROUCH_SPEED = BOT_SPEED * (CROUCH_SPEED / WALK_SPEED);
/**
 * Heights on a soldier tested for cover: the top of the crouched body, just under its 1.0 m
 * hitbox (sandbags are 1.0 m, crates and barriers 1.1 m), and the standing chest.
 */
export const COVER_Y_CROUCHED = 0.9;
const COVER_Y_STANDING = chestHeight(false);
/** A fight further away than this (m), in the open, is one a bot may kneel for (once down, it stays down to 4 m closer). */
export const KNEEL_RANGE = 25;
/** Once down, a bot stays crouched at least this long (s): it doesn't pop up the moment a fight ends. */
const MIN_CROUCH = 0.8;
/** An enemy seen this recently (s) still counts as a threat to hide from, out of sight. */
const THREAT_MEMORY = 3;

/** m: with the shotgun in hand, a bot moves in on anyone further off than this */
export const SHOTGUN_RANGE = 9;

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Full magazines in every gun. */
const fullMags = (): Record<WeaponId, number> => ({ rifle: RIFLE.magSize, pistol: PISTOL.magSize, sniper: SNIPER.magSize, mp5: MP5.magSize, shotgun: fullLoad(SHOTGUN) });
/**
 * With the sniper rifle: once on target, the bot holds the reticle there this long (s) before it
 * fires, as a player steadies a scoped shot, and again after every bolt cycle.
 */
const SNIPER_SETTLE: [number, number] = [0.45, 0.9];
/** Its aim through the scope, standing still (radians; moving adds a quarter of the gun's own moveSpread, as for players). */
const SNIPER_BOT_SPREAD = 0.004;
/**
 * How quickly a bot's speed follows what it wants (1/s), as a player's does on the ground (14/s,
 * Engine.updateMovement): about a quarter of a second from standing to full speed, or to a stop,
 * and round turns instead of a sharp change of direction in one tick.
 */
export const BOT_ACCEL = 12;
/**
 * How quickly a bot's turning speeds up and slows down (rad/s²). It turns at up to its skill's
 * turn speed, but eases into and out of a turn, and slows down in time to stop on its aim.
 */
export const BOT_TURN_ACCEL = 45;
/** Bots miss a little more often so difficulty comes from decisions, not near-perfect aim. */
const BOT_AIM_SPREAD = 1.2;
const BOT_AIM_SETTLE = 0.8;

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
  /** The bot's primary weapon (choosePrimary); it carries the pistol too. */
  readonly primary: PrimaryId;
  /** The gun in hand, and the rounds in each gun's magazine (the reserve is endless). */
  protected weapon: WeaponId = 'rifle';
  protected mags: Record<WeaponId, number> = fullMags();
  /** With the sniper rifle: when the reticle has been held on target long enough to fire (SNIPER_SETTLE) */
  protected steadyAt = Infinity;
  protected reloading: WeaponId | null = null; // the gun being reloaded (can't fire until done)
  protected reloadUntil = 0;
  protected reloadTo: number = RIFLE.magSize; // rounds in the gun once the reload is done
  protected switchUntil = 0; // raising the other gun: no firing until then
  protected rushing = false; // the current path chases a lead (sprints sooner)
  protected aimErrYaw = 0;
  protected aimErrPitch = 0;
  protected strafe = 0;
  protected strafeUntil = 0;
  /** How fast the bot really moves (x, z) and turns (yaw, pitch): what it wants, reached gradually (step). */
  protected moveVel: [number, number] = [0, 0];
  protected yawRate = 0;
  protected pitchRate = 0;
  protected lastSeenPos: Vec3 | null = null;
  protected lastSeenAt = -99;
  protected lastAttacker: string | null = null;
  protected lastHurtAt = -99;
  protected stuckCheckAt = 0;
  protected stuckFrom: Vec3 = [0, 0, 0];
  protected postureAt = 0; // can't crouch or stand up again before this
  protected kneels = false; // kneels if this fight stays long-range (decided for each new target)
  protected inCover = false; // crouched behind low cover: stays put instead of strafing or walking
  private reloadCoverGoal: Vec3 | null = null;
  private reloadCoverSearchAt = 0;

  /** `slot`: this bot's place in the lobby's bot list; it decides the name and difficulty. */
  constructor(
    readonly skill: BotSkill,
    readonly slot: number,
  ) {
    this.s = SKILLS[skill];
    this.primary = this.choosePrimary(slot);
  }

  /**
   * Its primary weapon, by its place in the lobby (so a lobby's bots carry a mix, the same each
   * match): Easy bots the rifle; Medium bots the rifle, or (every second one) the MP5 or (every
   * fourth) the shotgun. (HardBot: its own.)
   */
  protected choosePrimary(slot: number): PrimaryId {
    if (this.skill !== 'medium' || slot % 2 === 0) return 'rifle';
    return slot % 4 === 3 ? 'shotgun' : 'mp5';
  }

  onSpawn() {
    this.moveVel = [0, 0];
    this.yawRate = this.pitchRate = 0;
    this.path = [];
    this.targetId = null;
    this.lastSeenPos = null;
    this.weapon = this.primary;
    this.mags = fullMags();
    this.steadyAt = Infinity;
    this.reloading = null;
    this.reloadUntil = this.switchUntil = 0;
    this.postureAt = 0;
    this.inCover = false;
    this.reloadCoverGoal = null;
    this.reloadCoverSearchAt = 0;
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

  /**
   * One server tick: the bot decides (update), setting the velocity it wants, and then moves
   * towards that velocity as a person would (BOT_ACCEL) instead of jumping to it.
   */
  step(me: Player, game: Game, dt: number) {
    this.update(me, game, dt);
    const vel = me.body.vel;
    if (!me.alive || game.phase !== 'playing') {
      this.moveVel = [0, 0];
      this.yawRate = this.pitchRate = 0;
      return;
    }
    const k = 1 - Math.exp(-dt * BOT_ACCEL);
    this.moveVel[0] += (vel[0] - this.moveVel[0]) * k;
    this.moveVel[1] += (vel[2] - this.moveVel[1]) * k;
    vel[0] = this.moveVel[0];
    vel[2] = this.moveVel[1];
  }

  /** How fast the bot is really moving (its speed only follows what it wants gradually: step). */
  protected speedNow() {
    return Math.hypot(this.moveVel[0], this.moveVel[1]);
  }

  update(me: Player, game: Game, dt: number) {
    const now = game.time;
    const vel = me.body.vel;
    me.scoped = false; // until it aims the sniper rifle this tick (aimAndShoot)
    if (!me.alive || game.phase !== 'playing') {
      vel[0] = vel[2] = 0;
      return;
    }
    let eye = this.eyeOf(me);

    if (now >= this.nextThink) {
      this.nextThink = now + 0.12;
      this.pickTarget(me, game, eye, now);
      const t = this.targetId ? game.players.get(this.targetId) : undefined;
      this.choosePosture(me, game, t?.alive ? t : null, now);
      eye = this.eyeOf(me);
    }
    const target = this.targetId ? game.players.get(this.targetId) : undefined;

    const fighting = !!target && target.alive;
    if (fighting) {
      this.fight(me, target, game, eye, dt, now);
    } else {
      me.lean = 0;
      this.targetId = null;
      if (this.inCover) this.holdCover(me, game, dt);
      else this.roam(me, dt, now);
    }
    this.finishReload(now);
    const inCombat = fighting || now - this.lastHurtAt < COMBAT_MEMORY;
    this.manageWeapons(now, inCombat, !inCombat);
  }

  /**
   * Starts reloading the gun in hand, with the same rules as players: from empty it is slower,
   * with rounds left it is a tactical reload that keeps the chambered round. The bot can't fire
   * until it is done. The magazine keeps its rounds meanwhile, so a cancelled reload loses none.
   */
  protected startReload(now: number) {
    const plan = reloadPlan(WEAPONS[this.weapon], this.mags[this.weapon]);
    this.reloading = this.weapon;
    this.reloadTo = plan.capacity;
    this.reloadUntil = now + plan.time + 0.2;
  }

  protected finishReload(now: number) {
    if (!this.reloading || now < this.reloadUntil) return;
    this.mags[this.reloading] = this.reloadTo;
    this.reloading = null;
  }

  /** Raises the other gun. Like a player, it can't fire meanwhile, and it cancels a reload. */
  protected switchTo(w: WeaponId, now: number) {
    this.reloading = null;
    this.weapon = w;
    this.switchUntil = now + WEAPON_SWITCH_TIME;
    this.burstLeft = this.newBurst();
  }

  /** Not reloading, not raising a gun, and rounds in the magazine. */
  protected canFire(now: number) {
    return !this.reloading && now >= this.switchUntil && this.mags[this.weapon] > 0;
  }

  /** Hit within the last UNDER_FIRE seconds. */
  protected underFire(now: number) {
    return now - this.lastHurtAt < UNDER_FIRE;
  }

  // ---- Crouching ---------------------------------------------------------------
  /** Where a soldier's eyes are: lower when crouched. */
  protected eyeOf(p: Player): Vec3 {
    return bodyPoint(p.pos, eyeHeight(p.crouching), p.crouching, p.yaw, p.lean);
  }

  /** `o`'s chest: where bots look for and aim at a soldier (out to the side when leaning). */
  protected chestOf(o: Player): Vec3 {
    return bodyPoint(o.pos, chestHeight(o.crouching), o.crouching, o.yaw, o.lean);
  }

  /**
   * The part of `o` in sight from `eye`: the chest; or, when `o` leans out from cover with the
   * chest still behind it, the head. null if neither can be seen. Returns `chest` itself when the
   * chest is in sight, so a caller that passes its own can tell the two apart.
   */
  protected sightOf(eye: Vec3, o: Player, chest: Vec3 = this.chestOf(o)): Vec3 | null {
    if (lineOfSight(eye, chest, MAP_BOXES)) return chest;
    if (Math.abs(o.lean) < 0.3) return null;
    const head = bodyPoint(o.pos, o.crouching ? CROUCH_HEAD_CENTER_Y : HEAD_CENTER_Y, o.crouching, o.yaw, o.lean);
    return lineOfSight(eye, head, MAP_BOXES) ? head : null;
  }

  /**
   * Low cover against `eyes` (the enemies to hide from): standing, someone can see the chest;
   * crouched, the body is hidden from all of them. The head may still show over the top, as it
   * does for a player crouched behind sandbags, so the bot can still see and shoot over it.
   */
  protected lowCover(me: Player, eyes: readonly Vec3[]): boolean {
    if (eyes.length === 0) return false;
    const body: Vec3 = [me.pos[0], me.pos[1] + COVER_Y_CROUCHED, me.pos[2]];
    if (eyes.some((e) => lineOfSight(e, body, MAP_BOXES))) return false;
    const chest: Vec3 = [me.pos[0], me.pos[1] + COVER_Y_STANDING, me.pos[2]];
    return eyes.some((e) => lineOfSight(e, chest, MAP_BOXES));
  }

  /** Crouched here, the bot could still see `target`'s chest (over the cover in front of it). */
  protected seesFromCrouch(me: Player, target: Player): boolean {
    const eye: Vec3 = [me.pos[0], me.pos[1] + CROUCH_EYE_HEIGHT, me.pos[2]];
    return this.sightOf(eye, target) !== null;
  }

  /**
   * Crouches or stands up. Like a player, a bot doesn't bob up and down: it keeps a posture for
   * at least `posture` seconds (shorter for better bots) before changing it again, and stays
   * down at least MIN_CROUCH seconds.
   */
  protected setCrouch(me: Player, crouch: boolean, now: number) {
    if (me.crouching === crouch || now < this.postureAt) return;
    me.crouching = crouch;
    this.postureAt = now + (crouch ? Math.max(this.s.posture, MIN_CROUCH) : this.s.posture);
  }

  /**
   * The enemies to hide from: the target, whoever shot this bot lately, and an enemy seen in the
   * last few seconds (out of sight now, perhaps because the bot ducked).
   */
  private dangerEyes(me: Player, game: Game, target: Player | null, now: number): Vec3[] {
    const eyes: Vec3[] = [];
    if (target) eyes.push(this.eyeOf(target));
    const attacker = this.lastAttacker ? game.players.get(this.lastAttacker) : undefined;
    if (attacker?.alive && attacker !== target && now - this.lastHurtAt < COMBAT_MEMORY) eyes.push(this.eyeOf(attacker));
    if (!target && this.lastSeenPos && now - this.lastSeenAt < THREAT_MEMORY) {
      eyes.push([this.lastSeenPos[0], this.lastSeenPos[1] + eyeHeight(false), this.lastSeenPos[2]]);
    }
    return eyes;
  }

  /**
   * When to crouch (Easy and Medium; Hard has its own rules in HardBot, built on the same helpers):
   * - Every bot ducks behind low cover while it can't shoot (reloading, raising the other gun).
   * - Medium also fights from behind low cover, crouched, while it can still see the enemy over
   *   it: only its head shows.
   * - Medium sometimes kneels for a long fight in the open (steadier aim), unless it is being hit.
   * Otherwise it stands, and it always stands to walk somewhere.
   */
  private choosePosture(me: Player, game: Game, target: Player | null, now: number) {
    this.postureFor(me, this.dangerEyes(me, game, target, now), target, now);
  }

  /** The rules above, against the enemy eyes given (`target`: the enemy it is fighting, if any). */
  protected postureFor(me: Player, eyes: readonly Vec3[], target: Player | null, now: number) {
    const cover = this.lowCover(me, eyes);
    const canFire = this.canFire(now);
    const coverFight = cover && canFire && this.s.coverFight && !!target && this.seesFromCrouch(me, target);
    this.inCover = cover && (!canFire || coverFight);
    const range = target ? Math.hypot(target.pos[0] - me.pos[0], target.pos[2] - me.pos[2]) : 0;
    const kneel =
      !!target &&
      !cover &&
      canFire &&
      this.kneels &&
      range > (me.crouching ? KNEEL_RANGE - 4 : KNEEL_RANGE) &&
      !this.underFire(now) &&
      this.seesFromCrouch(me, target); // kneeling mustn't lose sight of the enemy
    this.setCrouch(me, this.inCover || kneel, now);
  }

  /** Crouched behind cover with nobody in sight (reloading): stay put, facing the danger. */
  protected holdCover(me: Player, game: Game, dt: number) {
    me.body.vel[0] = me.body.vel[2] = 0;
    const from = (this.lastAttacker ? game.players.get(this.lastAttacker)?.pos : undefined) ?? this.lastSeenPos;
    if (from) this.turnTowards(me, yawTowards(from[0] - me.pos[0], from[2] - me.pos[2]), 0, dt);
  }

  /**
   * Weapon handling, once per tick, after moving and shooting.
   * - `inCombat` (an enemy in sight, or hit lately): a gun that runs dry is swapped for the other
   *   one if it has rounds (Medium and Hard: the pistol is quicker than reloading the rifle),
   *   otherwise reloaded. Shot while reloading the rifle, it draws the pistol instead.
   * - Not in combat (in the clear): back to the rifle, and the rifle is reloaded only now.
   * - `quiet` (in the clear, and nothing else going on): tops up the rifle when it has fewer than
   *   `topUpBelow` rounds (1: only when empty), then the pistol when it is below half.
   */
  protected manageWeapons(now: number, inCombat: boolean, quiet: boolean, topUpBelow = 1) {
    if (now < this.switchUntil) return;
    if (this.reloading) {
      const left = this.reloadUntil - now;
      const sidearm = this.s.sidearm && this.reloading === this.primary && this.mags.pistol > 0;
      if (inCombat && sidearm && this.underFire(now) && left > WEAPON_SWITCH_TIME + 0.3) this.switchTo('pistol', now);
      return;
    }
    const w = this.weapon;
    if (inCombat) {
      if (this.mags[w] > 0) return;
      const other: WeaponId = w === this.primary ? 'pistol' : this.primary;
      if (this.s.sidearm && this.mags[other] > 0) this.switchTo(other, now);
      else this.startReload(now);
      return;
    }
    const primary = this.primary;
    const primaryWanted = this.mags[primary] === 0 || (quiet && this.mags[primary] < topUpBelow);
    if (w === 'pistol') {
      // The primary first; the pistol is topped up once the primary is loaded and it is still quiet
      if (!primaryWanted && quiet && this.mags.pistol < PISTOL.magSize / 2) this.startReload(now);
      else this.switchTo(primary, now);
    } else if (primaryWanted) {
      this.startReload(now);
    } else if (quiet && this.s.sidearm && this.mags.pistol < PISTOL.magSize / 2) {
      this.switchTo('pistol', now); // to top it up, then back to the primary
    }
  }

  /**
   * Shots in the next burst: the skill's for the rifle, half as many again with the MP5 (its rounds
   * are lighter and it barely kicks); two to four aimed shots with the pistol; one with the sniper rifle.
   */
  protected newBurst() {
    if (this.weapon === 'sniper' || this.weapon === 'shotgun') return 1;
    const [lo, hi] = this.weapon === 'pistol' ? [2, 5] : this.s.burst;
    const k = this.weapon === 'mp5' ? 1.5 : 1;
    return Math.floor(rand(lo * k, hi * k));
  }

  /** The longest wait between two shots of one burst: an automatic's rate, the pace of clicking the pistol, or working the sniper's bolt. */
  protected shotGap() {
    if (this.weapon === 'pistol') return PISTOL.fireInterval + 0.12;
    return WEAPONS[this.weapon].fireInterval;
  }

  private pickTarget(me: Player, game: Game, eye: Vec3, now: number) {
    let best: Player | null = null;
    let bestScore = Infinity;
    for (const o of game.players.values()) {
      if (o === me || !o.alive) continue;
      const chest = this.chestOf(o);
      const d = dist3(eye, chest);
      if (d > this.s.view) continue;
      const yawTo = yawTowards(chest[0] - eye[0], chest[2] - eye[2]);
      const inFov = Math.abs(angleDiff(me.yaw, yawTo)) < HALF_FOV;
      const alerted = this.lastAttacker === o.id && now - this.lastHurtAt < 2.5;
      if (!inFov && !alerted && d > 5) continue;
      if (!this.sightOf(eye, o, chest)) continue;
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
    this.kneels = Math.random() < this.s.kneel;
  }

  private fight(me: Player, target: Player, game: Game, eye: Vec3, dt: number, now: number) {
    this.chooseLean(me, target);
    eye = this.eyeOf(me);
    this.choosePistolForFinish(me, target, now);
    // Mid-chest, lower when the target crouches (standing: 1.25 as before); the head when only
    // that shows, leaning out from cover
    const chest = this.chestOf(target);
    const seen = this.sightOf(eye, target, chest);
    const aim: Vec3 = seen && seen !== chest ? seen : [chest[0], chest[1] + 0.05, chest[2]];
    this.aimAndShoot(me, game, eye, aim, dt, now);
    if (this.seekReloadCover(me, [this.eyeOf(target)], dt, now)) return;
    // Crouched in cover or kneeling: hold the spot instead of strafing (with the shotgun it closes
    // in: its pellets do little past 15 m)
    if (me.crouching) me.body.vel[0] = me.body.vel[2] = 0;
    else if (this.weapon === 'shotgun') this.fightMove(me, target.pos, now, 3, SHOTGUN_RANGE);
    else this.fightMove(me, target.pos, now, 7, 24);
  }

  /** Turns towards `aim` (with the shrinking aim error) and fires in bursts once on target. */
  protected aimAndShoot(me: Player, game: Game, eye: Vec3, aim: Vec3, dt: number, now: number) {
    const tx = aim[0] - eye[0];
    const tz = aim[2] - eye[2];
    const ty = aim[1] - eye[1];
    const flat = Math.hypot(tx, tz);

    // Aim error shrinks while tracking
    const decay = Math.exp(-this.s.aimSettle * BOT_AIM_SETTLE * dt);
    this.aimErrYaw *= decay;
    this.aimErrPitch *= decay;
    const wantYaw = yawTowards(tx, tz) + this.aimErrYaw;
    const wantPitch = Math.atan2(ty, flat) + this.aimErrPitch;
    this.turnTowards(me, wantYaw, wantPitch, dt);

    // Shooting, in bursts (reloads and weapon swaps: manageWeapons)
    const aimed = Math.abs(angleDiff(me.yaw, wantYaw)) < 0.07;
    // The sniper rifle: scoped while on target (its lens glints), and fired only once the reticle
    // has been held there a moment
    const sniper = this.weapon === 'sniper';
    if (sniper) {
      me.scoped = aimed && !this.reloading;
      if (!aimed || this.reloading) this.steadyAt = Infinity;
      else if (this.steadyAt === Infinity) this.steadyAt = now + rand(SNIPER_SETTLE[0], SNIPER_SETTLE[1]);
    }
    const steady = !sniper || now >= this.steadyAt;
    if (aimed && steady && now >= this.reactAt && now >= this.nextShot && this.canFire(now)) {
      // Moving: still moving, if it has only just decided to stop (step)
      const moving = Math.max(this.speedNow(), Math.hypot(me.body.vel[0], me.body.vel[2])) > 0.5;
      // Crouched, the aim is steadier, as it is for players
      const base = sniper ? (SNIPER_BOT_SPREAD + (moving ? SNIPER.moveSpread / 4 : 0)) * BOT_AIM_SPREAD : (this.s.spread + (moving ? 0.015 : 0)) * BOT_AIM_SPREAD;
      const spread = base * (me.crouching ? CROUCH_SPREAD : 1);
      const dir = applySpread(dirFromYawPitch(me.yaw, me.pitch), spread);
      game.fire(me, eye, dir, this.weapon);
      this.mags[this.weapon]--;
      if (sniper) {
        // The bolt is worked, then the reticle settles on target again
        this.steadyAt = Infinity;
        this.nextShot = now + SNIPER.fireInterval + rand(0, 0.25);
      } else if (--this.burstLeft <= 0) {
        this.burstLeft = this.newBurst();
        this.nextShot = now + rand(this.s.pause[0], this.s.pause[1]);
      } else {
        // The pistol is semi-automatic: one click per shot, a little slower than it could fire
        this.nextShot = now + (this.weapon === 'pistol' ? rand(PISTOL.fireInterval + 0.02, this.shotGap()) : WEAPONS[this.weapon].fireInterval);
      }
    }
  }

  /** Peek around a nearby obstruction only when a bounded lean actually opens a shot. */
  protected chooseLean(me: Player, target: Player) {
    const chest = this.chestOf(target);
    const head = bodyPoint(target.pos, target.crouching ? CROUCH_HEAD_CENTER_Y : HEAD_CENTER_Y, target.crouching, target.yaw, target.lean);
    const points = [chest, head];
    const facing = yawTowards(target.pos[0] - me.pos[0], target.pos[2] - me.pos[2]);
    const uprightEye = bodyPoint(me.pos, eyeHeight(me.crouching), me.crouching, me.yaw, 0);
    if (points.some((p) => lineOfSight(uprightEye, p, MAP_BOXES))) {
      me.lean = 0;
      return;
    }
    let best = 0;
    for (const side of [-1, 1]) {
      const limit = leanLimit(me.pos, me.crouching, facing, side, MAP_BOXES);
      const amount = Math.min(0.9, limit);
      if (amount < 0.35) continue;
      const eye = bodyPoint(me.pos, eyeHeight(me.crouching), me.crouching, facing, side * amount);
      if (points.some((p) => lineOfSight(eye, p, MAP_BOXES))) best = side * amount;
    }
    me.lean = best;
  }

  /** Save a reload when two close pistol hits are likely to end the fight. */
  protected choosePistolForFinish(me: Player, target: Player, now: number) {
    const distance = Math.hypot(target.pos[0] - me.pos[0], target.pos[2] - me.pos[2]);
    const primary = WEAPONS[this.primary];
    const primaryShotPotential = damageAt(primary, distance) * (primary.pellets?.count ?? 1);
    if (this.s.sidearm && this.weapon === this.primary && this.mags[this.primary] <= 1 &&
      target.hp > primaryShotPotential && target.hp <= damageAt(PISTOL, distance) * 2 && distance <= 10 &&
      this.mags.pistol > 0 && now >= this.switchUntil) {
      this.switchTo('pistol', now);
    }
  }

  /** While reloading in a fight, walk to nearby cover and stay there until the reload ends. */
  protected seekReloadCover(me: Player, threats: readonly Vec3[], dt: number, now: number): boolean {
    if (!this.reloading) {
      this.reloadCoverGoal = null;
      return false;
    }
    if (this.inCover) {
      this.reloadCoverGoal = null;
      return false;
    }
    if (!this.reloadCoverGoal && now >= this.reloadCoverSearchAt) {
      this.reloadCoverSearchAt = now + 0.8;
      const cover = coverNear(me.pos, [...threats], 7);
      if (cover) {
        this.reloadCoverGoal = cover;
        this.setPath(me, cover, now);
      }
    }
    if (!this.reloadCoverGoal) return false;
    if (Math.hypot(this.reloadCoverGoal[0] - me.pos[0], this.reloadCoverGoal[2] - me.pos[2]) > 0.9) {
      this.setCrouch(me, false, now);
      this.followPath(me, dt, now, null, false);
    } else {
      me.body.vel[0] = me.body.vel[2] = 0;
      me.lean = 0;
      this.setCrouch(me, true, now);
    }
    return true;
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
    const speed = (me.crouching ? BOT_CROUCH_SPEED : BOT_SPEED * 0.8) * this.s.speed;
    me.body.vel[0] = mx * speed;
    me.body.vel[2] = mz * speed;
  }

  private roam(me: Player, dt: number, now: number) {
    // Go where the enemy was last seen/heard, otherwise wander
    if (this.path.length === 0) {
      const hunting = !!(this.s.hunt && this.lastSeenPos && now - this.lastSeenAt < 5);
      this.setPath(me, hunting ? this.lastSeenPos! : randomFreePoint(), now);
      this.rushing = hunting;
      if (hunting) this.lastSeenPos = null;
    }
    // Sprint when there is a way to go: chasing a lead, or wandering somewhere far
    const sprint = this.s.sprint && this.pathLeft(me) > (this.rushing ? SPRINT_CHASE : SPRINT_ROAM);
    this.followPath(me, dt, now, null, sprint);
  }

  /** How far the bot still has to walk along its path (m). */
  protected pathLeft(me: Player) {
    let d = 0;
    let from = me.pos;
    for (const p of this.path) {
      d += Math.hypot(p[0] - from[0], p[2] - from[2]);
      from = p;
    }
    return d;
  }

  protected setPath(me: Player, goal: Vec3, now: number, extraCost?: (x: number, z: number) => number) {
    this.path = findPath(me.pos, goal, extraCost) ?? [];
    this.stuckCheckAt = now + 1.2;
    this.stuckFrom = [...me.pos] as Vec3;
  }

  /**
   * Walks along `path`. The bot faces where it walks, unless `lookYaw` is a direction to face
   * instead (e.g. to watch a corner while moving) or false (don't turn: it is aiming at someone).
   * `sprint`: runs at sprint speed, facing where it runs, like a sprinting player (so it can't be
   * aiming at anyone). Returns false when there is no path left.
   */
  protected followPath(me: Player, dt: number, now: number, lookYaw: number | null | false = null, sprint = false): boolean {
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
    // Walking somewhere: stand up first (crouched it creeps; it can't sprint until it is up)
    this.setCrouch(me, false, now);
    const speed = (me.crouching ? BOT_CROUCH_SPEED : sprint ? BOT_SPRINT_SPEED : BOT_SPEED) * this.s.speed;
    me.body.vel[0] = (dx / d) * speed;
    me.body.vel[2] = (dz / d) * speed;
    if (sprint && !me.crouching) this.turnTowards(me, yawTowards(dx, dz), 0, dt);
    else if (lookYaw !== false) this.turnTowards(me, lookYaw ?? yawTowards(dx, dz), 0, dt);

    // Unstick
    if (now >= this.stuckCheckAt) {
      const moved = Math.hypot(me.pos[0] - this.stuckFrom[0], me.pos[2] - this.stuckFrom[2]);
      if (moved < 0.4) this.path = [];
      this.stuckCheckAt = now + 1.2;
      this.stuckFrom = [...me.pos] as Vec3;
    }
    return true;
  }

  /**
   * Turns towards a yaw and pitch at up to the skill's turn speed, easing in and out of the turn
   * (BOT_TURN_ACCEL) and slowing down in time to stop on it, as a person turns, not at one fixed
   * speed that starts and stops at once.
   */
  protected turnTowards(me: Player, yaw: number, pitch: number, dt: number) {
    const a = BOT_TURN_ACCEL, kick = a * dt; // the most the rate changes in one tick
    const turn = (err: number, rate: number) => {
      // The quickest rate that can still stop on target in time, in whole ticks, at most the
      // skill's turn speed
      const brake = -kick / 2 + Math.sqrt((kick * kick) / 4 + 2 * a * Math.abs(err));
      const want = Math.sign(err) * Math.min(this.s.turn, brake);
      rate += clamp(want - rate, -kick, kick);
      let step = rate * dt;
      // Never past the target: stop on it, keeping no more speed than one tick can take away (a
      // target that keeps moving builds it up again)
      if (step * err <= 0 ? Math.abs(err) < 1e-9 : Math.abs(step) > Math.abs(err)) {
        step = err;
        rate = clamp(err / dt, -kick, kick);
      }
      return [step, rate];
    };
    const [dy, yr] = turn(angleDiff(me.yaw, yaw), this.yawRate);
    this.yawRate = yr;
    me.yaw = Math.atan2(Math.sin(me.yaw + dy), Math.cos(me.yaw + dy));
    const [dp, pr] = turn(clamp(pitch, -1.2, 1.2) - me.pitch, this.pitchRate);
    this.pitchRate = pr;
    me.pitch = clamp(me.pitch + dp, -1.2, 1.2);
  }
}
