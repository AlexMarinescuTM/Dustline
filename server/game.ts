// Free-for-all match logic. The server owns health, kills, spawns and hit detection;
// clients own their own movement (simple and responsive for a small game).
import type { WebSocket } from 'ws';
import {
  EYE_HEIGHT,
  INTERMISSION,
  KILL_LIMIT,
  MATCH_TIME,
  MAX_HP,
  MAX_PLAYERS,
  PLAYER_COLORS,
  RESPAWN_TIME,
  RIFLE,
  SPAWN_PROTECTION,
} from '../shared/constants';
import { ARENA, MAP_BOXES, SPAWN_POINTS } from '../shared/map';
import { clamp, dist2D, dist3, normalize, type Vec3 } from '../shared/math';
import { raycastWorld, rayPlayer, stepBody, type Body } from '../shared/physics';
import type { ClientMsg, Phase, PlayerSnapshot, ServerMsg, Standing } from '../shared/protocol';
import { Bot } from './bot';

const BOT_NAMES = ['Pvt. Kowalski', 'Sgt. Reyes', 'Cpl. Novak', 'Lt. Okafor', 'Pvt. Ivanov', 'Sgt. Haddad', 'Cpl. Lindqvist'];

let nextId = 1;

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
  lastShotAt = -99;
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
  private matchEndsAt = MATCH_TIME;
  private restartAt = 0;

  constructor(private botsEnabled: boolean) {}

  private humans() {
    return [...this.players.values()].filter((p) => !p.bot);
  }
  private bots() {
    return [...this.players.values()].filter((p) => p.bot);
  }

  // ---- Joining / leaving --------------------------------------------------
  addHuman(ws: WebSocket, rawName: string): Player | null {
    const humans = this.humans();
    if (humans.length >= MAX_PLAYERS) return null;
    if (humans.length === 0) this.resetMatch(false);
    // Make room by kicking a bot
    if (this.players.size >= MAX_PLAYERS) {
      const bot = this.bots().pop();
      if (bot) this.players.delete(bot.id);
    }
    const name = (rawName || 'Soldier').replace(/[^\w .\-']/g, '').trim().slice(0, 16) || 'Soldier';
    const p = new Player(name, this.freeColor(), ws, null);
    p.respawnAt = this.time; // spawns on the next tick
    this.players.set(p.id, p);
    this.syncBots();
    console.log(`[game] ${name} joined (${this.humans().length} human, ${this.bots().length} bots)`);
    return p;
  }

  removePlayer(p: Player) {
    this.players.delete(p.id);
    this.syncBots();
    console.log(`[game] ${p.name} left (${this.humans().length} human, ${this.bots().length} bots)`);
  }

  private syncBots() {
    const humans = this.humans().length;
    const want = this.botsEnabled && humans > 0 ? MAX_PLAYERS - humans : 0;
    let bots = this.bots();
    while (bots.length > want) {
      this.players.delete(bots.pop()!.id);
    }
    while (bots.length < want) {
      const used = new Set(bots.map((b) => b.name));
      const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${bots.length + 1}`;
      const b = new Player(name, this.freeColor(), null, new Bot());
      b.respawnAt = this.time + 0.5;
      this.players.set(b.id, b);
      bots = this.bots();
    }
  }

  private freeColor(): number {
    const used = new Set([...this.players.values()].map((p) => p.color));
    return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0];
  }

  // ---- Client messages ------------------------------------------------------
  handleMessage(p: Player, msg: ClientMsg) {
    if (msg.t === 'input') this.handleInput(p, msg);
    else if (msg.t === 'shoot') this.handleShoot(p, msg);
  }

  private handleInput(p: Player, msg: Extract<ClientMsg, { t: 'input' }>) {
    if (this.phase !== 'playing' || !p.alive || msg.seq !== p.spawnSeq) return;
    const [x, y, z] = msg.pos ?? [];
    if (![x, y, z, msg.yaw, msg.pitch].every(Number.isFinite)) return;
    p.body.pos[0] = clamp(x, -ARENA, ARENA);
    p.body.pos[1] = clamp(y, 0, 20);
    p.body.pos[2] = clamp(z, -ARENA, ARENA);
    p.yaw = msg.yaw;
    p.pitch = clamp(msg.pitch, -1.5, 1.5);
  }

  private handleShoot(p: Player, msg: Extract<ClientMsg, { t: 'shoot' }>) {
    if (this.phase !== 'playing' || !p.alive || msg.seq !== p.spawnSeq) return;
    if (this.time - p.lastShotAt < RIFLE.fireInterval * 0.7) return; // fire-rate limit
    const o = msg.origin, d = msg.dir;
    if (!o || !d || ![...o, ...d].every(Number.isFinite)) return;
    const eye: Vec3 = [p.pos[0], p.pos[1] + EYE_HEIGHT, p.pos[2]];
    const origin: Vec3 = dist3(o, eye) < 1.5 ? o : eye;
    this.fire(p, origin, normalize(d));
  }

  // ---- Combat ---------------------------------------------------------------
  fire(shooter: Player, origin: Vec3, dir: Vec3) {
    shooter.lastShotAt = this.time;
    shooter.shieldUntil = 0; // shooting ends spawn protection
    const world = raycastWorld(origin, dir, RIFLE.range, MAP_BOXES);
    let maxT = world ? world.t : RIFLE.range;
    let victim: Player | null = null;
    let head = false;
    for (const o of this.players.values()) {
      if (o === shooter || !o.alive) continue;
      const hit = rayPlayer(origin, dir, o.pos, maxT);
      if (hit && hit.t < maxT) {
        maxT = hit.t;
        victim = o;
        head = hit.head;
      }
    }
    const end: Vec3 = [origin[0] + dir[0] * maxT, origin[1] + dir[1] * maxT, origin[2] + dir[2] * maxT];
    this.broadcast({
      t: 'shot',
      from: shooter.id,
      origin,
      end,
      normal: victim ? null : (world?.normal ?? null),
      hitPlayer: !!victim,
    });
    if (victim) this.damage(victim, shooter, RIFLE.damage * (head ? RIFLE.headshotMultiplier : 1), head);
  }

  private damage(victim: Player, attacker: Player, amount: number, head: boolean) {
    if (this.time < victim.shieldUntil) return;
    victim.hp = Math.max(0, victim.hp - amount);
    const from: Vec3 = [attacker.pos[0], attacker.pos[1] + EYE_HEIGHT, attacker.pos[2]];
    this.broadcast({ t: 'hit', attacker: attacker.id, victim: victim.id, damage: amount, head, from });
    victim.bot?.onHurt(attacker, this.time);
    if (victim.hp <= 0) {
      victim.alive = false;
      victim.deaths++;
      victim.respawnAt = this.time + RESPAWN_TIME;
      victim.body.vel = [0, 0, 0];
      attacker.kills++;
      this.broadcast({ t: 'kill', killer: attacker.id, victim: victim.id, head });
      if (attacker.kills >= KILL_LIMIT) this.endMatch();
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
    p.shieldUntil = this.time + SPAWN_PROTECTION;
    p.spawnSeq++;
    if (p.bot) p.bot.onSpawn();
    else this.send(p, { t: 'spawn', pos: pick.pos, yaw: pick.yaw, seq: p.spawnSeq });
  }

  // ---- Match flow -----------------------------------------------------------
  private standings(): Standing[] {
    return [...this.players.values()]
      .map((p) => ({ id: p.id, name: p.name, color: p.color, kills: p.kills, deaths: p.deaths, bot: !!p.bot }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  }

  private endMatch() {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.restartAt = this.time + INTERMISSION;
    const standings = this.standings();
    const winner = standings.length && standings[0].kills > 0 ? standings[0].id : null;
    this.broadcast({ t: 'matchEnd', winner, standings, restartIn: INTERMISSION });
    console.log(`[game] match over – winner: ${standings[0]?.name ?? 'nobody'}`);
  }

  private resetMatch(announce = true) {
    this.phase = 'playing';
    this.matchEndsAt = this.time + MATCH_TIME;
    let i = 0;
    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      p.alive = false;
      p.respawnAt = this.time + 0.1 * i++;
    }
    if (announce) this.broadcast({ t: 'matchStart' });
  }

  // ---- Simulation -------------------------------------------------------------
  tick(dt: number) {
    if (this.players.size === 0) return;
    this.time += dt;
    if (this.phase === 'playing') {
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
      shielded: this.time < p.shieldUntil,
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
