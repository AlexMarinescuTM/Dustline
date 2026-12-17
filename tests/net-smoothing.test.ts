// Smooth network playback: other soldiers drawn between snapshots a little in the past
// (src/game/interp.ts), and the server checking shots against where the shooter saw the target
// (lag compensation, server/history.ts).
import type { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EYE_HEIGHT, chestHeight } from '../shared/constants';
import { MAP_BOXES } from '../shared/map';
import { normalize, type Vec3 } from '../shared/math';
import { lineOfSight } from '../shared/physics';
import type { ServerMsg } from '../shared/protocol';
import { Game, type Player } from '../server/game';
import { MAX_UNLAG, PoseHistory } from '../server/history';
import { emptyPose, INTERP_DELAY, MAX_EXTRAPOLATE, PoseTrack, ServerClock, type Pose } from '../src/game/interp';

const TICK = 1 / 30;
const pose = (t: number, x: number, yaw = 0): Pose => ({ t, pos: [x, 0, 0], yaw, pitch: 0, lean: 0, crouching: false });

describe('a soldier’s snapshot track', () => {
  it('draws it between the snapshots either side, turning the short way round', () => {
    const track = new PoseTrack();
    track.push(pose(1, 0, 3.0));
    track.push(pose(1 + TICK, 1, -3.0)); // across ±π: 0.28 rad the short way
    const out = emptyPose();
    expect(track.sample(1 + TICK / 2, out)).toBe(true);
    expect(out.pos[0]).toBeCloseTo(0.5, 6);
    expect(Math.abs(Math.abs(out.yaw) - Math.PI)).toBeLessThan(0.01);
  });

  it('keeps going for a moment when the snapshots run out, then waits', () => {
    const track = new PoseTrack();
    track.push(pose(0, 0));
    track.push(pose(0.1, 0.5)); // 5 m/s
    const out = emptyPose();
    track.sample(0.15, out);
    expect(out.pos[0]).toBeCloseTo(0.75, 6);
    track.sample(1, out);
    expect(out.pos[0]).toBeCloseTo(0.5 + 5 * MAX_EXTRAPOLATE, 6);
  });

  it('ignores a late or repeated snapshot, and starts again when the server’s clock does', () => {
    const track = new PoseTrack();
    track.push(pose(5, 0));
    track.push(pose(5.1, 1));
    track.push(pose(5.05, 9)); // late
    expect(track.size).toBe(2);
    track.push(pose(0.2, 3)); // a new server
    expect(track.size).toBe(1);
    const out = emptyPose();
    track.sample(0.1, out);
    expect(out.pos[0]).toBe(3);
  });
});

/**
 * A soldier running straight at 4.4 m/s, snapshots every tick that take 40–60 ms to arrive (and
 * 2% of them 50 ms more), drawn at 144 fps. Returns how much the drawn speed wobbles (standard
 * deviation over mean) and whether it ever ran out of snapshots.
 */
function steadyRun(method: 'chase' | 'interp') {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const V = 4.4;
  const packets: { t: number; arrive: number }[] = [];
  let last = 0;
  for (let i = 0; i < 30 * 20; i++) {
    const t = 3 + i * TICK; // the server's clock is not ours
    let arrive = i * TICK + 0.04 + rnd() * 0.02;
    if (rnd() < 0.02) arrive += 0.05;
    last = arrive = Math.max(arrive, last);
    packets.push({ t, arrive });
  }
  const clock = new ServerClock();
  const track = new PoseTrack();
  const out = emptyPose();
  const dt = 1 / 144;
  let x = 0, lx = 0, next = 0, starved = 0;
  const speeds: number[] = [];
  for (let now = 0.5; now < 19; now += dt) {
    while (next < packets.length && packets[next].arrive <= now) {
      const p = packets[next++];
      clock.sample(p.t, now);
      track.push(pose(p.t, V * (p.t - 3)));
    }
    if (method === 'chase') x += (V * (packets[next - 1].t - 3) - x) * (1 - Math.exp(-dt * 16));
    else {
      const rt = clock.renderTime(now);
      if (rt > track.newest!.t) starved++;
      track.sample(rt, out);
      x = out.pos[0];
    }
    if (now > 1.5) speeds.push((x - lx) / dt);
    lx = x;
  }
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  const sd = Math.sqrt(speeds.reduce((a, b) => a + (b - mean) ** 2, 0) / speeds.length);
  return { mean, wobble: sd / mean, starved };
}

describe('drawing other soldiers', () => {
  it(`at ${INTERP_DELAY * 1000} ms behind, a steady run looks steady and never runs dry`, () => {
    const interp = steadyRun('interp');
    const chase = steadyRun('chase');
    console.info(`speed wobble: chase ${(chase.wobble * 100).toFixed(1)}%, interpolation ${(interp.wobble * 100).toFixed(1)}%`);
    expect(interp.mean).toBeCloseTo(4.4, 1);
    expect(interp.starved).toBe(0);
    expect(interp.wobble).toBeLessThan(0.06);
    expect(interp.wobble).toBeLessThan(chase.wobble / 3); // the old chase of the newest snapshot
  });

  it('the clock settles on the average travel time, and jumps when the server’s clock does', () => {
    const clock = new ServerClock();
    for (let i = 0; i < 300; i++) {
      clock.sample(10 + i * TICK, i * TICK + 0.05 + (i % 2) * 0.02);
      clock.renderTime(i * TICK + 0.06); // a frame
    }
    expect(clock.renderTime(10) - 10).toBeCloseTo(10 - 0.06 - INTERP_DELAY, 2);
    clock.sample(0, 20); // a restarted server
    expect(clock.renderTime(20)).toBeCloseTo(-INTERP_DELAY, 6);
  });
});

