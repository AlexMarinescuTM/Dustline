// Shared Medium/Hard tactics and weapon handling; proficiency comes from server/bot.ts.
//
// - Hears gunfire, and remembers where each enemy was last seen or heard and how it moved.
// - Picks targets by threat: whoever is shooting at it, enemies who are hurt or busy fighting
//   someone else, and the player who killed it last.
// - Leads its aim, stands still while firing a burst (moving widens the spread) and strafes
//   between bursts, backs off to cover when it is losing (sprinting when it can't shoot) and
//   ambushes whoever follows. A pre-aimed angle means a faster, steadier first shot.
// - Weapons (server/bot.ts, manageWeapons): Medium and Hard bots cycle through all four primaries by lobby
//   slot, respect each gun's useful range, and hold each sniper shot on target before firing. They
//   draw the pistol when a close finish or empty/close-range primary makes it the better choice,
//   and seek cover for reloads.
// - Crouches (server/bot.ts, postureFor): fights from behind low cover with only its head
//   showing, ducks there to reload (early, before the rifle runs dry), kneels for long fights in
//   the open, retreats to low cover when that is much closer than full cover, and holds spots
//   crouched behind it.
// - Hunts whoever killed it, otherwise the leader: first where they were last noticed (it
//   stops once it can see that spot and holds the angle), then where they usually are
//   (learned), which it watches from a vantage point instead of walking into it. It may flank
//   instead of walking straight in, looks where the hunted player usually is while moving,
//   and avoids ground where fighters keep dying.
// - Learns through the shared BotBrain (server/brain.ts): the map, each human's habits, and
//   which fighting style wins.
// It is still free-for-all: Hard bots hunt and fight each other too.
import { CROUCH_HEAD_CENTER_Y, EYE_HEIGHT, HEAD_CENTER_Y, WEAPONS, chestHeight, type BotSkill, type PrimaryId } from '../shared/constants';
import { angleDiff, dist3, yawTowards, type Vec3 } from '../shared/math';
import { bodyPoint, lineOfSight } from '../shared/physics';
import { MAP_BOXES } from '../shared/map';
import { Bot, COMBAT_MEMORY, COVER_Y_CROUCHED, HALF_FOV, SHOTGUN_RANGE, TACTICAL_STRENGTH, rand } from './bot';
import type { BotBrain, Style } from './brain';
import { coverNear, freePointNear, randomFreePoint } from './nav';
import type { Game, Player } from './game';

const HEAR_RANGE = 45; // m: gunfire this close is heard, through walls too
const CONTACT_MEMORY = 12; // s: how long a sighting or a heard shot stays worth following
const LEAD = 0.12; // s: aim this far ahead of a moving target (covers the turning lag)
const SEARCH_MEMORY = 25; // s: don't search the same heat-map cell again this soon
const GRUDGE_TIME = 60; // s: how long it hunts the player who killed it
const OVERLOOK = 20; // m: stops this close to a searched spot once it can see it, and holds the angle
const VANTAGE_TRIES = 16; // candidate spots tried when looking for one that overlooks likely places
const SPRINT_MIN = 12; // m: sprints along a path at least this long, when nothing was seen or heard lately
/** Rounds: crouched behind low cover in a fight, it reloads its primary below this */
const EARLY_RELOAD: Record<PrimaryId, number> = { rifle: 10, sniper: 3, mp5: 14, shotgun: 3 };
/** Rounds: this few left in the primary and the enemy not close, it backs off to cover to reload */
const LOW_AMMO: Record<PrimaryId, number> = { rifle: 4, sniper: 1, mp5: 6, shotgun: 1 };
/** m: with the sniper rifle, it draws the pistol for an enemy closer than this, and goes back to the rifle past PISTOL_UNTIL */
const PISTOL_WITHIN = 8;
const PISTOL_UNTIL = 14;
/** m: with the MP5 it fights no further off than this (its rounds lose power past 25 m), whatever its style says */
const SMG_RANGE = 12;
const WATCH_DISTANCE = 15; // m: holding an angle, it takes cover from an enemy this far along it

interface Contact {
  pos: Vec3;
  vel: Vec3;
  time: number;
}

type Mode = 'move' | 'hold' | 'retreat';

