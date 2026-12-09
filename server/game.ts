// Free-for-all match logic. The server owns health, kills, spawns and hit detection;
// clients own their own movement (simple and responsive for a small game).
import type { WebSocket } from 'ws';
import {
  BOT_NAMES,
  DEFAULT_RULES,
  INTERMISSION,
  MAX_HP,
  NO_BOTS_LOBBY,
  PLAYER_COLORS,
  RESPAWN_TIME,
  RIFLE,
  SPAWN_PROTECTION,
  WEAPONS,
  eyeHeight,
  isWeaponId,
  type BotSkill,
  type CaliberId,
  type MatchRules,
  type WeaponId,
} from '../shared/constants';
import { ARENA, MAP_BOXES, SPAWN_POINTS } from '../shared/map';
import { clamp, dist2D, dist3, isVec3, normalize, type Vec3 } from '../shared/math';
import { bodyPoint, leanLimit, raycastWorld, rayPlayer, stepBody, type Body } from '../shared/physics';
import type { ClientMsg, Phase, PlayerSnapshot, ServerMsg, Standing } from '../shared/protocol';
import { Bot } from './bot';
import { BotBrain } from './brain';
import { HardBot } from './hardBot';

let nextId = 1;

// Fire-rate limit: a budget of seconds that refills on the wall clock as each message arrives.
// Every shot costs its weapon's fireInterval, so the average rate can't beat the weapon's real
// rate. The budget holds up to SHOT_BURST shots of the weapon being fired: the spare shots
// absorb network jitter and the client's frame-timing catch-up, so legitimate full-auto is
// never dropped.
const SHOT_BURST = 3;
const wallClock = () => performance.now() / 1000;

export class Player {
  readonly id = String(nextId++);
  body: Body = { pos: [0, 0, 0], vel: [0, 0, 0], onGround: true };
  yaw = 0;
  pitch = 0;
  hp = MAX_HP;
  alive = false;
  kills = 0;
  deaths = 0;
  respawnAt = 0;
  shieldUntil = 0;
  crouching = false;
  /** -1 .. 1: leaning left .. right (players only; bots stand straight) */
  lean = 0;
  shotBudget = SHOT_BURST * RIFLE.fireInterval; // seconds
  shotBudgetAt = 0;
  spawnSeq = 0;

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
  addHuman(ws: WebSocket, rawName: string, bots: BotSkill[] | null = null, rules: MatchRules | null = null): Player | null {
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
    p.respawnAt = this.time; // spawns on the next tick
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
      const controller = skill === 'hard' ? new HardBot(slot, this.brain) : new Bot(skill, slot);
      const b = new Player(BOT_NAMES[slot] ?? `Bot ${slot + 1}`, 0, null, controller);
      b.color = this.freeColor(b);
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
    // The lean, no further than the walls beside the player allow (see leanLimit)
    const lean = typeof msg.lean === 'number' && Number.isFinite(msg.lean) ? clamp(msg.lean, -1, 1) : 0;
    p.lean = lean === 0 ? 0 : Math.sign(lean) * Math.min(Math.abs(lean), leanLimit(p.pos, p.crouching, p.yaw, lean, MAP_BOXES));
  }

  private handleShoot(p: Player, msg: Extract<ClientMsg, { t: 'shoot' }>) {
    if (this.phase !== 'playing' || !p.alive || msg.seq !== p.spawnSeq) return;
    const o = msg.origin, d = msg.dir;
    if (!isWeaponId(msg.weapon) || !isVec3(o) || !isVec3(d) || Math.hypot(d[0], d[1], d[2]) < 1e-6) return;
    const interval = WEAPONS[msg.weapon].fireInterval;
    const now = wallClock();
    p.shotBudget = Math.min(SHOT_BURST * interval, p.shotBudget + (now - p.shotBudgetAt));
    p.shotBudgetAt = now;
    if (p.shotBudget < interval - 1e-9) return; // firing faster than the weapon can
    p.shotBudget -= interval;
    const eye = this.eyeOf(p);
    const origin: Vec3 = dist3(o, eye) < 1.5 ? o : eye;
    this.fire(p, origin, normalize(d), msg.weapon);
  }

  // ---- Combat ---------------------------------------------------------------
  /** Where a player's eyes are: lower when crouched, out to the side when leaning. */
  private eyeOf(p: Player): Vec3 {
    return bodyPoint(p.pos, eyeHeight(p.crouching), p.crouching, p.yaw, p.lean);
  }

