// The server's match rules, driven through Game's public interface with fake sockets: joining,
// input checks, shooting, grenades, kills and the match flow. Runs on the real map (MAP_BOXES), at
// spots west of the tall concrete wall at x = -14 in the north-west quarter:
//
//   OPEN_5 (-15.5, 0)     5 m north of DROP, in the open
//   OPEN_3 (-15.5, -2)    3 m north of DROP, in the open
//   DROP   (-15.5, -5)    where grenades are dropped    |wall|   COVER (-12.5, -5), 3 m east, behind the wall
//
// The first tests check those spots still are what this file expects, so a map change fails clearly.
import type { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EYE_HEIGHT,
  GRENADE,
  HEALTH_REGEN,
  INTERMISSION,
  MAX_HP,
  MP5,
  NO_BOTS_LOBBY,
  PISTOL,
  RESPAWN_TIME,
  RIFLE,
  SHOTGUN,
  SNIPER,
  blastDamage,
  pelletDirs,
  chestHeight,
  type BotSkill,
  type MatchRules,
  type PrimaryId,
  type WeaponId,
} from '../shared/constants';
import { GRENADE_STEP, blastReach, stepGrenade, type GrenadeState } from '../shared/grenade';
import { ARENA, MAP_BOXES } from '../shared/map';
import { normalize, type Vec3 } from '../shared/math';
import { bodyPoint, lineOfSight } from '../shared/physics';
import type { ClientMsg, ServerMsg } from '../shared/protocol';
import { Bot } from '../server/bot';
import { Game, type Player } from '../server/game';

const DROP: Vec3 = [-15.5, 0, -5];
const COVER: Vec3 = [-12.5, 0, -5];
const OPEN_3: Vec3 = [-15.5, 0, -2];
const OPEN_5: Vec3 = [-15.5, 0, 0];
const FAR_AWAY: Vec3 = [20, 0, 5];
const TICK = 1 / 30;

type Msg<T extends ServerMsg['t']> = Extract<ServerMsg, { t: T }>;