export class TacticalBot extends Bot {
  private readonly tactics: number;
  private readonly dangerCost: (x: number, z: number) => number;
  private contacts = new Map<string, Contact>();
  private heardUpTo = 0; // number (seq) of the newest gunshot already processed
  private grudge: { id: string; until: number } | null = null;
  private style: Style; // the brain's own entry, so a report can tell if it was replaced meanwhile
  private life = { kills: 0, dealt: 0, taken: 0, active: false };
  private mode: Mode = 'move';
  private holdUntil = 0;
  private holdYaw = 0;
  private lookYaw: number | null = null;
  private lookUntil = 0;
  private flankGoal: Vec3 | null = null;
  private watchGoal: Vec3 | null = null; // the spot being searched, to overlook rather than walk into
  private vantageLook: Vec3 | null = null; // heading to a vantage point: the place it overlooks
  private searched = new Map<number, number>(); // heat-map cell → when it was searched
  private nextCoverCheck = 0;
  private coverUntil = 0; // holding in cover after a retreat: safe to top up, even with fresh noise
  private noRetreatUntil = 0;
  private retreatFrom: Vec3 = [0, 0, 0];
  private threatEyes: Vec3[] = [];
  private recentShooters = new Set<string>();

  constructor(
    skill: Exclude<BotSkill, 'easy'>,
    slot: number,
    private readonly brain: BotBrain,
  ) {
    super(skill, slot);
    this.tactics = TACTICAL_STRENGTH[skill];
    this.dangerCost = (x, z) => this.brain.danger(x, z) * this.tactics;
    this.style = brain.styles[0];
  }

  /** Rotate Medium and Hard bots across all primary weapons so every one is represented in a full lobby. */
  protected choosePrimary(slot: number): PrimaryId {
    // Keep tactical lobbies balanced across the complete primary roster.
    return (['mp5', 'sniper', 'rifle', 'shotgun'] as const)[slot % 4];
  }

  // ---- Life events ------------------------------------------------------------------
  onSpawn() {
    this.endLife(false); // a life cut short by a match restart still counts (without a death)
    super.onSpawn();
    this.mode = 'move';
    this.flankGoal = null;
    this.watchGoal = this.vantageLook = null;
    this.noRetreatUntil = 0;
    this.style = this.brain.styles[this.brain.pickStyle()];
    this.life = { kills: 0, dealt: 0, taken: 0, active: true };
  }

  onHurt(attacker: Player, now: number, amount = 0) {
    super.onHurt(attacker, now, amount);
    this.life.taken += amount;
    this.note(attacker.id, attacker.pos, now);
    if (this.mode === 'hold') this.mode = 'move'; // stop waiting, react
  }

  onDealt(victim: Player, amount: number, killed: boolean) {
    this.life.dealt += amount;
    if (!killed) return;
    this.life.kills++;
    this.contacts.delete(victim.id);
    if (this.grudge?.id === victim.id) this.grudge = null;
  }

  onDeath(killer: Player, now: number) {
    this.endLife(true);
    this.grudge = { id: killer.id, until: now + GRUDGE_TIME * this.tactics };
  }

  onRemove() {
    this.endLife(false); // taken out of the lobby mid-life: the life still counts (without a death)
  }

  private endLife(died: boolean) {
    if (!this.life.active) return;
    const l = this.life;
    // Medium can use learned styles, but its handicap must not bias Hard's style rewards.
    if (this.skill === 'hard') this.brain.reportLife(this.style, l.kills + l.dealt / 100 - l.taken / 100 - (died ? 1 : 0));
    l.active = false;
  }

  // ---- Every tick -------------------------------------------------------------------
  update(me: Player, game: Game, dt: number) {
    const now = game.time;
    me.scoped = false; // until it aims the sniper rifle this tick (aimAndShoot)
    if (!me.alive || game.phase !== 'playing') {
      me.body.vel[0] = me.body.vel[2] = 0;
      return;
    }
    // First, so everything this tick sees a reload that has just finished as done
    this.finishReload(now);
    let eye = this.eyeOf(me);
    if (now >= this.nextThink) {
      this.nextThink = now + 0.1 / this.tactics;
      this.think(me, game, eye, now);
      const t = this.targetId ? game.players.get(this.targetId) : undefined;
      this.choosePostureHard(me, game, t?.alive ? t : null, now);
      eye = this.eyeOf(me);
    }
    const target = this.targetId ? game.players.get(this.targetId) : undefined;
    const fighting = !!target && target.alive;
    if (fighting) this.engage(me, target, game, eye, dt, now);
    else {
      me.lean = 0;
      this.targetId = null;
      this.explore(me, game, dt, now);
    }
    // In the clear, it tops up below half a magazine when nothing was seen or heard for 2 s;
    // in cover after a retreat, it fills up whatever it heard
    const inCombat = fighting || now - this.lastHurtAt < COMBAT_MEMORY;
    const inCover = now < this.coverUntil;
    const quiet = !inCombat && (inCover || !this.freshContact(game, now, 2));
    const mag = WEAPONS[this.primary].magSize;
    this.manageWeapons(now, inCombat, quiet, inCover ? mag : Math.ceil(mag / 2));
  }

