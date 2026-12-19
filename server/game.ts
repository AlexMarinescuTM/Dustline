// Free-for-all match logic. The server owns health, kills, spawns and hit detection;
// clients own their own movement (simple and responsive for a small game).
import type { WebSocket } from 'ws';
import {
  BOT_NAMES,
  DEFAULT_PRIMARY,
  DEFAULT_RULES,
  GRENADE,
  INTERMISSION,
  HEALTH_REGEN,
  MAX_HP,
  NO_BOTS_LOBBY,
  PLAYER_COLORS,
  RESPAWN_TIME,
  RIFLE,
  SPAWN_PROTECTION,
  WEAPONS,
  blastDamage,
  damageAt,
  pelletDirs,
  carried,
  chestHeight,
  eyeHeight,
  isPrimaryId,
  isThrowStyle,
  isWeaponId,
  type BotSkill,
  type HitCause,
  type MatchRules,
  type PrimaryId,
  type WeaponId,
} from '../shared/constants';
import { GRENADE_STEP, blastReach, keepCarry, stepGrenade, throwOrigin, throwVelocity, type GrenadeState } from '../shared/grenade';
import { ARENA, MAP_BOXES, SPAWN_POINTS } from '../shared/map';
import { clamp, dist2D, dist3, isVec3, normalize, type Vec3 } from '../shared/math';
import { bodyPoint, leanLimit, raycastWorld, rayPlayer, stepBody, type Body } from '../shared/physics';
import type { ClientMsg, PelletEnd, Phase, PlayerSnapshot, ServerMsg, Standing, XpReason } from '../shared/protocol';
import { assistXp, headshotXp, killXp } from '../shared/rank';
import { Bot } from './bot';
import { BotBrain } from './brain';
import { TacticalBot } from './tacticalBot';
import { MAX_UNLAG, PoseHistory } from './history';

let nextId = 1;

// Fire-rate limit: a budget of seconds that refills on the wall clock as each message arrives.
// Every shot costs its weapon's fireInterval, so the average rate can't beat the weapon's real
// rate. The budget holds up to SHOT_BURST shots of the weapon being fired: the spare shots
// absorb network jitter and the client's frame-timing catch-up, so legitimate full-auto is
// never dropped.
const SHOT_BURST = 3;
const wallClock = () => performance.now() / 1000;
/** The quickest a player can throw grenade after grenade: pulling a pin and throwing takes this long (s). */
const THROW_INTERVAL = 0.8;

/** A live grenade: who threw it, its flight (shared/grenade.ts), when it was thrown and when it goes off. */
interface LiveGrenade {
  id: number;
  owner: Player;
  state: GrenadeState;
  born: number;
  steps: number; // flight steps taken so far
  explodeAt: number;
}

export class Player {
  readonly id = String(nextId++);
  body: Body = { pos: [0, 0, 0], vel: [0, 0, 0], onGround: true };
  yaw = 0;
  pitch = 0;
  hp = MAX_HP;
  /** Health is coming back (HEALTH_REGEN): it fell to `below` or under and hasn't reached `upTo` yet. */
  regenerating = false;
  regenCarry = 0; // part of a health point gained, not yet added
  alive = false;
  kills = 0;
  deaths = 0;
  respawnAt = 0;
  /** Who has hurt this player this life, and by how much: each of them but the killer gets an assist. */
  damagedBy = new Map<Player, number>();
  /**
   * In the match: a human who joins waits outside it until they ask to join (`deploy`), so nobody
   * is shot while still on the join screen. Bots are always in.
   */
  deployed = false;
  shieldUntil = 0;
  crouching = false;
  /** -1 .. 1: leaning left .. right (players only; bots stand straight) */
  lean = 0;
  /** The primary weapon carried this life (with the pistol), and the one the next spawn brings (the loadout) */
  primary: PrimaryId = DEFAULT_PRIMARY;
  nextPrimary: PrimaryId = DEFAULT_PRIMARY;
  /** Looking through a sniper scope (players say so in their input; bots set it themselves) */
  scoped = false;
  shotBudget = SHOT_BURST * RIFLE.fireInterval; // seconds
  shotBudgetAt = 0;
  spawnSeq = 0;
  grenades: number = GRENADE.count;
  lastThrowAt = -99;
  /** Where the player was over the last second, to check shots against what the shooter saw */
  readonly history = new PoseHistory();