/** A stand-in for a player's WebSocket that keeps every message the server sends it. */
class FakeSocket {
  readyState = 1;
  sent: ServerMsg[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  of<T extends ServerMsg['t']>(t: T): Msg<T>[] {
    return this.sent.filter((m): m is Msg<T> => m.t === t);
  }
}

let game: Game;
const sockets = new Map<Player, FakeSocket>();

/** A human joins the lobby and (unless `deploy` is false) the match, spawning on the next tick. */
function join(name = 'Tester', rules: MatchRules | null = null, bots: BotSkill[] | null = null, deploy = true, primary: PrimaryId | null = null) {
  const ws = new FakeSocket();
  const p = game.addHuman(ws as unknown as WebSocket, name, bots, rules, primary);
  if (p) {
    sockets.set(p, ws);
    if (deploy) game.handleMessage(p, { t: 'deploy' });
  }
  return p;
}
const socketOf = (p: Player) => sockets.get(p)!;

/** Runs the server for `seconds` at its tick rate. */
function run(seconds: number) {
  for (let t = 0; t < seconds - 1e-9; t += TICK) game.tick(TICK);
}

/** Puts a (spawned) player at `feet`, facing `yaw`, without spawn protection. */
function place(p: Player, feet: Vec3, yaw = 0) {
  p.body.pos = [...feet];
  p.body.vel = [0, 0, 0];
  p.yaw = yaw;
  p.lean = 0;
  p.crouching = false;
  p.shieldUntil = 0;
}

const eye = (p: Player): Vec3 => [p.pos[0], p.pos[1] + EYE_HEIGHT, p.pos[2]];
const aim = (from: Vec3, to: Vec3) => normalize([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
const up = (feet: Vec3, h: number): Vec3 => [feet[0], feet[1] + h, feet[2]];

function shoot(p: Player, at: Vec3, weapon: WeaponId = 'rifle') {
  game.handleMessage(p, { t: 'shoot', weapon, origin: eye(p), dir: aim(eye(p), at), seq: p.spawnSeq });
}
/** Throws a grenade straight down from the eyes: it lands at the thrower's feet. */
function drop(p: Player) {
  game.handleMessage(p, { t: 'throw', style: 'near', origin: eye(p), dir: [0, -1, 0], carry: [0, 0, 0], seq: p.spawnSeq });
}
const send = (p: Player, msg: unknown) => game.handleMessage(p, msg as ClientMsg);

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  game = new Game([]);
  sockets.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the spots this file uses', () => {
  it('DROP sees OPEN_3 and OPEN_5, and the wall hides COVER from it', () => {
    const blast: Vec3 = [DROP[0], GRENADE.radius, DROP[2]];
    expect(blastReach(blast, OPEN_3, false, MAP_BOXES).exposure).toBe(1);
    expect(blastReach(blast, OPEN_5, false, MAP_BOXES).exposure).toBe(1);
    expect(blastReach(blast, COVER, false, MAP_BOXES).exposure).toBe(0);
    expect(lineOfSight(up(OPEN_5, EYE_HEIGHT), up(DROP, 1.2), MAP_BOXES)).toBe(true);
    expect(lineOfSight(up(DROP, EYE_HEIGHT), up(COVER, 1.2), MAP_BOXES)).toBe(false);
  });
});

describe('joining', () => {
  it(`a lobby without bots holds ${NO_BOTS_LOBBY} humans`, () => {
    for (let i = 0; i < NO_BOTS_LOBBY; i++) expect(join(`P${i}`)).not.toBeNull();
    expect(join('One too many')).toBeNull();
  });

  it('each human who joins takes a bot’s place', () => {
    const bots = () => [...game.players.values()].filter((p) => p.bot).length;
    join('Host', null, ['easy', 'medium', 'hard']);
    expect(game.capacity).toBe(4);
    expect(bots()).toBe(3);
    join('Second');
    expect(bots()).toBe(2);
  });

  it.each([
    ['', 'Soldier'],
    ['   ', 'Soldier'],
    ['<>{}', 'Soldier'],
    ['Bob<script>', 'Bobscript'],
    ["O'Neil-Smith Jr.", "O'Neil-Smith Jr."],
    ['A very long name indeed', 'A very long name'],
  ])('cleans up the name %j to %j', (raw, name) => {
    expect(join(raw)!.name).toBe(name);
  });

  it('gives every player their own color', () => {
    const colors = Array.from({ length: NO_BOTS_LOBBY }, (_, i) => join(`P${i}`)!.color);
    expect(new Set(colors).size).toBe(NO_BOTS_LOBBY);
  });

  it('the first human sets the match rules; later ones cannot change them', () => {
    join('Host', { minutes: 2, killLimit: 7 });
    expect(game.killLimit).toBe(7);
    join('Guest', { minutes: 30, killLimit: 50 });
    expect(game.killLimit).toBe(7);
  });

  it('a new player spawns on the next tick, spawn-protected', () => {
    const p = join()!;
    expect(p.alive).toBe(false);
    game.tick(TICK);
    expect(p.alive).toBe(true);
    expect(p.hp).toBe(MAX_HP);
    expect(p.grenades).toBe(GRENADE.count);
    expect(socketOf(p).of('spawn')).toEqual([expect.objectContaining({ seq: p.spawnSeq })]);
    const me = socketOf(p).of('state').at(-1)!.players.find((s) => s.id === p.id)!;
    expect(me.shielded).toBe(true);
  });
});

describe('the join screen', () => {
  const snapshotOf = (p: Player, of = p) => socketOf(p).of('state').at(-1)!.players.find((s) => s.id === of.id)!;

  it('a human who joins waits outside the match, not on the map, until they join it', () => {
    const p = join('Waiting', null, null, false)!;
    run(5);
    expect(p.alive).toBe(false);
    expect(socketOf(p).of('spawn')).toHaveLength(0);
    expect(snapshotOf(p).waiting).toBe(true);
    // Nothing they send counts while they wait
    send(p, { t: 'input', pos: OPEN_5, yaw: 0, pitch: 0, crouch: false, seq: p.spawnSeq });
    expect(p.pos).not.toEqual(OPEN_5);
  });

  it('joining the match spawns them on the next tick, spawn-protected; asking again does nothing', () => {
    const p = join('Late', null, null, false)!;
    run(2);
    send(p, { t: 'deploy' });
    expect(p.alive).toBe(false);
    game.tick(TICK);
    expect(p.alive).toBe(true);
    expect(socketOf(p).of('spawn')).toHaveLength(1);
    expect(snapshotOf(p).shielded).toBe(true);
    expect(snapshotOf(p).waiting).toBeUndefined();
    send(p, { t: 'deploy' });
    run(1);
    expect(socketOf(p).of('spawn')).toHaveLength(1);
  });

  it('a new match spawns only those in it; one who joins between matches spawns as the next starts', () => {
    const shooter = join('Shooter', { minutes: 5, killLimit: 1 })!;
    const target = join('Target')!;
    const waiting = join('Waiting', null, null, false)!;
    game.tick(TICK);
    place(shooter, OPEN_5);
    place(target, DROP);
    target.hp = 1;
    shoot(shooter, up(DROP, 1.2));
    expect(game.phase).toBe('ended');
    run(INTERMISSION + 0.1);
    expect(game.phase).toBe('playing');
    expect(waiting.alive).toBe(false);

    shooter.hp = 1;
    place(target, OPEN_5);
    target.shieldUntil = 0;
    place(shooter, DROP);
    shoot(target, up(DROP, 1.2)); // ends this match too
    expect(game.phase).toBe('ended');
    send(waiting, { t: 'deploy' });
    run(1);
    expect(waiting.alive).toBe(false); // not during the intermission
    run(INTERMISSION);
    expect(waiting.alive).toBe(true);
  });
});

describe('player input', () => {
  let p: Player;
  beforeEach(() => {
    p = join()!;
    game.tick(TICK);
  });
  const input = (extra: Record<string, unknown>) =>
    send(p, { t: 'input', pos: [0, 0, 0], yaw: 0, pitch: 0, crouch: false, seq: p.spawnSeq, ...extra });

  it('keeps the position inside the arena and the pitch within ±1.5 rad', () => {
    input({ pos: [100, -5, -100], pitch: 3, crouch: true });
    expect(p.pos).toEqual([ARENA, 0, -ARENA]);
    expect(p.pitch).toBe(1.5);
    expect(p.crouching).toBe(true);
  });

  it('counts only a real true as crouching', () => {
    input({ crouch: 'yes' });
    expect(p.crouching).toBe(false);
  });

  it.each([
    ['an old spawn’s input', { seq: -1 }],
    ['a broken position', { pos: [NaN, 0, 0] }],
    ['a position that is not three numbers', { pos: [1, 2] }],
    ['a broken yaw', { yaw: Infinity }],
    ['a broken pitch', { pitch: 'up' }],
  ])('ignores %s', (_, extra) => {
    place(p, DROP);
    input({ pos: [1, 0, 1], ...extra });
    expect(p.pos).toEqual(DROP);
  });

  it('keeps a lean within -1..1', () => {
    input({ pos: OPEN_5, lean: 5 });
    expect(p.lean).toBe(1);
    input({ pos: OPEN_5, lean: -5 });
    expect(p.lean).toBe(-1);
    input({ pos: OPEN_5, lean: NaN });
    expect(p.lean).toBe(0);
  });

  it('does not let a lean reach through the wall beside the player', () => {
    // Facing -Z, right is +X: the wall's west face is 0.35 m to the right
    input({ pos: [-14.6, 0, -5], lean: 1 });
    expect(p.lean).toBeGreaterThan(0);
    expect(p.lean).toBeLessThan(0.5);
    input({ pos: [-14.6, 0, -5], lean: -1 });
    expect(p.lean).toBe(-1); // nothing to the left
  });
});

describe('shooting', () => {
  let shooter: Player;
  let target: Player;
  beforeEach(() => {
    shooter = join('Shooter')!;
    target = join('Target')!;
    game.tick(TICK);
    place(shooter, OPEN_5);
    place(target, DROP);
  });
  const hits = () => socketOf(shooter).of('hit');

  it('a body shot does the rifle’s damage, a headshot twice that', () => {
    shoot(shooter, up(DROP, 1.2));
    expect(target.hp).toBe(MAX_HP - RIFLE.damage);
    expect(hits().at(-1)).toMatchObject({ victim: target.id, damage: RIFLE.damage, head: false, cause: RIFLE.caliber });
    target.hp = MAX_HP; // (a body shot and a headshot together kill with the 7.62 rifle)
    shoot(shooter, up(DROP, 1.6));
    expect(target.hp).toBe(MAX_HP - RIFLE.damage * RIFLE.headshotMultiplier);
    expect(hits().at(-1)).toMatchObject({ head: true });
  });

  it('the pistol does its own damage with its own round', () => {
    shoot(shooter, up(DROP, 1.2), 'pistol');
    expect(target.hp).toBe(MAX_HP - PISTOL.damage);
    expect(hits().at(-1)).toMatchObject({ cause: PISTOL.caliber });
  });

  it('a wall stops the bullet', () => {
    place(shooter, DROP, -Math.PI / 2);
    place(target, COVER);
    shoot(shooter, up(COVER, 1.2));
    expect(target.hp).toBe(MAX_HP);
    expect(socketOf(shooter).of('shot').at(-1)).toMatchObject({ hitPlayer: false });
  });

  it('a spawn-protected player stops the bullet but takes no damage', () => {
    target.shieldUntil = game.time + 1;
    shoot(shooter, up(DROP, 1.2));
    expect(target.hp).toBe(MAX_HP);
    expect(socketOf(shooter).of('shot').at(-1)).toMatchObject({ hitPlayer: false });
  });

  it('shooting ends the shooter’s own spawn protection', () => {
    shooter.shieldUntil = game.time + 1;
    shoot(shooter, [0, 50, 0]);
    expect(shooter.shieldUntil).toBe(0);
  });

  it('a shot claimed from far from the shooter starts at their eyes instead (no shooting past a wall)', () => {
    place(shooter, DROP, -Math.PI / 2);
    place(target, COVER);
    // A muzzle claimed on the far side of the wall, with a clear shot at the target's head from there
    const claimed: Vec3 = [-13.4, EYE_HEIGHT, -5];
    game.handleMessage(shooter, { t: 'shoot', weapon: 'rifle', origin: claimed, dir: [1, 0, 0], seq: shooter.spawnSeq });
    expect(socketOf(shooter).of('shot').at(-1)!.origin).toEqual(eye(shooter));
    expect(target.hp).toBe(MAX_HP);
  });

  it('drops shots fired faster than the weapon can fire', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000_000);
    const shots = () => socketOf(shooter).of('shot').length;
    for (let i = 0; i < 6; i++) shoot(shooter, [0, 50, 0]); // all at the same instant
    expect(shots()).toBe(3); // the burst allowance, then nothing
    clock.mockReturnValue(1_000_000 + RIFLE.fireInterval * 1000);
    shoot(shooter, [0, 50, 0]);
    shoot(shooter, [0, 50, 0]);
    expect(shots()).toBe(4); // one more shot's worth of time
  });