  /** Remembers where an enemy is, and estimates how it is moving from the previous sighting. */
  private note(id: string, pos: Vec3, time: number) {
    const prev = this.contacts.get(id);
    let vel: Vec3 = [0, 0, 0];
    if (prev) {
      const dt = time - prev.time;
      if (dt > 0.05 && dt < 1) {
        const vx = (pos[0] - prev.pos[0]) / dt, vz = (pos[2] - prev.pos[2]) / dt;
        const speed = Math.hypot(vx, vz);
        const k = speed > 9 ? 9 / speed : 1; // ignore teleports (respawns)
        vel = [prev.vel[0] * 0.5 + vx * k * 0.5, 0, prev.vel[2] * 0.5 + vz * k * 0.5];
      } else if (dt <= 0.05) vel = prev.vel;
    }
    this.contacts.set(id, { pos: [...pos] as Vec3, vel, time });
  }

  private think(me: Player, game: Game, eye: Vec3, now: number) {
    // Hear gunfire
    this.recentShooters.clear();
    for (const n of game.noises) {
      if (n.id === me.id) continue;
      if (now - n.time < 1.5) this.recentShooters.add(n.id);
      // By number, not time: shots fired between two ticks share the same game time
      if (n.seq <= this.heardUpTo) continue;
      if (Math.hypot(n.pos[0] - me.pos[0], n.pos[2] - me.pos[2]) < HEAR_RANGE * this.tactics) this.note(n.id, n.pos, n.time);
    }
    if (game.noises.length) this.heardUpTo = game.noises[game.noises.length - 1].seq;
    for (const id of this.contacts.keys()) if (!game.players.has(id)) this.contacts.delete(id);

    // Look around and pick the most pressing target
    let best: Player | null = null;
    let bestScore = Infinity;
    this.threatEyes = [];
    for (const o of game.players.values()) {
      if (o === me || !o.alive) continue;
      const chest = this.chestOf(o);
      const d = dist3(eye, chest);
      if (d > this.s.view) continue;
      const yawTo = yawTowards(chest[0] - eye[0], chest[2] - eye[2]);
      const alerted = this.lastAttacker === o.id && now - this.lastHurtAt < 2.5;
      if (Math.abs(angleDiff(me.yaw, yawTo)) >= HALF_FOV && !alerted && d > 5) continue;
      if (!this.sightOf(eye, o, chest)) continue;
      this.note(o.id, o.pos, now);
      this.threatEyes.push(this.eyeOf(o));
      // Busy: firing at someone else, looking away from us
      const busy = this.recentShooters.has(o.id) && Math.abs(angleDiff(o.yaw, yawTowards(me.pos[0] - o.pos[0], me.pos[2] - o.pos[2]))) > 0.6;
      const score =
        d -
        (o.id === this.targetId ? 8 : 0) -
        (alerted ? 14 * this.tactics : 0) -
        (o.hp <= 50 ? 6 * this.tactics : 0) -
        (o.hp <= 25 ? 5 * this.tactics : 0) -
        (busy ? 6 * this.tactics : 0) -
        (this.grudge?.id === o.id ? 5 * this.tactics : 0);
      if (score < bestScore) {
        bestScore = score;
        best = o;
      }
    }
    if (!best) {
      this.targetId = null;
      // Searching a spot: stop once it is in view and hold the angle on it
      const g = this.watchGoal;
      if (g && this.mode === 'move') {
        const d = Math.hypot(g[0] - me.pos[0], g[2] - me.pos[2]);
        if (d < OVERLOOK && d > 4 && lineOfSight(eye, [g[0], 1.2, g[2]], MAP_BOXES)) {
          this.watchGoal = this.flankGoal = this.vantageLook = null;
          this.path = [];
          this.holdFacing(me, g, now, 1.5 + this.style.holdTime);
        }
      }
      return;
    }
    if (best.id !== this.targetId) {
      // Already looking that way (holding the angle): a faster, steadier first shot
      const yawTo = yawTowards(best.pos[0] - me.pos[0], best.pos[2] - me.pos[2]);
      const preaimed = Math.abs(angleDiff(me.yaw, yawTo)) < 0.3;
      this.newTarget(now, preaimed ? 1 - 0.6 * this.tactics : 1, preaimed ? 0.4 : 1);
      if (this.mode === 'hold') this.mode = 'move';
      this.flankGoal = this.watchGoal = this.vantageLook = null;
      // A retreat keeps heading for its cover (an empty path would count as having arrived)
      if (this.mode !== 'retreat') this.path = [];
    }
    this.targetId = best.id;
  }