  constructor(
    public name: string,
    public color: number,
    public ws: WebSocket | null,
    public bot: Bot | null,
  ) {}

  get pos(): Vec3 {
    return this.body.pos;
  }
}

export class Game {
  players = new Map<string, Player>();
  phase: Phase = 'playing';
  time = 0;
  /** Match length and kill limit for the current lobby, set by its first human. */
  private rules: MatchRules = { ...DEFAULT_RULES };
  private matchEndsAt = DEFAULT_RULES.minutes * 60;
  private restartAt = 0;
  /** Difficulty per bot slot for the current lobby. Empty means no bots. */
  private botSkills: BotSkill[] = [];
  /** Recent gunshots (who fired, from where, when), oldest first: bots can "hear" them. `seq` numbers them. */
  readonly noises: { id: string; pos: Vec3; time: number; seq: number }[] = [];
  private noiseSeq = 0;
  private nextObserve = 0;
  private liveGrenades: LiveGrenade[] = [];
  private nextGrenadeId = 1;

  /**
   * `defaultBots`: the bot list used when the first human doesn't send one (from BOTS / BOT_SKILL).
   * `brain`: what Hard bots have learned (server/brain.ts); it also watches every match to learn more.
   */
  constructor(
    private defaultBots: BotSkill[],
    readonly brain: BotBrain = new BotBrain(),
  ) {}

  /**
   * Lobby size: the bot count + 1, so each human who joins takes a bot's place.
   * Without bots it is NO_BOTS_LOBBY humans.
   */
  get capacity() {
    return this.botSkills.length > 0 ? this.botSkills.length + 1 : NO_BOTS_LOBBY;
  }

  /** Kills that win the current lobby's matches. */
  get killLimit() {
    return this.rules.killLimit;
  }

  private humans() {
    return [...this.players.values()].filter((p) => !p.bot);
  }
  private bots() {
    return [...this.players.values()].filter((p) => p.bot);
  }