  it.each([
    ['an unknown weapon', { weapon: 'railgun' }],
    ['an inherited name as the weapon', { weapon: 'constructor' }],
    ['a broken origin', { origin: [NaN, 1, 1] }],
    ['a zero direction', { dir: [0, 0, 0] }],
    ['a direction that is not three numbers', { dir: 'forward' }],
    ['an old spawn’s shot', { seq: -1 }],
  ])('ignores %s', (_, extra) => {
    send(shooter, { t: 'shoot', weapon: 'rifle', origin: eye(shooter), dir: aim(eye(shooter), up(DROP, 1.2)), seq: shooter.spawnSeq, ...extra });
    expect(socketOf(shooter).of('shot')).toHaveLength(0);
    expect(target.hp).toBe(MAX_HP);
  });

  it('ignores a dead player’s shots', () => {
    shooter.alive = false;
    shoot(shooter, up(DROP, 1.2));
    expect(target.hp).toBe(MAX_HP);
  });

  it('ignores an unknown message', () => {
    expect(() => send(shooter, { t: 'teleport', pos: [0, 0, 0] })).not.toThrow();
  });
});

describe('the shotgun', () => {
  let shooter: Player;
  let target: Player;
  let clock: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    clock = vi.spyOn(performance, 'now').mockReturnValue(3_000_000);
    shooter = join('Shotgun', null, null, true, 'shotgun')!;
    target = join('Target')!;
    game.tick(TICK);
    place(shooter, OPEN_5);
    place(target, DROP);
  });
  const fire = (at: Vec3, seed: number) =>
    game.handleMessage(shooter, { t: 'shoot', weapon: 'shotgun', origin: eye(shooter), dir: aim(eye(shooter), at), seq: shooter.spawnSeq, seed });

  it('fires 8 pellets in one shot message, along the pattern the client works out from the seed', () => {
    fire(up(DROP, 1.2), 4242);
    const shot = socketOf(shooter).of('shot').at(-1)!;
    expect(shot.pellets).toHaveLength(SHOTGUN.pellets!.count - 1);
    // every pellet's end lies along its own direction from the muzzle
    const dirs = pelletDirs(aim(eye(shooter), up(DROP, 1.2)), 4242, SHOTGUN.pellets!.count, SHOTGUN.pellets!.spread);
    const ends = [shot.end, ...shot.pellets!.map((p) => p.end)];
    ends.forEach((e, i) => {
      const d = normalize([e[0] - shot.origin[0], e[1] - shot.origin[1], e[2] - shot.origin[2]]);
      for (let k = 0; k < 3; k++) expect(d[k]).toBeCloseTo(dirs[i][k], 2);
    });
  });

  it('adds up the pellets that strike a body into one hit: at 5 m a shell to the chest kills', () => {
    fire(up(DROP, 1.2), 4242);
    const shot = socketOf(shooter).of('shot').at(-1)!;
    const struck = [shot, ...shot.pellets!].filter((p) => p.hitPlayer).length;
    expect(struck).toBeGreaterThanOrEqual(7);
    const hits = socketOf(shooter).of('hit').filter((h) => h.victim === target.id);
    expect(hits).toHaveLength(1);
    expect(hits[0].damage).toBeGreaterThanOrEqual(struck * SHOTGUN.damage);
    expect(hits[0].cause).toBe('12ga');
    expect(target.alive).toBe(false);
  });

  it('fires only as fast as the pump is worked', () => {
    for (let i = 0; i < 5; i++) fire([0, 50, 0], i);
    expect(socketOf(shooter).of('shot')).toHaveLength(3); // the burst allowance, then nothing
    clock.mockReturnValue(3_000_000 + SHOTGUN.fireInterval * 1000);
    fire([0, 50, 0], 9);
    expect(socketOf(shooter).of('shot')).toHaveLength(4);
  });
});