  // ---- Fighting ---------------------------------------------------------------------
  private engage(me: Player, target: Player, game: Game, eye: Vec3, dt: number, now: number) {
    this.chooseLean(me, target);
    eye = this.eyeOf(me);
    this.choosePistolForFinish(me, target, now);
    const v = this.contacts.get(target.id)?.vel ?? [0, 0, 0];
    // The style's aim height, out to the side with a lean; the head if only that shows past cover
    let at = bodyPoint(target.pos, this.aimY(target), target.crouching, target.yaw, target.lean);
    const seen = this.sightOf(eye, target);
    if (seen && !lineOfSight(eye, at, MAP_BOXES)) at = seen;
    const aim: Vec3 = [at[0] + v[0] * LEAD, at[1], at[2] + v[2] * LEAD];

    // Losing? Break line of sight, then wait for the chaser around the corner
    if (this.mode !== 'retreat' && now >= this.nextCoverCheck && now >= this.noRetreatUntil && this.shouldRetreat(me, target)) {
      this.nextCoverCheck = now + 1 / this.tactics;
      const cover = this.retreatCover(me);
      if (cover) {
        this.mode = 'retreat';
        this.retreatFrom = [...target.pos] as Vec3;
        this.setPath(me, cover, now);
      }
    }

    // Retreating and can't shoot (reloading, raising the pistol, or empty): turn and sprint for cover
    if (this.mode === 'retreat' && !this.canFire(now)) {
      if (!this.followPath(me, dt, now, null, this.s.sprint)) this.arriveInCover(me, now);
      return;
    }

    // The sniper rifle is no gun for close quarters: the pistol for an enemy who gets close, and back
    // to the rifle once they are far enough again
    const range = Math.hypot(target.pos[0] - me.pos[0], target.pos[2] - me.pos[2]);
    if (this.primary === 'sniper' && now >= this.switchUntil) {
      if (this.weapon === 'sniper' && range < PISTOL_WITHIN && this.mags.pistol > 0) this.switchTo('pistol', now);
      else if (this.weapon === 'pistol' && range > PISTOL_UNTIL && this.mags.sniper > 0) this.switchTo('sniper', now);
    }

    // Stand still to shoot (moving widens the spread); strafe while reacting and between bursts
    const onTarget = Math.abs(angleDiff(me.yaw, yawTowards(aim[0] - eye[0], aim[2] - eye[2]))) < 0.12;
    const firing =
      this.mode !== 'retreat' &&
      onTarget &&
      now >= this.reactAt - 0.1 &&
      this.nextShot - now <= this.shotGap() + 0.01 && // the next shot is part of this burst, not a pause
      this.canFire(now);
    if (firing) me.body.vel[0] = me.body.vel[2] = 0;

    this.aimAndShoot(me, game, eye, aim, dt, now);
    if (this.mode === 'retreat') {
      if (!this.followPath(me, dt, now, false)) this.arriveInCover(me, now);
      return;
    }
    if (this.seekReloadCover(me, this.threatEyes, dt, now)) return;
    // Crouched behind low cover: reload before the primary runs dry, while only the head shows
    if (this.inCover && this.weapon === this.primary && !this.reloading && this.mags[this.primary] < EARLY_RELOAD[this.primary] && !firing) {
      this.startReload(now);
    }
    if (firing) return;
    // Crouched in cover or kneeling: hold the spot instead of strafing
    if (me.crouching) {
      me.body.vel[0] = me.body.vel[2] = 0;
      return;
    }
    // A player who keeps beating Hard bots is fought from further away
    const styled = this.style.engageRange + (!target.bot && this.brain.respect(target.name) > 0.6 ? 6 : 0);
    const want = this.primary === 'mp5' ? Math.min(styled, SMG_RANGE) : this.primary === 'shotgun' ? Math.min(styled, SHOTGUN_RANGE) : styled;
    this.fightMove(me, target.pos, now, Math.max(4, want - 7), want + 7);
  }