describe('a player’s past positions (server)', () => {
  const rec = (h: PoseHistory, t: number, x: number, alive = true) =>
    h.record({ t, pos: [x, 0, 0], yaw: 0, lean: 0, pitch: -t / 10, crouching: false, alive });

  it('is found between records, and not while dead', () => {
    const h = new PoseHistory();
    rec(h, 1, 0);
    rec(h, 1.1, 1);
    rec(h, 1.2, 1, false);
    expect(h.at(1.05)!.pos[0]).toBeCloseTo(0.5, 6);
    expect(h.at(1.05)!.pitch).toBeCloseTo(-0.105, 6); // and where they looked, for the head's hinge
    expect(h.at(1.15)).toBeNull();
    expect(h.at(0.5)!.pos[0]).toBe(0); // before the first record: the first
  });

  it('keeps one record per tick (a respawn records again in the same tick)', () => {
    const h = new PoseHistory();
    rec(h, 1, 0);
    rec(h, 1, 5);
    expect(h.at(1)!.pos[0]).toBe(5);
  });
});

// ---- Lag compensation, through the server's public interface --------------------------------

class FakeSocket {
  readyState = 1;
  sent: ServerMsg[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
}

let game: Game;
const sockets = new Map<Player, FakeSocket>();
function join(name: string) {
  const ws = new FakeSocket();
  const p = game.addHuman(ws as unknown as WebSocket, name, null, null)!;
  sockets.set(p, ws);
  game.handleMessage(p, { t: 'deploy' }); // into the match: spawns on the next tick
  return p;
}
function place(p: Player, feet: Vec3) {
  p.body.pos = [...feet];
  p.body.vel = [0, 0, 0];
  p.yaw = 0;
  p.lean = 0;
  p.crouching = false;
  p.shieldUntil = 0;
}
const eye = (p: Player): Vec3 => [p.pos[0], p.pos[1] + EYE_HEIGHT, p.pos[2]];
const chest = (feet: Vec3): Vec3 => [feet[0], feet[1] + chestHeight(false), feet[2]];
const aim = (from: Vec3, to: Vec3) => normalize([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
const hits = (p: Player) => sockets.get(p)!.sent.filter((m): m is Extract<ServerMsg, { t: 'hit' }> => m.t === 'hit' && m.victim === p.id);

// In the open, west of the tall concrete wall at x = -14 (see server-game.test.ts)
const SHOOTER: Vec3 = [-15.5, 0, 0];
const runAt = (i: number): Vec3 => [-17.5 + 5 * i * TICK, 0, -5]; // running east at 5 m/s

describe('lag compensation', () => {
  let shooter: Player, target: Player;
  let past: { time: number; feet: Vec3 };

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    game = new Game([]);
    sockets.clear();
    shooter = join('Shooter');
    target = join('Runner');
    game.tick(TICK); // both spawn
    place(shooter, SHOOTER);
    for (let i = 0; i <= 15; i++) {
      place(target, runAt(i));
      game.tick(TICK);
      if (i === 6) past = { time: game.time, feet: runAt(6) }; // 0.3 s and 1.5 m back
    }
  });
  afterEach(() => vi.restoreAllMocks());

  const fireAt = (feet: Vec3, view?: number) =>
    game.handleMessage(shooter, { t: 'shoot', weapon: 'rifle', origin: eye(shooter), dir: aim(eye(shooter), chest(feet)), seq: shooter.spawnSeq, ...(view !== undefined ? { view } : {}) });

  it('the spots are in the open', () => {
    for (const i of [0, 6, 15]) expect(lineOfSight(eye(shooter), chest(runAt(i)), MAP_BOXES)).toBe(true);
  });

  it('a shot at where you saw the runner hits, and the hit lands on the body where it is now', () => {
    fireAt(past.feet, past.time);
    const [hit] = hits(target);
    expect(hit).toBeDefined();
    expect(Math.abs(hit.at[0] - target.pos[0])).toBeLessThan(0.5); // not 1.5 m back, where it was seen
  });

  it('without the view time, the same shot misses (the runner has moved on)', () => {
    fireAt(past.feet);
    expect(hits(target)).toHaveLength(0);
  });

  it(`no further back than ${MAX_UNLAG * 1000} ms`, () => {
    for (let i = 0; i < 30; i++) game.tick(TICK); // a second standing at the last spot
    fireAt(past.feet, past.time);
    expect(hits(target)).toHaveLength(0);
    fireAt(target.pos, past.time); // clamped to half a second ago: it was standing here then
    expect(hits(target)).toHaveLength(1);
  });

  it('a target that was dead at that moment is not hit there', () => {
    target.alive = false;
    target.respawnAt = game.time + 10; // dead for this tick, not respawned by it
    game.tick(TICK);
    target.alive = true; // back, as if respawned in place: the history says dead a tick ago
    fireAt(target.pos, game.time - TICK / 2); // between alive and dead
    expect(hits(target)).toHaveLength(0);
    fireAt(target.pos, game.time - 3 * TICK); // alive and here a moment before
    expect(hits(target)).toHaveLength(1);
  });

  it('every state message carries the server’s clock', () => {
    const states = sockets.get(shooter)!.sent.filter((m) => m.t === 'state') as Extract<ServerMsg, { t: 'state' }>[];
    expect(states.at(-1)!.time).toBeCloseTo(game.time, 3);
    expect(states.at(-1)!.time).toBeGreaterThan(states.at(-2)!.time);
  });
});