describe('the sniper rifle and the loadout', () => {
  let shooter: Player;
  let target: Player;
  let clock: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    clock = vi.spyOn(performance, 'now').mockReturnValue(2_000_000); // (the fire-rate budget runs on the wall clock)
    shooter = join('Sniper', null, null, true, 'sniper')!;
    target = join('Target')!;
    game.tick(TICK);
    place(shooter, OPEN_5);
    place(target, DROP);
  });
  const shots = () => socketOf(shooter).of('shot');

  it('a body shot does 75 with its .338 round; a headshot kills from full health', () => {
    shoot(shooter, up(DROP, 1.2), 'sniper');
    expect(target.hp).toBe(MAX_HP - SNIPER.damage);
    expect(socketOf(shooter).of('hit').at(-1)).toMatchObject({ damage: 75, head: false, cause: '.338LM' });
    target.hp = MAX_HP;
    clock.mockReturnValue(2_005_000); // the bolt worked meanwhile
    shoot(shooter, up(DROP, 1.6), 'sniper');
    expect(target.alive).toBe(false);
    expect(socketOf(shooter).of('kill').at(-1)).toMatchObject({ killer: shooter.id, victim: target.id, head: true });
  });

  it('only the guns a player carries fire: the sniper and the pistol, not the rifle', () => {
    shoot(shooter, up(DROP, 1.2), 'rifle');
    expect(shots()).toHaveLength(0);
    shoot(shooter, up(DROP, 1.2), 'pistol');
    expect(shots()).toHaveLength(1);
    shoot(target, up(OPEN_5, 1.2), 'sniper'); // the target carries the rifle
    expect(shooter.hp).toBe(MAX_HP);
  });

  it('can fire only as fast as its bolt is worked', () => {
    for (let i = 0; i < 5; i++) shoot(shooter, [0, 50, 0], 'sniper');
    expect(shots()).toHaveLength(3); // the burst allowance (network jitter), then nothing
    clock.mockReturnValue(2_000_000 + (SNIPER.fireInterval / 2) * 1000);
    shoot(shooter, [0, 50, 0], 'sniper');
    expect(shots()).toHaveLength(3);
  });

  it('spawns with the loadout it joined with, and tells the client so; others see it', () => {
    expect(socketOf(shooter).of('spawn').at(-1)).toMatchObject({ primary: 'sniper' });
    expect(socketOf(target).of('spawn').at(-1)).toMatchObject({ primary: 'rifle' });
    const state = socketOf(target).of('state').at(-1)!;
    expect(state.players.find((p) => p.id === shooter.id)!.primary).toBe('sniper');
    expect(state.players.find((p) => p.id === target.id)!.primary).toBeUndefined(); // the rifle is left out
  });

  it('a new loadout comes with the next spawn, not mid-life; a bad one is ignored', () => {
    send(target, { t: 'loadout', primary: 'sniper' });
    send(target, { t: 'loadout', primary: 'railgun' });
    expect(target.primary).toBe('rifle');
    shoot(target, up(OPEN_5, 1.2), 'sniper');
    expect(shooter.hp).toBe(MAX_HP); // still the rifle this life
    target.hp = 1;
    shoot(shooter, up(DROP, 1.2), 'pistol');
    run(RESPAWN_TIME + 0.1);
    expect(target.alive).toBe(true);
    expect(target.primary).toBe('sniper');
    expect(socketOf(target).of('spawn').at(-1)).toMatchObject({ primary: 'sniper' });
  });

  it('says who is looking through a scope (for the glint), only with the sniper rifle', () => {
    send(shooter, { t: 'input', pos: OPEN_5, yaw: 0, pitch: 0, crouch: false, scoped: true, seq: shooter.spawnSeq });
    send(target, { t: 'input', pos: DROP, yaw: 0, pitch: 0, crouch: false, scoped: true, seq: target.spawnSeq });
    game.tick(TICK);
    const state = socketOf(target).of('state').at(-1)!;
    expect(state.players.find((p) => p.id === shooter.id)!.scoped).toBe(true);
    expect(state.players.find((p) => p.id === target.id)!.scoped).toBeUndefined();
  });

  it('Easy bots carry the rifle; Medium and Hard use the same four-primary rotation', () => {
    game = new Game([]);
    join('Host', null, ['easy', 'medium', 'medium', 'medium', 'hard', 'hard', 'hard', 'hard']);
    const bots = [...game.players.values()].filter((p) => p.bot);
    expect(bots.map((b) => [b.bot!.skill, b.primary])).toEqual([
      ['easy', 'rifle'],
      ['medium', 'sniper'],
      ['medium', 'rifle'],
      ['medium', 'shotgun'],
      ['hard', 'mp5'],
      ['hard', 'sniper'],
      ['hard', 'rifle'],
      ['hard', 'shotgun'],
    ]);
  });
});