  // ---- Joining / leaving --------------------------------------------------
  /**
   * `bots` and `rules` are the joining player's bot list and match rules (length, kill limit). They
   * only apply when they are the first human (the host); otherwise the lobby keeps its own.
   */
  addHuman(ws: WebSocket, rawName: string, bots: BotSkill[] | null = null, rules: MatchRules | null = null, primary: PrimaryId | null = null): Player | null {
    const humans = this.humans();
    if (humans.length === 0) {
      // Empty server: this player sets up the lobby. (The last human leaving removed every bot.)
      this.botSkills = bots ?? [...this.defaultBots];
      this.rules = { ...(rules ?? DEFAULT_RULES) };
      const botText = this.botSkills.length ? `${this.botSkills.length} bots (${this.botSkills.join(', ')})` : 'no bots';
      console.log(`[game] new lobby: ${botText}; first to ${this.rules.killLimit} kills or ${this.rules.minutes} min`);
    }
    if (humans.length >= this.capacity) return null;
    if (humans.length === 0) this.resetMatch(false);
    const name = (rawName || 'Soldier').replace(/[^\w .\-']/g, '').trim().slice(0, 16) || 'Soldier';
    // Make room first: the human takes the last bot's place (and could otherwise get no free color)
    const p = new Player(name, 0, ws, null);
    p.primary = p.nextPrimary = primary ?? DEFAULT_PRIMARY;
    p.respawnAt = Infinity; // waits outside the match until it asks to join (handleDeploy)
    this.players.set(p.id, p);
    this.syncBots();
    p.color = this.freeColor(p);
    console.log(`[game] ${name} joined (${this.humans().length} human, ${this.bots().length} bots)`);
    return p;
  }

  removePlayer(p: Player) {
    this.players.delete(p.id);
    this.syncBots();
    console.log(`[game] ${p.name} left (${this.humans().length} human, ${this.bots().length} bots)`);
  }

  /** Keeps bot slots 0..n-1 filled, where n = capacity - humans. The highest slots leave first. */
  private syncBots() {
    const humans = this.humans().length;
    const want = humans > 0 ? Math.max(0, Math.min(this.botSkills.length, this.capacity - humans)) : 0;
    for (const b of this.bots()) {
      if (b.bot!.slot < want) continue;
      b.bot!.onRemove();
      this.players.delete(b.id);
    }
    const have = new Set(this.bots().map((b) => b.bot!.slot));
    for (let slot = 0; slot < want; slot++) {
      if (have.has(slot)) continue;
      const skill = this.botSkills[slot];
      const controller = skill === 'easy' ? new Bot(skill, slot) : new TacticalBot(skill, slot, this.brain);
      const b = new Player(BOT_NAMES[slot] ?? `Bot ${slot + 1}`, 0, null, controller);
      b.color = this.freeColor(b);
      b.primary = b.nextPrimary = controller.primary;
      b.deployed = true;
      b.respawnAt = this.time + 0.5;
      this.players.set(b.id, b);
    }
  }

  private freeColor(self?: Player): number {
    const used = new Set([...this.players.values()].filter((p) => p !== self).map((p) => p.color));
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0];
  }

  // ---- Client messages ------------------------------------------------------
  handleMessage(p: Player, msg: ClientMsg) {
    if (msg.t === 'input') this.handleInput(p, msg);
    else if (msg.t === 'shoot') this.handleShoot(p, msg);
    else if (msg.t === 'throw') this.handleThrow(p, msg);
    else if (msg.t === 'deploy') this.handleDeploy(p);
    else if (msg.t === 'loadout') this.handleLoadout(p, msg);
  }

  /** A new loadout: its primary weapon comes with the player's next spawn (not mid-life). */
  private handleLoadout(p: Player, msg: Extract<ClientMsg, { t: 'loadout' }>) {
    if (isPrimaryId(msg.primary)) p.nextPrimary = msg.primary;
  }

  /** A human waiting outside the match joins it: they spawn on the next tick (or when the next match starts, between matches). */
  private handleDeploy(p: Player) {
    if (p.deployed) return;
    p.deployed = true;
    p.respawnAt = this.time;
    console.log(`[game] ${p.name} joined the match`);
  }

  private handleInput(p: Player, msg: Extract<ClientMsg, { t: 'input' }>) {
    if (this.phase !== 'playing' || !p.alive || msg.seq !== p.spawnSeq) return;
    if (!isVec3(msg.pos) || !Number.isFinite(msg.yaw) || !Number.isFinite(msg.pitch)) return;
    const [x, y, z] = msg.pos;
    p.body.pos[0] = clamp(x, -ARENA, ARENA);
    p.body.pos[1] = clamp(y, 0, 20);
    p.body.pos[2] = clamp(z, -ARENA, ARENA);
    p.yaw = msg.yaw;
    p.pitch = clamp(msg.pitch, -1.5, 1.5);
    p.crouching = msg.crouch === true;
    p.scoped = msg.scoped === true && p.primary === 'sniper';
    // The lean, no further than the walls beside the player allow (see leanLimit)
    const lean = typeof msg.lean === 'number' && Number.isFinite(msg.lean) ? clamp(msg.lean, -1, 1) : 0;
    p.lean = lean === 0 ? 0 : Math.sign(lean) * Math.min(Math.abs(lean), leanLimit(p.pos, p.crouching, p.yaw, lean, MAP_BOXES));
  }

  private handleShoot(p: Player, msg: Extract<ClientMsg, { t: 'shoot' }>) {
    if (this.phase !== 'playing' || !p.alive || msg.seq !== p.spawnSeq) return;
    const o = msg.origin, d = msg.dir;
    if (!isWeaponId(msg.weapon) || !isVec3(o) || !isVec3(d) || Math.hypot(d[0], d[1], d[2]) < 1e-6) return;
    if (!carried(p.primary).includes(msg.weapon)) return; // a gun they don't carry this life
    const interval = WEAPONS[msg.weapon].fireInterval;
    const now = wallClock();
    p.shotBudget = Math.min(SHOT_BURST * interval, p.shotBudget + (now - p.shotBudgetAt));
    p.shotBudgetAt = now;
    if (p.shotBudget < interval - 1e-9) return; // firing faster than the weapon can
    p.shotBudget -= interval;
    const eye = this.eyeOf(p);
    const origin: Vec3 = dist3(o, eye) < 1.5 ? o : eye;
    // The moment the shooter saw (see server/history.ts), no further back than MAX_UNLAG
    const view = typeof msg.view === 'number' && Number.isFinite(msg.view) ? clamp(msg.view, this.time - MAX_UNLAG, this.time) : this.time;
    const seed = typeof msg.seed === 'number' && Number.isInteger(msg.seed) ? msg.seed >>> 0 : undefined;
    this.fire(p, origin, normalize(d), msg.weapon, view, seed);
  }

  private handleThrow(p: Player, msg: Extract<ClientMsg, { t: 'throw' }>) {
    if (this.phase !== 'playing' || !p.alive || msg.seq !== p.spawnSeq) return;
    const { origin: o, dir: d, carry: c } = msg;
    if (!isThrowStyle(msg.style) || !isVec3(o) || !isVec3(d) || !isVec3(c) || Math.hypot(d[0], d[1], d[2]) < 1e-6) return;
    if (p.grenades <= 0 || this.time - p.lastThrowAt < THROW_INTERVAL) return;
    this.throwGrenade(p, msg.style, o, normalize(d), c);
  }

  /**
   * `p` throws a grenade from the hand at `hand` (else from their eyes) along `dir`, carrying `carry`
   * (their own velocity, kept within running and jumping speeds).
   */
  throwGrenade(p: Player, style: 'far' | 'near', hand: Vec3, dir: Vec3, carry: Vec3) {
    p.grenades--;
    p.lastThrowAt = this.time;
    p.shieldUntil = 0; // throwing ends spawn protection, like shooting
    const eye = this.eyeOf(p);
    const start = throwOrigin(eye, dist3(hand, eye) < 1 ? hand : eye, MAP_BOXES);
    // Rounded before it is used here and sent, so every client starts from exactly the same numbers
    const pos = start.map(round) as Vec3;
    const vel = throwVelocity(style, dir, keepCarry(carry)).map(round) as Vec3;
    const g: LiveGrenade = {
      id: this.nextGrenadeId++,
      owner: p,
      state: { pos: [...pos] as Vec3, vel: [...vel] as Vec3, resting: false },
      born: this.time,
      steps: 0,
      explodeAt: this.time + GRENADE.fuse,
    };
    this.liveGrenades.push(g);
    this.broadcast({ t: 'grenade', id: g.id, owner: p.id, pos, vel, fuse: GRENADE.fuse, style });
  }

  /** Flies every live grenade up to now (or to its blast), and sets off those whose fuse has burnt down. */
  private updateGrenades() {
    for (const g of [...this.liveGrenades]) {
      const until = Math.min(this.time, g.explodeAt);
      const due = Math.floor((until - g.born) / GRENADE_STEP + 1e-9);
      while (g.steps < due) {
        stepGrenade(g.state, MAP_BOXES);
        g.steps++;
      }
      if (this.time >= g.explodeAt) {
        this.liveGrenades.splice(this.liveGrenades.indexOf(g), 1);
        this.explode(g);
      }
    }
  }

  /** A grenade goes off: everyone in reach and not behind cover is hurt, more the closer they are. */
  private explode(g: LiveGrenade) {
    const pos = g.state.pos.map(round) as Vec3;
    this.broadcast({ t: 'explode', id: g.id, pos });
    if (this.phase !== 'playing') return;
    for (const v of [...this.players.values()]) {
      if (!v.alive) continue;
      const reach = blastReach(pos, v.pos, v.crouching, MAP_BOXES);
      const amount = blastDamage(reach.distance, reach.exposure);
      if (amount <= 0) continue;
      const chest: Vec3 = [v.pos[0], v.pos[1] + chestHeight(v.crouching), v.pos[2]];
      this.damage(v, g.owner, amount, false, chest, 'frag', pos);
    }
  }

  // ---- Combat ---------------------------------------------------------------
  /** Where a player's eyes are: lower when crouched, out to the side when leaning. */
  private eyeOf(p: Player): Vec3 {
    return bodyPoint(p.pos, eyeHeight(p.crouching), p.crouching, p.yaw, p.lean);
  }

  /**
   * `view`: the time the shooter saw the others at (a human's shot is checked against where they
   * were then; bots see the present). A shotgun's shot is its pellets (pelletDirs, from `seed`: a
   * new one if not given), each traced alike; the pellets that strike one body hurt it as one hit.
   */
  fire(shooter: Player, origin: Vec3, dir: Vec3, weapon: WeaponId = 'rifle', view = this.time, seed?: number) {
    const w = WEAPONS[weapon];
    shooter.shieldUntil = 0; // shooting ends spawn protection
    this.noises.push({ id: shooter.id, pos: [...shooter.pos] as Vec3, time: this.time, seq: ++this.noiseSeq });
    const dirs = w.pellets ? pelletDirs(dir, seed ?? Math.floor(Math.random() * 2 ** 32), w.pellets.count, w.pellets.spread) : [dir];
    const ends: PelletEnd[] = [];
    // each body struck: the damage of every pellet in it, whether one was in the head, and where the first struck
    const struck = new Map<Player, { amount: number; head: boolean; at: Vec3 }>();
    for (const d of dirs) {
      const world = raycastWorld(origin, d, w.range, MAP_BOXES);
      let maxT = world ? world.t : w.range;
      let victim: Player | null = null;
      let head = false;
      let seenAt: Vec3 | null = null; // where the victim was when the shooter saw them
      for (const o of this.players.values()) {
        if (o === shooter || !o.alive) continue;
        const pose = view < this.time - 1e-6 ? o.history.at(view) : o;
        if (!pose) continue; // dead or not yet spawned at that moment
        const hit = rayPlayer(origin, d, pose.pos, maxT, pose.crouching, pose.yaw, pose.lean, pose.pitch);
        if (hit && hit.t < maxT) {
          maxT = hit.t;
          victim = o;
          head = hit.head;
          seenAt = pose.pos;
        }
      }
      const end: Vec3 = [origin[0] + d[0] * maxT, origin[1] + d[1] * maxT, origin[2] + d[2] * maxT];
      // A spawn-protected player still stops the bullet, but takes no damage and shows no blood
      const wounded = victim !== null && this.time >= victim.shieldUntil;
      ends.push({ end, normal: victim ? null : (world?.normal ?? null), hitPlayer: wounded, head: wounded && head });
      if (victim && wounded) {
        // falling off with distance (WeaponStats.falloff), whole points
        const amount = Math.round(damageAt(w, maxT) * (head ? w.headshotMultiplier : 1));
        const s = struck.get(victim);
        if (s) {
          s.amount += amount;
          s.head ||= head;
        } else {
          // The same spot on the body, where the body is now (clients place the hit reaction from it)
          const at: Vec3 = seenAt ? [end[0] + victim.pos[0] - seenAt[0], end[1] + victim.pos[1] - seenAt[1], end[2] + victim.pos[2] - seenAt[2]] : end;
          struck.set(victim, { amount, head, at });
        }
      }
    }
    const [first, ...rest] = ends;
    this.broadcast({ t: 'shot', from: shooter.id, weapon, origin, ...first, ...(rest.length ? { pellets: rest } : {}) });
    for (const [victim, s] of struck) this.damage(victim, shooter, s.amount, s.head, s.at, w.caliber);
  }

  /**
   * `at`: where it struck; `cause`: the round, or 'frag' for a grenade (how hard the hit shoves the
   * body, on clients); `source`: where it came from (default: the attacker's eyes; a grenade: where
   * it went off). A player's own grenade can hurt and kill them, without a kill to their name.
   */
  private damage(victim: Player, attacker: Player, amount: number, head: boolean, at: Vec3, cause: HitCause, source?: Vec3) {
    if (this.time < victim.shieldUntil) return;
    const self = victim === attacker;
    const dealt = Math.min(amount, victim.hp); // the health actually taken: no credit for overkill
    victim.hp -= dealt;
    const from = source ?? this.eyeOf(attacker);
    this.broadcast({ t: 'hit', attacker: attacker.id, victim: victim.id, damage: amount, head, from, at: [round(at[0]), round(at[1]), round(at[2])], cause });
    if (!self) {
      victim.bot?.onHurt(attacker, this.time, dealt);
      attacker.bot?.onDealt(victim, dealt, victim.hp <= 0);
      if (dealt > 0) victim.damagedBy.set(attacker, (victim.damagedBy.get(attacker) ?? 0) + dealt);
    }
    if (victim.hp <= 0) {
      victim.alive = false;
      victim.scoped = false;
      victim.deaths++;
      victim.respawnAt = this.time + RESPAWN_TIME;
      victim.body.vel = [0, 0, 0];
      if (!self) attacker.kills++;
      victim.bot?.onDeath(attacker, this.time);
      this.brain.onKill(attacker, victim);
      this.broadcast({ t: 'kill', killer: attacker.id, victim: victim.id, head, ...(cause === 'frag' ? { grenade: true } : {}) });
      if (!self) this.awardXp(attacker, victim, head);
      victim.damagedBy.clear();
      if (!self && attacker.kills >= this.rules.killLimit) this.endMatch();
    }
  }

  /**
   * XP for a kill (shared/rank.ts: by the victim's difficulty) to the killer, with the headshot
   * bonus if `head`, and for an assist to everyone else who hurt the victim this life. Only humans
   * are told: bots have no rank.
   */
  private awardXp(killer: Player, victim: Player, head: boolean) {
    const who = { bot: !!victim.bot, skill: victim.bot?.skill };
    const give = (p: Player, amount: number, reason: XpReason) => {
      if (amount > 0 && !p.bot) this.send(p, { t: 'xp', amount, reason, victim: victim.id });
    };
    give(killer, killXp(who), 'kill');
    if (head) give(killer, headshotXp(who), 'headshot');
    for (const p of victim.damagedBy.keys()) if (p !== killer && p !== victim) give(p, assistXp(who), 'assist');
  }

  private respawn(p: Player) {
    // Pick a spawn far away from living enemies (random among the best 3)
    const others = [...this.players.values()].filter((o) => o !== p && o.alive);
    const scored = SPAWN_POINTS.map((s) => ({
      s,
      score: others.length ? Math.min(...others.map((o) => dist2D(o.pos, s.pos))) : Math.random() * 100,
    })).sort((a, b) => b.score - a.score);
    const pick = scored[Math.floor(Math.random() * Math.min(3, scored.length))].s;

    p.body = { pos: [...pick.pos] as Vec3, vel: [0, 0, 0], onGround: true };
    p.yaw = pick.yaw;
    p.pitch = 0;
    p.hp = MAX_HP;
    p.alive = true;
    p.crouching = false;
    p.lean = 0;
    p.scoped = false;
    p.primary = p.nextPrimary; // a loadout changed since the last spawn takes effect now
    p.shieldUntil = this.time + SPAWN_PROTECTION;
    p.grenades = GRENADE.count;
    p.lastThrowAt = -99;
    p.spawnSeq++;
    p.history.clear(); // no sliding from where they died
    p.damagedBy.clear();
    this.record(p);
    if (p.bot) p.bot.onSpawn();
    else this.send(p, { t: 'spawn', pos: pick.pos, yaw: pick.yaw, seq: p.spawnSeq, primary: p.primary });
  }

  // ---- Match flow -----------------------------------------------------------
  private standings(): Standing[] {
    return [...this.players.values()]
      .map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        kills: p.kills,
        deaths: p.deaths,
        bot: !!p.bot,
        skill: p.bot?.skill,
      }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  }

