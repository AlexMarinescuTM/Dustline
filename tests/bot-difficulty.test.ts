import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { Bot, MEDIUM_AIM, SKILLS, TACTICAL_STRENGTH } from '../server/bot';
import { BotBrain } from '../server/brain';
import { Game, Player } from '../server/game';
import { TacticalBot } from '../server/tacticalBot';
import { EYE_HEIGHT, WEAPONS, WEAPON_SWITCH_TIME, reloadPlan, type WeaponId } from '../shared/constants';

type Skill = 'medium' | 'hard';
const TICK = 1 / 30;

/** Exposes the shared weapon/aim helpers without replacing tactical decisions. */
class Probe extends TacticalBot {
  get state() {
    return { weapon: this.weapon, reloading: this.reloading, switchUntil: this.switchUntil,
      reloadUntil: this.reloadUntil, nextThink: this.nextThink, reactAt: this.reactAt,
      yawError: this.aimErrYaw, pitchError: this.aimErrPitch, targetId: this.targetId, path: this.path };
  }
  load(primary: number, pistol = 15) {
    this.mags[this.primary] = primary;
    this.mags.pistol = pistol;
  }
  reload(now: number) { this.startReload(now); }
  acquire(now: number) { this.newTarget(now); }
  shoot(me: Player, game: Game, weapon: WeaponId, moving: boolean, crouching: boolean) {
    this.weapon = weapon;
    this.reactAt = this.nextShot = this.steadyAt = 0;
    this.aimErrYaw = this.aimErrPitch = 0;
    this.burstLeft = 8;
    me.body.vel = moving ? [1, 0, 0] : [0, 0, 0];
    me.yaw = me.pitch = 0;
    me.crouching = crouching;
    this.aimAndShoot(me, game, [0, EYE_HEIGHT, 0], [0, EYE_HEIGHT, -10], TICK, 10);
  }
  track(me: Player, game: Game, dt: number) {
    this.nextShot = Infinity;
    this.aimAndShoot(me, game, [0, EYE_HEIGHT, 0], [0, EYE_HEIGHT, -10], dt, 0);
  }
}

function scenario(skill: Skill, slot = 0) {
  const brain = new BotBrain();
  vi.spyOn(brain, 'pickStyle').mockReturnValue(0);
  const bot = new Probe(skill, slot, brain);
  bot.onSpawn();
  const me = new Player('Bot', 0, null, bot);
  me.alive = true;
  me.primary = bot.primary;
  me.body.pos = [-15.5, 0, -5];
  me.yaw = Math.PI;
  const target = new Player('Target', 1, null, null);
  target.alive = true;
  target.body.pos = [-15.5, 0, 0];
  const game = new Game([], brain);
  game.players.set(me.id, me);
  game.players.set(target.id, target);
  return { brain, bot, me, target, game };
}