describe('the MP5', () => {
  let shooter: Player;
  let target: Player;
  beforeEach(() => {
    vi.spyOn(performance, 'now').mockReturnValue(2_000_000);
    shooter = join('Smg', null, null, true, 'mp5')!;
    target = join('Target')!;
    game.tick(TICK);
  });

  it('does its full 22 up close, with its 9 mm round; a player without it cannot fire it', () => {
    place(shooter, OPEN_5);
    place(target, DROP);
    shoot(shooter, up(DROP, 1.2), 'mp5');
    expect(target.hp).toBe(MAX_HP - MP5.damage);
    expect(socketOf(shooter).of('hit').at(-1)).toMatchObject({ damage: 22, head: false, cause: '9x19' });
    shoot(target, up(OPEN_5, 1.2), 'mp5'); // the target carries the rifle
    expect(shooter.hp).toBe(MAX_HP);
  });

  it('does less from further than 25 m: 15 from 50 m on', () => {
    // Two spots in the open, 50 m or more apart, that see each other
    let pair: [Vec3, Vec3] | null = null;
    for (let x = -28; x <= 28 && !pair; x += 2)
      for (let z = -28; z <= 28 && !pair; z += 2) {
        const a: Vec3 = [x, 0, -27], b: Vec3 = [x, 0, 27];
        const clear = (p: Vec3) => !MAP_BOXES.some((m) => p[0] > m.min[0] - 0.5 && p[0] < m.max[0] + 0.5 && p[2] > m.min[2] - 0.5 && p[2] < m.max[2] + 0.5 && m.min[1] < 1.8);
        if (clear(a) && clear(b) && lineOfSight(up(a, EYE_HEIGHT), up(b, 1.2), MAP_BOXES)) pair = [a, b];
      }
    expect(pair).not.toBeNull();
    place(shooter, pair![0]);
    place(target, pair![1]);
    shoot(shooter, up(pair![1], 1.2), 'mp5');
    expect(target.hp).toBe(MAX_HP - Math.round(MP5.damage * MP5.falloff.least));
  });
});

