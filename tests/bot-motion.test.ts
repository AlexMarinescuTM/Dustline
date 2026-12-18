import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { Bot, BOT_ACCEL, BOT_SPEED, BOT_TURN_ACCEL, SKILLS } from '../server/bot';
import { Game, type Player } from '../server/game';
import { angleDiff } from '../shared/math';

// Bots move as people do (server/bot.ts): their speed follows what they want over about a quarter
// of a second (step), and they ease into and out of turns (turnTowards), instead of starting,
// stopping and changing direction within one 33 ms tick and turning at one fixed speed.

const TICK = 1 / 30;

/** A bot that always wants to run along +x at full speed. */
class Runner extends Bot {
  want = BOT_SPEED;
  override update(me: Player) {
    me.body.vel[0] = this.want;
    me.body.vel[2] = 0;
  }
}
const fakeMe = () => ({ alive: true, yaw: 0, pitch: 0, body: { vel: [0, 0, 0] } }) as unknown as Player;
const playing = { phase: 'playing', time: 0 } as unknown as Game;
type Turner = { turnTowards(me: Player, yaw: number, pitch: number, dt: number): void };

describe('bot movement', () => {
  it('speeds up over about a quarter of a second, not in one tick, and slows down the same way', () => {
    const bot = new Runner('medium', 0);
    const me = fakeMe();
    bot.step(me, playing, TICK);
    expect(me.body.vel[0]).toBeLessThan(BOT_SPEED * 0.4);
    expect(me.body.vel[0]).toBeCloseTo(BOT_SPEED * (1 - Math.exp(-TICK * BOT_ACCEL)), 5);
    for (let i = 1; i < 9; i++) bot.step(me, playing, TICK); // 0.3 s
    expect(me.body.vel[0]).toBeGreaterThan(BOT_SPEED * 0.95);
    bot.want = 0;
    bot.step(me, playing, TICK);
    expect(me.body.vel[0]).toBeGreaterThan(BOT_SPEED * 0.6);
    for (let i = 1; i < 9; i++) bot.step(me, playing, TICK);
    expect(me.body.vel[0]).toBeLessThan(BOT_SPEED * 0.05);
  });

  it('stops at once when it dies, and starts from standing after a respawn', () => {
    const bot = new Runner('medium', 0);
    const me = fakeMe();
    for (let i = 0; i < 10; i++) bot.step(me, playing, TICK);
    (me as { alive: boolean }).alive = false;
    bot.step(me, playing, TICK);
    (me as { alive: boolean }).alive = true;
    bot.onSpawn();
    me.body.vel[0] = 0;
    bot.step(me, playing, TICK);
    expect(me.body.vel[0]).toBeLessThan(BOT_SPEED * 0.4);
  });
});

describe('bot turning', () => {
  for (const skill of ['easy', 'medium', 'hard'] as const) {
    it(`${skill}: eases into a turn and out of it, never past the aim, and is about as quick as before`, () => {
      const bot = new Bot(skill, 0) as unknown as Turner;
      const me = fakeMe();
      const target = Math.PI / 2;
      const rates: number[] = [];
      let ticks = 0;
      let last = 0;
      while (Math.abs(angleDiff(me.yaw, target)) > 1e-6 && ticks < 300) {
        bot.turnTowards(me, target, 0, TICK);
        rates.push((me.yaw - last) / TICK);
        last = me.yaw;
        expect(me.yaw).toBeLessThanOrEqual(target + 1e-9); // never past it
        ticks++;
      }
      const max = SKILLS[skill].turn;
      expect(rates[0]).toBeLessThanOrEqual(BOT_TURN_ACCEL * TICK + 1e-9); // eases in: no faster than one tick's worth...
      expect(rates[0]).toBeLessThan(max); // ...short of full speed
      expect(Math.max(...rates)).toBeLessThanOrEqual(max + 1e-9);
      expect(rates.at(-2)!).toBeLessThan(max - 0.2); // and out: slowing down over the last ticks
      expect(rates.at(-1)!).toBeLessThan(rates.at(-2)!);
      // A fixed-speed turn took target / max; easing in and out costs at most a tenth of a second more to aim
      let aimed = 0;
      while (Math.abs(angleDiff(rates.slice(0, aimed + 1).reduce((y, r) => y + r * TICK, 0), target)) > 0.07) aimed++;
      expect((aimed + 1) * TICK).toBeLessThan(target / max + 0.1);
    });
  }
});

describe('bots in a match', () => {
  it('hardly ever start, stop or change direction sharply within one tick (only when they bump into something)', () => {
    const game = new Game(['medium', 'hard', 'easy', 'medium']);
    const ws = { readyState: 1, send() {} };
    const watcher = game.addHuman(ws as unknown as WebSocket, 'Watcher', null, null)!;
    game.handleMessage(watcher, { t: 'deploy' }); // in the match, as before the join screen
    const prev = new Map<string, { x: number; z: number; vx: number; vz: number }>();
    let moving = 0, sharp = 0, ticks = 0;
    for (let i = 0; i < 30 * 40; i++) {
      game.tick(TICK);
      for (const p of game.players.values()) {
        if (!p.bot || !p.alive || game.phase !== 'playing') {
          prev.delete(p.id);
          continue;
        }
        const was = prev.get(p.id);
        const x = p.pos[0], z = p.pos[2];
        if (was) {
          const vx = (x - was.x) / TICK, vz = (z - was.z) / TICK;
          const s0 = Math.hypot(was.vx, was.vz), s1 = Math.hypot(vx, vz);
          if (s0 < 10 && s1 < 10) { // (not a respawn, and not the first tick seen)
            // A change of speed of 2.5 m/s in one tick (today's turning and stopping take several)
            if (Math.hypot(vx - was.vx, vz - was.vz) > 2.5) sharp++;
            if (s1 > 1) moving++;
            ticks++;
          }
          prev.set(p.id, { x, z, vx, vz });
        } else prev.set(p.id, { x, z, vx: NaN, vz: NaN }); // a speed from the next tick on
      }
    }
    expect(moving).toBeGreaterThan(500); // they did move about
    // Before, about 75 a minute for each bot (instant starts, stops and sharp turns). Now a few: a
    // turn right round at a sprint, or a bump into a wall
    const botMinutes = (ticks * TICK) / 60;
    expect(sharp / botMinutes).toBeLessThan(12);
  }, 30_000);
});