  fire(shooter: Player, origin: Vec3, dir: Vec3, weapon: WeaponId = 'rifle') {
    const w = WEAPONS[weapon];
    shooter.shieldUntil = 0; // shooting ends spawn protection
    this.noises.push({ id: shooter.id, pos: [...shooter.pos] as Vec3, time: this.time, seq: ++this.noiseSeq });
    const world = raycastWorld(origin, dir, w.range, MAP_BOXES);
    let maxT = world ? world.t : w.range;
    let victim: Player | null = null;
    let head = false;
    for (const o of this.players.values()) {
      if (o === shooter || !o.alive) continue;
      const hit = rayPlayer(origin, dir, o.pos, maxT, o.crouching, o.yaw, o.lean);
      if (hit && hit.t < maxT) {
        maxT = hit.t;
        victim = o;
        head = hit.head;
      }
    }
    const end: Vec3 = [origin[0] + dir[0] * maxT, origin[1] + dir[1] * maxT, origin[2] + dir[2] * maxT];
    // A spawn-protected player still stops the bullet, but takes no damage and shows no blood
    const wounded = victim !== null && this.time >= victim.shieldUntil;
    this.broadcast({
      t: 'shot',
      from: shooter.id,
      weapon,
      origin,
      end,
      normal: victim ? null : (world?.normal ?? null),
      hitPlayer: wounded,
      head: wounded && head,
    });
    if (victim && wounded) this.damage(victim, shooter, w.damage * (head ? w.headshotMultiplier : 1), head, end, w.caliber);
  }

  /** `at`: where the bullet struck; `caliber`: the round (how hard the hit shoves the body, on clients). */
  private damage(victim: Player, attacker: Player, amount: number, head: boolean, at: Vec3, caliber: CaliberId) {
    if (this.time < victim.shieldUntil) return;
    const dealt = Math.min(amount, victim.hp); // the health actually taken: no credit for overkill
    victim.hp -= dealt;
    const from = this.eyeOf(attacker);
    this.broadcast({ t: 'hit', attacker: attacker.id, victim: victim.id, damage: amount, head, from, at: [round(at[0]), round(at[1]), round(at[2])], caliber });
    victim.bot?.onHurt(attacker, this.time, dealt);
    attacker.bot?.onDealt(victim, dealt, victim.hp <= 0);
    if (victim.hp <= 0) {
      victim.alive = false;
      victim.deaths++;
      victim.respawnAt = this.time + RESPAWN_TIME;
      victim.body.vel = [0, 0, 0];
      attacker.kills++;
      victim.bot?.onDeath(attacker, this.time);
      this.brain.onKill(attacker, victim);
      this.broadcast({ t: 'kill', killer: attacker.id, victim: victim.id, head });
      if (attacker.kills >= this.rules.killLimit) this.endMatch();
    }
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
    p.shieldUntil = this.time + SPAWN_PROTECTION;
    p.spawnSeq++;
    if (p.bot) p.bot.onSpawn();
    else this.send(p, { t: 'spawn', pos: pick.pos, yaw: pick.yaw, seq: p.spawnSeq });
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
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
    }
    if (announce) this.broadcast({ t: 'matchStart' });
    // Move everyone to a fresh spawn right away. (Marking them dead instead made every
    // client play a death that never happened.) One at a time, so each spawn pick already
    // sees where the players before it landed.
    for (const p of this.players.values()) this.respawn(p);
  }

  // ---- Simulation -------------------------------------------------------------
  tick(dt: number) {
    if (this.players.size === 0) return;
    this.time += dt;
    while (this.noises.length && this.time - this.noises[0].time > 3) this.noises.shift();
    if (this.phase === 'playing') {
      if (this.time >= this.nextObserve) {
        this.nextObserve = this.time + 0.5;
        this.brain.observe(this.players.values());
      }
      for (const p of this.players.values()) {
        if (!p.alive && this.time >= p.respawnAt) this.respawn(p);
      }
      for (const p of this.players.values()) {
        if (!p.bot) continue;
        p.bot.update(p, this, dt);
        if (p.alive) stepBody(p.body, dt, MAP_BOXES);
      }
      if (this.time >= this.matchEndsAt) this.endMatch();
    } else if (this.time >= this.restartAt) {
      this.resetMatch();
    }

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
    }));
    const timeLeft = this.phase === 'playing' ? this.matchEndsAt - this.time : this.restartAt - this.time;
    this.broadcast({ t: 'state', players, timeLeft: Math.max(0, timeLeft), phase: this.phase });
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