describe('health coming back', () => {
  let p: Player;
  beforeEach(() => {
    p = join('Hurt')!;
    game.tick(TICK);
    place(p, DROP);
  });
  const sentHp = () => socketOf(p).of('state').at(-1)!.players.find((s) => s.id === p.id)!.hp;

  it(`at ${HEALTH_REGEN.below} or under, climbs ${HEALTH_REGEN.rate} a second up to ${HEALTH_REGEN.upTo}, then stops`, () => {
    p.hp = HEALTH_REGEN.below;
    run(1);
    expect(p.hp).toBe(HEALTH_REGEN.below + HEALTH_REGEN.rate);
    expect(sentHp()).toBe(p.hp); // every client sees it
    run(2);
    expect(p.hp).toBe(HEALTH_REGEN.below + 3 * HEALTH_REGEN.rate);
    run(5);
    expect(p.hp).toBe(HEALTH_REGEN.upTo);
    expect(Number.isInteger(p.hp)).toBe(true);
  });

  it(`comes back from very low too, and nothing comes back above ${HEALTH_REGEN.below}`, () => {
    p.hp = 1;
    run(2);
    expect(p.hp).toBe(1 + 2 * HEALTH_REGEN.rate);
    p.hp = HEALTH_REGEN.below + 1;
    p.regenerating = false;
    run(5);
    expect(p.hp).toBe(HEALTH_REGEN.below + 1);
  });

  it('keeps coming back after a hit on the way up that leaves it above the threshold', () => {
    p.hp = HEALTH_REGEN.below;
    run(3);
    expect(p.hp).toBe(45);
    p.hp = 35; // hit for 10 while it was coming back
    run(1);
    expect(p.hp).toBe(40);
    run(5);
    expect(p.hp).toBe(HEALTH_REGEN.upTo);
  });

  it('a shot that brings someone low starts it, and a dead player gets nothing back', () => {
    const shooter = join('Shooter')!;
    game.tick(TICK);
    place(shooter, OPEN_5);
    place(p, DROP);
    p.hp = 50;
    shoot(shooter, up(DROP, 1.2)); // the rifle: 50 → 20
    expect(p.hp).toBe(50 - RIFLE.damage);
    run(2);
    expect(p.hp).toBe(50 - RIFLE.damage + 2 * HEALTH_REGEN.rate);
    p.hp = RIFLE.damage;
    shoot(shooter, up(DROP, 1.2));
    expect(p.alive).toBe(false);
    run(RESPAWN_TIME - 0.5);
    expect(p.hp).toBeLessThanOrEqual(0);
  });
});

describe('XP for kills and assists (shared/rank.ts)', () => {
  /** Kills `victim` with one rifle round from `killer` (from OPEN_5 at DROP), in the chest or the head. */
  function finish(killer: Player, victim: Player, head = false) {
    expect(victim.alive).toBe(true);
    place(killer, OPEN_5);
    place(victim, DROP);
    victim.hp = RIFLE.damage;
    victim.grenades = 0;
    killer.shotBudgetAt = -100; // a full burst to fire: the fire-rate limit isn't what's tested here
    shoot(killer, up(DROP, head ? 1.6 : 1.2));
    expect(victim.alive).toBe(false);
  }
  const xpOf = (p: Player) => socketOf(p).of('xp');
  /** Ticks until everyone has spawned, and no longer: the bots' own fighting would make the tests depend on chance. */
  function spawnAll() {
    for (let i = 0; i < 90 && [...game.players.values()].some((p) => !p.alive); i++) game.tick(TICK);
    expect([...game.players.values()].every((p) => p.alive)).toBe(true);
  }

  it('a human kill is worth 100 to the killer alone; the victim gets nothing', () => {
    const killer = join('Killer')!;
    const victim = join('Victim')!;
    game.tick(TICK);
    finish(killer, victim);
    expect(xpOf(killer)).toEqual([{ t: 'xp', amount: 100, reason: 'kill', victim: victim.id }]);
    expect(xpOf(victim)).toEqual([]);
  });

  it('bots: hard 100, medium 50, easy nothing', () => {
    const host = join('Host', null, ['easy', 'medium', 'hard'])!;
    spawnAll();
    const bot = (skill: BotSkill) => [...game.players.values()].find((p) => p.bot?.skill === skill)!;
    for (const skill of ['easy', 'medium', 'hard'] as const) finish(host, bot(skill));
    expect(xpOf(host).map((m) => [m.victim, m.amount])).toEqual([
      [bot('medium').id, 50],
      [bot('hard').id, 100],
    ]);
  });

  it('a headshot kill adds a bonus after the kill: hard bots 25, humans 20, medium bots 10; none on easy bots', () => {
    const host = join('Host', null, ['easy', 'medium', 'hard', 'hard'])!;
    const rival = join('Rival')!; // (takes a hard bot's place)
    spawnAll();
    const bot = (skill: BotSkill) => [...game.players.values()].find((p) => p.bot?.skill === skill)!;
    for (const skill of ['easy', 'medium', 'hard'] as const) finish(host, bot(skill), true);
    finish(host, rival, true);
    expect(xpOf(host).map((m) => [m.victim, m.reason, m.amount])).toEqual([
      [bot('medium').id, 'kill', 50],
      [bot('medium').id, 'headshot', 10],
      [bot('hard').id, 'kill', 100],
      [bot('hard').id, 'headshot', 25],
      [rival.id, 'kill', 100],
      [rival.id, 'headshot', 20],
    ]);
  });

  it('everyone else who hurt the victim this life gets a 10 XP assist', () => {
    const killer = join('Killer')!;
    const helper = join('Helper')!;
    const victim = join('Victim')!;
    game.tick(TICK);
    place(helper, OPEN_3);
    place(victim, DROP);
    shoot(helper, up(DROP, 1.2)); // hurts, doesn't kill
    place(helper, FAR_AWAY); // out of the killer's line of fire
    finish(killer, victim);
    expect(xpOf(killer).map((m) => m.reason)).toEqual(['kill']);
    expect(xpOf(helper)).toEqual([{ t: 'xp', amount: 10, reason: 'assist', victim: victim.id }]);
  });

  it('an assist counts within one life only', () => {
    const killer = join('Killer')!;
    const helper = join('Helper')!;
    const victim = join('Victim')!;
    spawnAll();
    place(helper, OPEN_3);
    place(victim, DROP);
    shoot(helper, up(DROP, 1.2));
    place(helper, FAR_AWAY); // out of the killer's line of fire
    finish(killer, victim); // the helper's assist
    run(RESPAWN_TIME + 0.5); // (no bots here: nobody else fights meanwhile)
    finish(killer, victim); // a new life: the helper didn't hurt this one
    expect(xpOf(helper)).toHaveLength(1);
    expect(xpOf(killer).map((m) => m.amount)).toEqual([100, 100]);
  });

  it('there is no assist on an easy bot', () => {
    const killer = join('Killer', null, ['easy', 'easy'])!;
    const helper = join('Helper')!; // (takes an easy bot's place: one is left)
    spawnAll();
    const easy = [...game.players.values()].find((p) => p.bot)!;
    place(helper, OPEN_3);
    place(easy, DROP);
    shoot(helper, up(DROP, 1.2));
    place(helper, FAR_AWAY);
    finish(killer, easy);
    expect(xpOf(helper)).toEqual([]);
    expect(xpOf(killer)).toEqual([]);
  });
});