  /**
   * How high above the feet to aim: the style's aim height (chest to head on a standing
   * target), moved down onto a crouched target's chest and head.
   */
  private aimY(target: Player): number {
    const h = this.style.aimHeight;
    if (!target.crouching) return h;
    const t = (h - chestHeight(false)) / (HEAD_CENTER_Y - chestHeight(false)); // 0 = chest, 1 = head
    return chestHeight(true) + t * (CROUCH_HEAD_CENTER_Y - chestHeight(true));
  }

  private shouldRetreat(me: Player, target: Player): boolean {
    if (me.hp < this.style.retreatHp) return true;
    // Outnumbered, and this style doesn't like that
    if (this.threatEyes.length >= 2 && this.style.aggression < 0.5 && me.hp < 80) return true;
    // Rifle nearly empty (or empty, pistol in hand) and the enemy isn't close: reload behind cover
    const far = Math.hypot(target.pos[0] - me.pos[0], target.pos[2] - me.pos[2]) > 12;
    // (Already crouched behind low cover: it reloads right here instead)
    return this.mags[this.primary] <= LOW_AMMO[this.primary] && !this.reloading && far && !this.inCover;
  }

  /**
   * Where to back off to: the nearest spot that breaks line of sight, or the nearest spot behind
   * low cover (it crouches there) when that is less than half as far.
   */
  private retreatCover(me: Player): Vec3 | null {
    const full = coverNear(me.pos, this.threatEyes, 12);
    const low = coverNear(me.pos, this.threatEyes, 12, COVER_Y_CROUCHED);
    if (!low || !full) return low ?? full;
    const away = (p: Vec3) => Math.hypot(p[0] - me.pos[0], p[2] - me.pos[2]);
    return away(low) < away(full) * 0.5 ? low : full;
  }

  /**
   * Crouch or stand (the rules in Bot.postureFor), against the enemies it can see, whoever shot it
   * lately, or else the freshest enemy it saw or heard. Holding a spot (an ambush after a
   * retreat, or watching an angle) it crouches if low cover hides it from where the enemy would
   * come: the enemy it retreated from, or a point along the angle it watches. On the move, it stands.
   */
  private choosePostureHard(me: Player, game: Game, target: Player | null, now: number) {
    if (this.mode === 'retreat') {
      this.inCover = false;
      return; // running for cover: followPath stands it up
    }
    const eyes = [...this.threatEyes];
    const attacker = this.lastAttacker ? game.players.get(this.lastAttacker) : undefined;
    if (attacker?.alive && now - this.lastHurtAt < COMBAT_MEMORY && attacker !== target) eyes.push(this.eyeOf(attacker));
    if (eyes.length === 0) {
      const c = this.freshContact(game, now, 3);
      if (c) eyes.push([c[1].pos[0], c[1].pos[1] + EYE_HEIGHT, c[1].pos[2]]);
    }
    if (this.mode === 'hold' && !target) {
      if (eyes.length === 0) {
        const r = now < this.coverUntil ? this.retreatFrom : null;
        eyes.push(
          r
            ? [r[0], EYE_HEIGHT, r[2]]
            : [me.pos[0] - Math.sin(this.holdYaw) * WATCH_DISTANCE, EYE_HEIGHT, me.pos[2] - Math.cos(this.holdYaw) * WATCH_DISTANCE],
        );
      }
      this.inCover = this.lowCover(me, eyes);
      this.setCrouch(me, this.inCover, now);
      return;
    }
    this.postureFor(me, eyes, target, now);
  }

  private arriveInCover(me: Player, now: number) {
    this.mode = 'hold';
    this.holdUntil = now + Math.max(1.5, this.style.holdTime);
    this.holdYaw = yawTowards(this.retreatFrom[0] - me.pos[0], this.retreatFrom[2] - me.pos[2]);
    this.noRetreatUntil = this.holdUntil + 6; // after the ambush, commit to the fight
    // Top up while it holds here, once no enemy is in sight (manageWeapons)
    this.coverUntil = this.holdUntil;
  }