  private endMatch() {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.restartAt = this.time + INTERMISSION;
    const standings = this.standings();
    const [first, second] = standings;
    // Same kills and deaths as the runner-up (the scoreboard's own tiebreak) is a draw
    const tied = !!second && second.kills === first.kills && second.deaths === first.deaths;
    const winner = first && first.kills > 0 && !tied ? first : null;
    this.broadcast({ t: 'matchEnd', winner: winner?.id ?? null, standings, restartIn: INTERMISSION });
    console.log(`[game] match over – ${winner ? `winner: ${winner.name}` : 'draw'}`);
    this.brain.endMatch(); // fades old observations and saves what was learned
  }

  private resetMatch(announce = true) {
    this.phase = 'playing';
    this.matchEndsAt = this.time + this.rules.minutes * 60;
    this.liveGrenades = []; // a new match starts clean (clients drop theirs on matchStart)
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
    }
    if (announce) this.broadcast({ t: 'matchStart' });
    // Move everyone to a fresh spawn right away. (Marking them dead instead made every
    // client play a death that never happened.) One at a time, so each spawn pick already
    // sees where the players before it landed.
    for (const p of this.players.values()) if (p.deployed) this.respawn(p);
  }

  // ---- Simulation -------------------------------------------------------------
  tick(dt: number) {
    if (this.players.size === 0) return;
    this.time += dt;
    while (this.noises.length && this.time - this.noises[0].time > 3) this.noises.shift();
    this.updateGrenades();
    if (this.phase === 'playing') {
      if (this.time >= this.nextObserve) {
        this.nextObserve = this.time + 0.5;
        this.brain.observe(this.players.values());
      }
      for (const p of this.players.values()) {
        if (!p.alive && this.time >= p.respawnAt) this.respawn(p);
        this.regenerate(p, dt);
      }
      for (const p of this.players.values()) {
        if (!p.bot) continue;
        p.bot.step(p, this, dt); // decides, then moves as a person would (gradually)
        if (p.alive) stepBody(p.body, dt, MAP_BOXES);
      }
      if (this.time >= this.matchEndsAt) this.endMatch();
    } else if (this.time >= this.restartAt) {
      this.resetMatch();
    }
    for (const p of this.players.values()) this.record(p);

    const players: PlayerSnapshot[] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      pos: [round(p.pos[0]), round(p.pos[1]), round(p.pos[2])],
      yaw: round(p.yaw),
      pitch: round(p.pitch),
      hp: p.hp,
      alive: p.alive,
      kills: p.kills,
      deaths: p.deaths,
      bot: !!p.bot,
      skill: p.bot?.skill,
      shielded: this.time < p.shieldUntil,
      crouching: p.alive && p.crouching,
      lean: p.alive ? round(p.lean) : 0,
      ...(p.deployed ? {} : { waiting: true }),
      ...(p.primary === DEFAULT_PRIMARY ? {} : { primary: p.primary }),
      ...(p.alive && p.scoped ? { scoped: true } : {}),
    }));
    const timeLeft = this.phase === 'playing' ? this.matchEndsAt - this.time : this.restartAt - this.time;
    this.broadcast({ t: 'state', time: round(this.time), players, timeLeft: Math.max(0, timeLeft), phase: this.phase });
  }

  /** Brings back health once it is low (HEALTH_REGEN), a whole point at a time, so it stays a whole number. */
  private regenerate(p: Player, dt: number) {
    if (!p.alive) {
      p.regenerating = false;
      p.regenCarry = 0;
      return;
    }
    if (p.hp <= HEALTH_REGEN.below) p.regenerating = true;
    if (!p.regenerating) return;
    p.regenCarry += HEALTH_REGEN.rate * dt;
    const gained = Math.floor(p.regenCarry + 1e-9); // (6 × 5/30 adds up to a hair under 1)
    p.regenCarry -= gained;
    p.hp = Math.min(HEALTH_REGEN.upTo, p.hp + gained);
    if (p.hp >= HEALTH_REGEN.upTo) {
      p.regenerating = false;
      p.regenCarry = 0;
    }
  }

  private record(p: Player) {
    p.history.record({ t: this.time, pos: p.pos, yaw: p.yaw, lean: p.lean, pitch: p.pitch, crouching: p.crouching, alive: p.alive });
  }

  // ---- Networking helpers -----------------------------------------------------
  send(p: Player, msg: ServerMsg) {
    if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg));
  }

  broadcast(msg: ServerMsg) {
    const data = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.ws && p.ws.readyState === 1) p.ws.send(data);
    }
  }
}

const round = (v: number) => Math.round(v * 1000) / 1000;