describe('kills and the match', () => {
  let shooter: Player;
  let target: Player;
  beforeEach(() => {
    shooter = join('Shooter', { minutes: 5, killLimit: 5 })!;
    target = join('Target')!;
    game.tick(TICK);
    place(shooter, OPEN_5);
    place(target, DROP);
  });

  it('a kill counts for the killer and against the victim, who respawns after RESPAWN_TIME', () => {
    target.hp = RIFLE.damage;
    target.grenades = 0;
    shoot(shooter, up(DROP, 1.2));
    expect(target.alive).toBe(false);
    expect(target.deaths).toBe(1);
    expect(shooter.kills).toBe(1);
    expect(socketOf(shooter).of('kill').at(-1)).toMatchObject({ killer: shooter.id, victim: target.id, head: false });
    run(RESPAWN_TIME - 0.5);
    expect(target.alive).toBe(false);
    run(1);
    expect(target.alive).toBe(true);
    expect(target.hp).toBe(MAX_HP);
    expect(target.grenades).toBe(GRENADE.count);
  });

  it('reaching the kill limit ends the match with a winner; the next starts after the intermission', () => {
    shooter.kills = 4;
    target.hp = 1;
    shoot(shooter, up(DROP, 1.2));
    expect(game.phase).toBe('ended');
    expect(socketOf(target).of('matchEnd').at(-1)).toMatchObject({ winner: shooter.id, restartIn: INTERMISSION });

    // Nobody can shoot during the intermission
    target.alive = true;
    target.hp = MAX_HP;
    shoot(shooter, up(DROP, 1.2));
    expect(target.hp).toBe(MAX_HP);

    run(INTERMISSION + 0.1);
    expect(game.phase).toBe('playing');
    expect(socketOf(target).of('matchStart')).toHaveLength(1);
    expect(shooter.kills).toBe(0);
    expect(target.deaths).toBe(0);
  });

  it('the match ends when its time runs out; with no kills it is a draw', () => {
    run(5 * 60 - 1);
    expect(game.phase).toBe('playing');
    run(1.1);
    expect(game.phase).toBe('ended');
    expect(socketOf(shooter).of('matchEnd').at(-1)).toMatchObject({ winner: null });
  });
});