  // ---- No enemy in sight ------------------------------------------------------------
  private explore(me: Player, game: Game, dt: number, now: number) {
    if (this.mode === 'retreat') {
      // Nobody in sight: sprint the rest of the way
      if (!this.followPath(me, dt, now, null, this.s.sprint)) this.arriveInCover(me, now);
      return;
    }
    if (this.mode === 'move' && this.inCover) {
      // Ducked behind low cover to reload, with the enemy out of sight: stay down until done
      this.holdCover(me, game, dt);
      return;
    }
    if (this.mode === 'hold') {
      if (now < this.holdUntil) {
        me.body.vel[0] = me.body.vel[2] = 0;
        this.turnTowards(me, this.holdYaw, 0, dt);
        return;
      }
      this.mode = 'move';
    }
    if (this.path.length === 0) this.plan(me, game, now);
    // Far to go and nothing seen or heard lately: sprint. Otherwise walk, watching likely spots.
    const sprint = this.s.sprint && !this.freshContact(game, now, 3) && this.pathLeft(me) > SPRINT_MIN;
    if (!this.followPath(me, dt, now, sprint ? null : this.lookAt(me, game, now), sprint)) {
      if (this.flankGoal) {
        // Reached the side point of a flank: now go in
        this.setPath(me, this.flankGoal, now, this.dangerCost);
        this.flankGoal = null;
      } else this.startHold(me, game, now);
    }
  }

  /** Who to hunt: whoever killed this bot, otherwise the leader. */
  private huntTarget(me: Player, game: Game, now: number): Player | null {
    if (this.grudge && now < this.grudge.until) {
      const g = game.players.get(this.grudge.id);
      if (g) return g;
    }
    let leader: Player | null = null;
    for (const o of game.players.values()) {
      if (o !== me && o.kills >= 2 && (!leader || o.kills > leader.kills)) leader = o;
    }
    return leader;
  }

  /** The newest sighting or heard shot of a living enemy, if it is fresher than `maxAge` s. */
  private freshContact(game: Game, now: number, maxAge: number, preferId?: string): [string, Contact] | null {
    if (preferId) {
      const c = this.contacts.get(preferId);
      if (c && now - c.time <= maxAge * this.tactics && game.players.get(preferId)?.alive) return [preferId, c];
    }
    let best: [string, Contact] | null = null;
    for (const [id, c] of this.contacts) {
      if (now - c.time > maxAge * this.tactics || !game.players.get(id)?.alive) continue;
      if (!best || c.time > best[1].time) best = [id, c];
    }
    return best;
  }

  private plan(me: Player, game: Game, now: number) {
    const hunt = this.huntTarget(me, game, now);
    let goal: Vec3 | null = null;
    // 1. A fresh lead: the hunted player first, then anyone recently seen or heard.
    //    Go where they should be by now, not where they were.
    this.watchGoal = this.vantageLook = null;
    const lead = this.freshContact(game, now, CONTACT_MEMORY, hunt?.id);
    if (lead) {
      const [id, c] = lead;
      const age = Math.min(2, now - c.time) * this.tactics;
      goal = freePointNear(c.pos[0] + c.vel[0] * age, c.pos[2] + c.vel[2] * age, 3);
      this.contacts.delete(id); // followed; a new sighting or shot will bring it back
      this.watchGoal = goal;
    } else {
      // 2. Where the hunted player usually is (learned), or where players usually are:
      //    watch those places from a spot that overlooks them, instead of walking into them
      for (const [c, t] of this.searched) if (now - t > SEARCH_MEMORY) this.searched.delete(c);
      const cells = this.brain.hotCells(hunt && !hunt.bot ? hunt.name : null, new Set(this.searched.keys()), Math.round(6 * this.tactics));
      const v = cells.length ? this.vantage(me, cells) : null;
      if (v) {
        for (const c of v.covers) this.searched.set(c, now);
        goal = v.at;
        this.watchGoal = this.vantageLook = v.look;
      }
    }
    goal ??= randomFreePoint();

    // Flank: come in from the side instead of straight down the line
    this.flankGoal = null;
    const dx = goal[0] - me.pos[0], dz = goal[2] - me.pos[2];
    const d = Math.hypot(dx, dz);
    if (d > 14 && Math.random() < this.style.flankChance * this.tactics) {
      const side = Math.random() < 0.5 ? 1 : -1;
      const fx = goal[0] - (dx / d) * 6 - (dz / d) * side * 10;
      const fz = goal[2] - (dz / d) * 6 + (dx / d) * side * 10;
      this.flankGoal = goal;
      goal = freePointNear(fx, fz, 3);
    }
    this.setPath(me, goal, now, this.dangerCost);
  }