beforeEach(() => {
  vi.spyOn(Math, 'random').mockReturnValue(0.75);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('difficulty assignment', () => {
  it.each(['medium', 'hard'] as const)('%s uses the shared tactical controller and all four primaries in a real lobby', (skill) => {
    const game = new Game(Array(8).fill(skill));
    game.addHuman({ readyState: 1, send() {} } as unknown as WebSocket, 'Host', null, null);
    const bots = [...game.players.values()].filter((p) => p.bot);
    expect(bots).toHaveLength(8);
    expect(bots.map((p) => p.primary)).toEqual(['mp5', 'sniper', 'rifle', 'shotgun', 'mp5', 'sniper', 'rifle', 'shotgun']);
    for (const p of bots) {
      expect(p.bot).toBeInstanceOf(TacticalBot);
      expect(p.bot!.skill).toBe(skill);
    }
  });

  it('keeps Easy on the simple controller with a rifle', () => {
    const game = new Game(['easy']);
    game.addHuman({ readyState: 1, send() {} } as unknown as WebSocket, 'Host', null, null);
    const bot = [...game.players.values()].find((p) => p.bot)!;
    expect(bot.bot).toBeInstanceOf(Bot);
    expect(bot.bot).not.toBeInstanceOf(TacticalBot);
    expect(bot.primary).toBe('rifle');
  });
});

describe('Medium aiming at 85% of Hard proficiency', () => {
  it.each(['rifle', 'pistol', 'sniper', 'mp5', 'shotgun'] as const)('scales actual %s shot error, including movement and crouching', (weapon) => {
    for (const moving of [false, true]) for (const crouching of [false, true]) {
      const cone = (skill: Skill) => {
        const { bot, me, game } = scenario(skill);
        const fire = vi.spyOn(game, 'fire').mockImplementation(() => {});
        bot.shoot(me, game, weapon, moving, crouching);
        expect(fire).toHaveBeenCalledOnce();
        const dir = fire.mock.calls[0][2];
        // Remove the shared random radial sample to recover the angular cone from the shot.
        return Math.atan(Math.hypot(dir[0], dir[1]) / -dir[2] / Math.sqrt(0.75));
      };
      expect(cone('hard') / cone('medium')).toBeCloseTo(0.85, 10);
    }
  });

  it('separates initial aim error, settling and turning from tactical reaction time', () => {
    const medium = scenario('medium'), hard = scenario('hard');
    for (const s of [medium, hard]) s.bot.acquire(0);
    expect(hard.bot.state.yawError / medium.bot.state.yawError).toBeCloseTo(0.85, 10);
    expect(hard.bot.state.pitchError / medium.bot.state.pitchError).toBeCloseTo(0.85, 10);
    expect(hard.bot.state.reactAt / medium.bot.state.reactAt).toBeCloseTo(0.625, 10);
    const settle = (s: ReturnType<typeof scenario>) => {
      const before = s.bot.state.yawError;
      s.bot.track(s.me, s.game, 0.1);
      return -Math.log(s.bot.state.yawError / before) / 0.1;
    };
    expect(settle(medium) / settle(hard)).toBeCloseTo(0.85, 10);
    expect(SKILLS.medium.turn / SKILLS.hard.turn).toBeCloseTo(0.85, 10);
    expect(MEDIUM_AIM).toBe(0.85);
  });

  it('keeps the same 85% aim ratio when both bots are already watching the target', () => {
    const medium = scenario('medium'), hard = scenario('hard');
    for (const s of [medium, hard]) s.bot.update(s.me, s.game, 0);
    expect(hard.bot.state.yawError / medium.bot.state.yawError).toBeCloseTo(0.85, 10);
    expect(medium.bot.state.reactAt).toBeGreaterThan(hard.bot.state.reactAt);
  });
});

describe('Medium tactical strength', () => {
  it('gives wounded targets less priority than Hard does', () => {
    for (const skill of ['medium', 'hard'] as const) {
      const s = scenario(skill);
      const wounded = new Player('Wounded', 2, null, null);
      wounded.alive = true;
      wounded.hp = 20;
      wounded.body.pos = [-15.5, 0, 8]; // 13 m away, versus a healthy target at 5 m
      s.game.players.set(wounded.id, wounded);
      s.bot.update(s.me, s.game, TICK);
      expect(s.bot.state.targetId).toBe(skill === 'hard' ? wounded.id : s.target.id);
    }
  });

  it('thinks at 62.5% of Hard frequency while using the same weapon burst cadence', () => {
    const medium = scenario('medium'), hard = scenario('hard');
    for (const s of [medium, hard]) s.bot.update(s.me, s.game, TICK);
    expect(hard.bot.state.nextThink / medium.bot.state.nextThink).toBeCloseTo(0.625, 10);
    expect(TACTICAL_STRENGTH.medium).toBe(0.625);
    expect(SKILLS.medium.burst).toEqual(SKILLS.hard.burst);
    expect(SKILLS.medium.pause).toEqual(SKILLS.hard.pause);
  });

  it('cannot hear the distant shot that Hard follows', () => {
    const follows = (skill: Skill) => {
      const s = scenario(skill);
      s.me.yaw = 0; // the shot is behind the bot, outside its field of view
      s.target.body.pos = [-15.5, 0, 25]; // 30 m: Hard hears it, Medium does not
      s.game.noises.push({ id: s.target.id, pos: [...s.target.pos], time: 0, seq: 1 });
      const search = vi.spyOn(s.brain, 'hotCells');
      s.bot.update(s.me, s.game, TICK);
      return search.mock.calls.length === 0; // a fresh contact takes priority over map search
    };
    expect(follows('hard')).toBe(true);
    expect(follows('medium')).toBe(false);
  });

  it('forgets a contact after 7.5 seconds while Hard can follow it for 12', () => {
    const follows = (skill: Skill, age: number) => {
      const s = scenario(skill);
      s.me.yaw = 0;
      s.target.body.pos = [-15.5, 0, 25];
      s.bot.onHurt(s.target, 0, 1);
      s.game.time = age;
      const search = vi.spyOn(s.brain, 'hotCells');
      s.bot.update(s.me, s.game, TICK);
      return search.mock.calls.length === 0;
    };
    expect(follows('medium', 7)).toBe(true);
    expect(follows('medium', 8)).toBe(false);
    expect(follows('hard', 8)).toBe(true);
    expect(follows('hard', 13)).toBe(false);
  });

  it('does not feed Medium handicaps into Hard style learning', () => {
    for (const skill of ['medium', 'hard'] as const) {
      const s = scenario(skill);
      const report = vi.spyOn(s.brain, 'reportLife');
      s.bot.onDealt(s.target, 100, true);
      s.bot.onDeath(s.target, 1);
      s.bot.onRemove(); // a life must not be reported twice
      expect(report).toHaveBeenCalledTimes(skill === 'hard' ? 1 : 0);
    }
  });
});

describe.each(['medium', 'hard'] as const)('%s weapon handling', (skill) => {
  it.each([0, 1, 2, 3])('draws the pistol when primary slot %i runs dry and respects the switch delay', (slot) => {
    const s = scenario(skill, slot);
    s.bot.load(0);
    const fire = vi.spyOn(s.game, 'fire').mockImplementation(() => {});
    s.bot.update(s.me, s.game, TICK);
    expect(s.bot.state.weapon).toBe('pistol');
    expect(s.bot.state.switchUntil).toBeCloseTo(WEAPON_SWITCH_TIME, 10);
    expect(s.bot.state.reloading).toBeNull();
    s.game.time = WEAPON_SWITCH_TIME / 2;
    s.bot.update(s.me, s.game, TICK);
    expect(fire).not.toHaveBeenCalled();
  });

  it('uses the pistol for a close finish when the last MP5 round cannot kill', () => {
    const s = scenario(skill);
    s.bot.load(1);
    s.target.hp = 40;
    s.bot.update(s.me, s.game, TICK);
    expect(s.bot.state.weapon).toBe('pistol');
    expect(s.bot.state.reloading).toBeNull();
  });

  it('switches from the sniper at close range and switches back beyond 14 m', () => {
    const s = scenario(skill, 1);
    s.bot.update(s.me, s.game, TICK);
    expect(s.bot.state.weapon).toBe('pistol');
    s.target.body.pos = [-15.5, 0, 11];
    s.game.time = 1;
    s.bot.update(s.me, s.game, TICK);
    expect(s.bot.state.weapon).toBe('sniper');
  });

  it.each([0, 1, 2, 3])('tops up primary slot %i during a quiet moment using its own reload plan', (slot) => {
    const s = scenario(skill, slot);
    s.game.players.delete(s.target.id);
    s.bot.load(1);
    s.bot.update(s.me, s.game, TICK);
    expect(s.bot.state.reloading).toBe(s.bot.primary);
    expect(s.bot.state.reloadUntil).toBeCloseTo(reloadPlan(WEAPONS[s.bot.primary], 1).time + 0.2, 10);
  });

  it('seeks nearby cover while reloading under threat', () => {
    const s = scenario(skill);
    s.bot.load(0, 0);
    s.bot.reload(0);
    s.bot.update(s.me, s.game, TICK);
    expect(s.bot.state.reloading).toBe(s.bot.primary);
    expect(s.bot.state.path.length).toBeGreaterThan(0);
    expect(Math.hypot(s.me.body.vel[0], s.me.body.vel[2])).toBeGreaterThan(0);
  });
});