describe('grenades', () => {
  let thrower: Player;
  beforeEach(() => {
    thrower = join('Thrower', { minutes: 5, killLimit: 5 })!;
    game.tick(TICK);
    place(thrower, DROP);
  });
  const thrown = () => socketOf(thrower).of('grenade');

  it('a player can throw only the grenades they carry, one every 0.8 s at most', () => {
    drop(thrower);
    drop(thrower); // too soon
    expect(thrown()).toHaveLength(1);
    place(thrower, FAR_AWAY); // out of the blast
    run(1);
    drop(thrower);
    expect(thrown()).toHaveLength(2);
    run(1);
    drop(thrower); // none left
    expect(thrown()).toHaveLength(2);
    expect(thrower.grenades).toBe(0);
  });

  it.each([
    ['an unknown style', { style: 'sideways' }],
    ['a missing carry', { carry: undefined }],
    ['a broken carry', { carry: [0, NaN, 0] }],
    ['a zero direction', { dir: [0, 0, 0] }],
    ['an old spawn’s throw', { seq: -1 }],
  ])('ignores %s', (_, extra) => {
    send(thrower, { t: 'throw', style: 'far', origin: eye(thrower), dir: [0, 0, -1], carry: [0, 0, 0], seq: thrower.spawnSeq, ...extra });
    expect(thrown()).toHaveLength(0);
    expect(thrower.grenades).toBe(GRENADE.count);
  });

  it('goes off after its fuse where a client replaying the throw puts it', () => {
    game.handleMessage(thrower, { t: 'throw', style: 'far', origin: eye(thrower), dir: [0, 0, 1], carry: [0, 0, 0], seq: thrower.spawnSeq });
    const start = thrown()[0];
    run(GRENADE.fuse - 0.1);
    expect(socketOf(thrower).of('explode')).toHaveLength(0);
    run(0.2);
    const blast = socketOf(thrower).of('explode');
    expect(blast).toEqual([expect.objectContaining({ id: start.id })]);

    // What every client does with the 'grenade' message: the same steps from the same start
    const g: GrenadeState = { pos: [...start.pos], vel: [...start.vel], resting: false };
    for (let i = 0; i < Math.round(start.fuse / GRENADE_STEP); i++) stepGrenade(g, MAP_BOXES);
    expect(blast[0].pos).toEqual(g.pos.map((v) => Math.round(v * 1000) / 1000));
  });

  it('hurts those in the open by distance, spares those behind cover, and credits the thrower', () => {
    const near = join('Near')!;
    const mid = join('Mid')!;
    const hidden = join('Hidden')!;
    game.tick(TICK);
    place(thrower, DROP);
    place(near, OPEN_3);
    place(mid, OPEN_5);
    place(hidden, COVER);
    drop(thrower);
    place(thrower, FAR_AWAY);
    run(GRENADE.fuse + 0.1);

    const at = socketOf(thrower).of('explode')[0].pos;
    const expected = (feet: Vec3) => {
      const r = blastReach(at, feet, false, MAP_BOXES);
      return blastDamage(r.distance, r.exposure);
    };
    expect(expected(OPEN_3)).toBeGreaterThanOrEqual(MAX_HP);
    expect(near.alive).toBe(false);
    expect(mid.hp).toBe(MAX_HP - expected(OPEN_5));
    expect(mid.hp).toBeLessThan(MAX_HP);
    expect(hidden.hp).toBe(MAX_HP);
    expect(thrower.hp).toBe(MAX_HP);
    expect(thrower.kills).toBe(1);
    expect(socketOf(thrower).of('kill')).toEqual([expect.objectContaining({ killer: thrower.id, victim: near.id, grenade: true })]);
    expect(socketOf(thrower).of('hit').every((h) => h.cause === 'frag')).toBe(true);
  });

  it('a player’s own grenade can kill them, with no kill to their name and no win', () => {
    thrower.kills = 4; // one short of the kill limit
    drop(thrower);
    run(GRENADE.fuse + 0.1);
    expect(thrower.alive).toBe(false);
    expect(thrower.deaths).toBe(1);
    expect(thrower.kills).toBe(4);
    expect(game.phase).toBe('playing');
    expect(socketOf(thrower).of('kill')).toEqual([expect.objectContaining({ killer: thrower.id, victim: thrower.id, grenade: true })]);
  });

  it('spawn protection shields from a blast too', () => {
    const fresh = join('Fresh')!;
    game.tick(TICK);
    place(fresh, OPEN_3);
    fresh.shieldUntil = game.time + 10;
    drop(thrower);
    place(thrower, FAR_AWAY);
    run(GRENADE.fuse + 0.1);
    expect(fresh.hp).toBe(MAX_HP);
  });

  it('throwing ends the thrower’s spawn protection', () => {
    thrower.shieldUntil = game.time + 1;
    drop(thrower);
    expect(thrower.shieldUntil).toBe(0);
  });

  it('a grenade that goes off after the match has ended hurts no one', () => {
    const victim = join('Victim')!;
    game.tick(TICK);
    place(thrower, OPEN_5);
    place(victim, DROP);
    drop(thrower); // at OPEN_5, where the thrower stays
    thrower.kills = 4;
    victim.hp = 1;
    shoot(thrower, up(DROP, 1.2)); // the winning kill
    expect(game.phase).toBe('ended');
    run(GRENADE.fuse + 0.1);
    expect(socketOf(thrower).of('explode')).toHaveLength(1);
    expect(thrower.hp).toBe(MAX_HP);
  });
});

describe('bot aim', () => {
  it('aims mid-chest (5 cm over the chest point) at a soldier in plain sight, standing or crouched', () => {
    const human = join('Tester', null, ['easy'])!;
    run(1); // the bot spawns
    const bot = [...game.players.values()].find((p) => p.bot)!;
    const aims: Vec3[] = [];
    type Aiming = { aimAndShoot: (me: Player, g: Game, eye: Vec3, aim: Vec3) => void };
    vi.spyOn(Bot.prototype as unknown as Aiming, 'aimAndShoot').mockImplementation((_me, _g, _eye, at) => {
      aims.push(at);
    });
    for (const crouching of [false, true]) {
      place(bot, DROP);
      place(human, OPEN_3); // 3 m away: seen whichever way the bot faces
      human.crouching = crouching;
      aims.length = 0;
      (bot.bot as unknown as { nextThink: number }).nextThink = 0; // looks round now
      bot.bot!.update(bot, game, TICK);
      const chest = bodyPoint(human.pos, chestHeight(crouching), crouching, human.yaw, human.lean);
      expect(aims, `crouching: ${crouching}`).toEqual([[chest[0], chest[1] + 0.05, chest[2]]]);
    }
  });
});

describe('a lobby with bots', () => {
  it('runs a minute of match with every difficulty without errors, keeping everyone in the arena', () => {
    const host = join('Host', null, ['easy', 'medium', 'hard'])!;
    run(60);
    expect(game.players.size).toBe(4);
    for (const p of game.players.values()) {
      expect(p.pos.every(Number.isFinite)).toBe(true);
      expect(Math.abs(p.pos[0])).toBeLessThanOrEqual(ARENA);
      expect(Math.abs(p.pos[2])).toBeLessThanOrEqual(ARENA);
      expect(p.hp).toBeLessThanOrEqual(MAX_HP);
    }
    const last = socketOf(host).of('state').at(-1)!;
    expect(last.players).toHaveLength(4);
    expect(last.timeLeft).toBeGreaterThan(0);
  });
});