  /**
   * A free spot 10–28 m from the given cells that sees as many of them (by weight) as possible,
   * preferring spots nearer to the bot. `look`: the most likely cell it sees; `covers`: every
   * cell it sees (searched from there). Null if no tried spot sees any of them.
   */
  private vantage(me: Player, cells: { cell: number; at: Vec3; w: number }[]) {
    let best: { at: Vec3; look: Vec3; covers: number[] } | null = null;
    let bestScore = 0;
    for (let i = 0; i < Math.round(VANTAGE_TRIES * this.tactics); i++) {
      const hub = cells[i % cells.length].at;
      const a = rand(0, Math.PI * 2), r = rand(10, 28);
      const at = freePointNear(hub[0] + Math.cos(a) * r, hub[2] + Math.sin(a) * r, 3);
      const eye: Vec3 = [at[0], EYE_HEIGHT, at[2]];
      let score = 0, lookW = 0, look: Vec3 | null = null;
      const covers: number[] = [];
      for (const c of cells) {
        const d = Math.hypot(c.at[0] - at[0], c.at[2] - at[2]);
        if (d < 6 || d > 40 || !lineOfSight(eye, [c.at[0], 1.2, c.at[2]], MAP_BOXES)) continue;
        score += c.w;
        covers.push(c.cell);
        if (c.w > lookW) {
          lookW = c.w;
          look = c.at;
        }
      }
      score /= 1 + Math.hypot(at[0] - me.pos[0], at[2] - me.pos[2]) / 60;
      if (look && score > bestScore) {
        bestScore = score;
        best = { at, look, covers };
      }
    }
    return best;
  }

  private holdFacing(me: Player, spot: Vec3, now: number, seconds: number) {
    this.mode = 'hold';
    this.holdUntil = now + seconds;
    this.holdYaw = yawTowards(spot[0] - me.pos[0], spot[2] - me.pos[2]);
  }

  /** Arrived somewhere with nobody around: hold the angle for a moment, watching a likely spot. */
  private startHold(me: Player, game: Game, now: number) {
    if (this.vantageLook) {
      // At a vantage point: watch the place it overlooks
      this.holdFacing(me, this.vantageLook, now, 2 + this.style.holdTime);
      this.vantageLook = null;
      return;
    }
    const hunt = this.huntTarget(me, game, now);
    const name = hunt && !hunt.bot ? hunt.name : null;
    const spot = (name && this.brain.likelySpot(name, me.pos, 35)) || this.brain.watchSpot(me.pos, name);
    this.mode = 'hold';
    this.holdUntil = now + this.style.holdTime * rand(0.5, 1);
    this.holdYaw = spot ? yawTowards(spot[0] - me.pos[0], spot[2] - me.pos[2]) : me.yaw + rand(-1.5, 1.5);
  }

  /**
   * Where to look while walking: towards recent noise; otherwise, now and then, where the hunted
   * player usually is or another spot worth watching, but only within 0.9 rad of the way it is
   * walking, so it still sees what is ahead.
   */
  private lookAt(me: Player, game: Game, now: number): number | null {
    const c = this.freshContact(game, now, 3);
    if (c) return yawTowards(c[1].pos[0] - me.pos[0], c[1].pos[2] - me.pos[2]);
    const v = me.body.vel;
    if (Math.hypot(v[0], v[2]) < 0.5) return null;
    const travel = yawTowards(v[0], v[2]);
    if (now >= this.lookUntil) {
      this.lookUntil = now + rand(1, 2.5) / this.tactics;
      const hunt = this.huntTarget(me, game, now);
      const spot =
        (hunt && !hunt.bot ? this.brain.likelySpot(hunt.name, me.pos, 35) : null) ??
        (Math.random() < 0.5 ? this.brain.watchSpot(me.pos, null) : null);
      this.lookYaw = spot ? yawTowards(spot[0] - me.pos[0], spot[2] - me.pos[2]) : null;
    }
    // The path turns: drop a look direction that has drifted too far from the way ahead
    if (this.lookYaw !== null && Math.abs(angleDiff(travel, this.lookYaw)) > 0.9) return null;
    return this.lookYaw;
  }
}
