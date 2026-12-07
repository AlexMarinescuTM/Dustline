// Shared memory for Hard bots: what they learn about the map, the players and their own
// fighting styles. One brain serves every Hard bot on the server. It is saved to a file
// between server runs (BOT_BRAIN in server/index.ts), so Hard bots keep improving.
//
// What it learns:
// - traffic: where players tend to be (sampled twice a second).
// - won / lost: where fights are won and lost (the killer's and the victim's spot).
// - for each human, by name: where they tend to be, where they stood when they killed a
//   Hard bot, and how often they win against Hard bots.
// - styles: a few sets of tactics (engage range, when to back off, flanking, holding angles,
//   aggression, how high to aim). Each life a Hard bot plays one style and reports how it went. The best styles
//   are played more often, and every so often the worst is replaced by a variation of the best.
// Old observations fade a little after every match, so the bots follow changing habits.
import fs from 'node:fs';
import path from 'node:path';
import { ARENA } from '../shared/map';
import type { Vec3 } from '../shared/math';

/** What the brain needs to know about a player. */
export interface Actor {
  name: string;
  pos: Vec3;
  alive: boolean;
  bot: { skill: string } | null;
}

const CELL = 4; // metres per heat-map cell
export const GRID = Math.ceil((ARENA * 2) / CELL);
const CELLS = GRID * GRID;
const VERSION = 1;
const MAX_OPPONENTS = 64;
/** After every match, old observations are multiplied by this (half-life about 10 matches). */
const DECAY = 0.93;
// One life says little about a style (the reward is very noisy), so styles are judged slowly
// and only a clearly worse one is replaced: trying new styles costs fights.
const EVOLVE_EVERY = 60; // reported lives between replacing the worst style
const MIN_LIVES = 30; // a style needs this many lives before it can be judged
const CLEARLY_WORSE = 0.25; // replaced only if its score is this far below the best's
/**
 * A style's starting score (0 for the first styles, the parent's for a variation) counts as
 * this many lives, so one unlucky life can't sink a new style before it has been tried properly.
 */
const PRIOR_LIVES = 8;
const EXPLORE = 0.5; // how much little-tried styles are favoured (UCB1)

export function cellOf(x: number, z: number): number {
  const i = Math.min(GRID - 1, Math.max(0, Math.floor((x + ARENA) / CELL)));
  const j = Math.min(GRID - 1, Math.max(0, Math.floor((z + ARENA) / CELL)));
  return j * GRID + i;
}

export function cellCentre(c: number): Vec3 {
  return [-ARENA + ((c % GRID) + 0.5) * CELL, 0, -ARENA + (Math.floor(c / GRID) + 0.5) * CELL];
}

interface Opponent {
  presence: number[]; // where this player tends to be
  killedFrom: number[]; // where they stood when they killed a Hard bot
  won: number; // fights won against Hard bots
  lost: number;
  seen: number; // Date.now() of the last update, to forget names nobody uses any more
}

export interface StyleParams {
  engageRange: number; // preferred fighting distance (m)
  retreatHp: number; // backs off to cover below this much health
  flankChance: number; // 0..1: how often it comes in from the side instead of head-on
  holdTime: number; // seconds it holds an angle at a likely spot before moving on
  aggression: number; // 0..1: low = backs off when outnumbered
  aimHeight: number; // metres above the feet it aims at: chest (~1.2) up to the head (~1.6)
}

export interface Style extends StyleParams {
  score: number; // average reward per life (recent lives count most)
  lives: number;
}

const RANGES: Record<keyof StyleParams, [number, number]> = {
  engageRange: [6, 30],
  retreatHp: [0, 70],
  flankChance: [0, 1],
  holdTime: [0, 6],
  aggression: [0, 1],
  aimHeight: [1.1, 1.6],
};
const KEYS = Object.keys(RANGES) as (keyof StyleParams)[];

/** The starting styles: from "charge straight in" (like the old Hard bot) to "hold angles". */
const SEEDS: StyleParams[] = [
  { engageRange: 16, retreatHp: 0, flankChance: 0, holdTime: 0, aggression: 1, aimHeight: 1.25 },
  { engageRange: 12, retreatHp: 35, flankChance: 0.5, holdTime: 2, aggression: 0.6, aimHeight: 1.35 },
  { engageRange: 22, retreatHp: 45, flankChance: 0.3, holdTime: 4, aggression: 0.3, aimHeight: 1.45 },
  { engageRange: 9, retreatHp: 25, flankChance: 0.8, holdTime: 1, aggression: 0.8, aimHeight: 1.2 },
  { engageRange: 26, retreatHp: 55, flankChance: 0.2, holdTime: 5, aggression: 0.2, aimHeight: 1.4 },
  { engageRange: 14, retreatHp: 40, flankChance: 0.6, holdTime: 3, aggression: 0.5, aimHeight: 1.3 },
];

const zeros = () => new Array<number>(CELLS).fill(0);
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const clampTo = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5; // roughly N(0, 1)

export class BotBrain {
  traffic = zeros();
  won = zeros();
  lost = zeros();
  opponents = new Map<string, Opponent>();
  styles: Style[] = SEEDS.map((s) => ({ ...s, score: 0, lives: 0 }));
  /** Finished matches this brain has learned from. */
  matches = 0;
  private livesSinceEvolve = 0;

  /** `file`: where to save; null keeps everything in memory only. */
  constructor(readonly file: string | null = null) {}

  // ---- Observing --------------------------------------------------------------------
  /** Called twice a second with every player. */
  observe(players: Iterable<Actor>) {
    for (const p of players) {
      if (!p.alive) continue;
      const c = cellOf(p.pos[0], p.pos[2]);
      this.traffic[c]++;
      if (!p.bot) this.opponent(p.name).presence[c]++;
    }
  }

  onKill(killer: Actor, victim: Actor) {
    if (killer === victim) return;
    const kc = cellOf(killer.pos[0], killer.pos[2]);
    this.won[kc]++;
    this.lost[cellOf(victim.pos[0], victim.pos[2])]++;
    if (victim.bot?.skill === 'hard' && !killer.bot) {
      const o = this.opponent(killer.name);
      o.won++;
      o.killedFrom[kc]++;
    }
    if (killer.bot?.skill === 'hard' && !victim.bot) this.opponent(victim.name).lost++;
  }

  private opponent(name: string): Opponent {
    let o = this.opponents.get(name);
    if (!o) {
      if (this.opponents.size >= MAX_OPPONENTS) {
        // Forget whoever hasn't played for the longest time
        let oldest: string | null = null;
        for (const [n, v] of this.opponents) if (oldest === null || v.seen < this.opponents.get(oldest)!.seen) oldest = n;
        if (oldest !== null) this.opponents.delete(oldest);
      }
      o = { presence: zeros(), killedFrom: zeros(), won: 0, lost: 0, seen: Date.now() };
      this.opponents.set(name, o);
    }
    o.seen = Date.now();
    return o;
  }

  // ---- What the bots ask ------------------------------------------------------------
  /**
   * Extra path cost (>= 0) for walking through (x, z): high where fighters keep losing.
   * An arrow function so it can be handed to findPath directly.
   */
  danger = (x: number, z: number): number => {
    const c = cellOf(x, z);
    const w = this.won[c], l = this.lost[c];
    return l > w ? (3 * (l - w)) / (w + l + 4) : 0;
  };

  /** How strong this human is against Hard bots: 0..1, 0.5 when unknown. */
  respect(name: string): number {
    const o = this.opponents.get(name);
    return o ? (o.won + 1) / (o.won + o.lost + 2) : 0.5;
  }

  /**
   * Where to look for someone: the `k` cells where `name` (a human's learned haunts) or anyone
   * (the places everyone passes through) is most likely to be, with weights. Skips `avoid`
   * cells (recently searched). Empty until the brain has seen enough.
   */
  hotCells(name: string | null, avoid: Set<number>, k: number): { cell: number; at: Vec3; w: number }[] {
    const opp = name ? this.opponents.get(name) : undefined;
    const pres = opp && sum(opp.presence) > 20 ? opp.presence : null;
    const pt = pres ? sum(pres) : 0;
    const tt = sum(this.traffic);
    if (!pres && tt < 20) return [];
    const scored: { cell: number; at: Vec3; w: number }[] = [];
    for (let c = 0; c < CELLS; c++) {
      if (avoid.has(c)) continue;
      const w = (pres ? (2 * pres[c]) / pt : 0) + (tt ? this.traffic[c] / tt : 0);
      if (w > 0) scored.push({ cell: c, at: cellCentre(c), w });
    }
    scored.sort((a, b) => b.w - a.w);
    return scored.slice(0, k);
  }

  /**
   * Where `name` most likely is within `maxDist` of `from`, from their learned habits.
   * Null if this player isn't known well enough. Used to pre-aim while hunting them.
   */
  likelySpot(name: string, from: Vec3, maxDist: number): Vec3 | null {
    const o = this.opponents.get(name);
    if (!o) return null;
    const total = sum(o.presence);
    if (total < 20) return null;
    let best = -1, bestV = 0.03; // at least 3% of their time
    for (let c = 0; c < CELLS; c++) {
      const v = o.presence[c] / total;
      if (v <= bestV) continue;
      const cc = cellCentre(c);
      if (Math.hypot(cc[0] - from[0], cc[2] - from[2]) > maxDist) continue;
      bestV = v;
      best = c;
    }
    return best < 0 ? null : cellCentre(best);
  }

  /**
   * A spot 8–30 m away worth watching: where fights are won from (enemies like to stand
   * there), where `name` killed Hard bots from, and busy places. Null if nothing stands out.
   */
  watchSpot(from: Vec3, name: string | null): Vec3 | null {
    const opp = name ? this.opponents.get(name) : undefined;
    const tw = sum(this.won) || 1;
    const tt = sum(this.traffic) || 1;
    const tk = opp ? sum(opp.killedFrom) || 1 : 1;
    let best = -1, bestV = 0.02;
    for (let c = 0; c < CELLS; c++) {
      const cc = cellCentre(c);
      const d = Math.hypot(cc[0] - from[0], cc[2] - from[2]);
      if (d < 8 || d > 30) continue;
      const v = this.won[c] / tw + (0.5 * this.traffic[c]) / tt + (opp ? opp.killedFrom[c] / tk : 0);
      if (v > bestV) {
        bestV = v;
        best = c;
      }
    }
    return best < 0 ? null : cellCentre(best);
  }

  // ---- Styles -----------------------------------------------------------------------
  /** A style for a new life: the best by score, with a bonus for little-tried ones (UCB1). */
  pickStyle(): number {
    const total = this.styles.reduce((s, x) => s + x.lives, 0) + 1;
    let best = 0, bestV = -Infinity;
    this.styles.forEach((s, i) => {
      const v = s.score + EXPLORE * Math.sqrt(Math.log(total + 1) / (s.lives + 1));
      if (v > bestV) {
        bestV = v;
        best = i;
      }
    });
    return best;
  }

  /** How one life went: kills + damage dealt / 100 − damage taken / 100 − 1 if it died. */
  reportLife(s: Style, reward: number) {
    // A style replaced by evolve() during that life: its result belongs to no current style
    if (!this.styles.includes(s) || !Number.isFinite(reward)) return;
    s.lives++;
    // An average (with the starting score as PRIOR_LIVES lives), then a moving average over
    // roughly the last 50 lives
    s.score += (reward - s.score) / Math.min(s.lives + PRIOR_LIVES, 50);
    if (++this.livesSinceEvolve >= EVOLVE_EVERY) {
      this.livesSinceEvolve = 0;
      this.evolve();
    }
  }

  /** The style with the best score among those tried enough (for logs and tests). */
  bestStyle(): Style {
    const judged = this.styles.filter((s) => s.lives >= MIN_LIVES);
    return (judged.length ? judged : this.styles).reduce((a, b) => (b.score > a.score ? b : a));
  }

  /** Replaces the worst well-tried style with a variation of the best one. */
  private evolve() {
    const judged = this.styles.filter((s) => s.lives >= MIN_LIVES).sort((a, b) => a.score - b.score);
    if (judged.length < 2) return;
    const worst = judged[0], best = judged[judged.length - 1];
    if (best.score - worst.score < CLEARLY_WORSE) return;
    const child = { score: best.score, lives: 0 } as Style; // starts out as good as its parent
    for (const k of KEYS) {
      const r = RANGES[k];
      child[k] = clampTo(best[k] + gauss() * 0.15 * (r[1] - r[0]), r);
    }
    this.styles[this.styles.indexOf(worst)] = child;
  }

  // ---- Match end and saving ---------------------------------------------------------
  endMatch() {
    const fade = (a: number[]) => {
      for (let i = 0; i < a.length; i++) a[i] *= DECAY;
    };
    fade(this.traffic);
    fade(this.won);
    fade(this.lost);
    for (const o of this.opponents.values()) {
      fade(o.presence);
      fade(o.killedFrom);
      o.won *= DECAY;
      o.lost *= DECAY;
    }
    this.matches++;
    this.save();
  }

  toJSON() {
    const r = (a: number[]) => a.map(round);
    return {
      version: VERSION,
      matches: this.matches,
      traffic: r(this.traffic),
      won: r(this.won),
      lost: r(this.lost),
      opponents: [...this.opponents].map(([name, o]) => [
        name,
        { presence: r(o.presence), killedFrom: r(o.killedFrom), won: round(o.won), lost: round(o.lost), seen: o.seen },
      ]),
      styles: this.styles.map((s) => {
        const out: Record<string, number> = { score: round(s.score), lives: s.lives };
        for (const k of KEYS) out[k] = round(s[k]);
        return out;
      }),
    };
  }

  /** Writes the brain to its file (via a temporary file, so a crash can't leave half a file). */
  save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.toJSON()));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.warn(`[brain] could not save ${this.file}: ${(err as Error).message}`);
    }
  }

  /** Loads a saved brain. A missing file starts fresh; an unreadable one starts fresh with a warning. */
  static load(file: string | null): BotBrain {
    const brain = new BotBrain(file);
    if (!file || !fs.existsSync(file)) return brain;
    try {
      brain.restore(JSON.parse(fs.readFileSync(file, 'utf8')));
      return brain;
    } catch (err) {
      console.warn(`[brain] could not read ${file} (${(err as Error).message}); Hard bots start from scratch`);
      return new BotBrain(file);
    }
  }

  /** Fills this brain from saved data, checking every field. Throws on anything malformed. */
  restore(d: unknown) {
    const data = d as Record<string, unknown>;
    if (!data || typeof data !== 'object' || data.version !== VERSION) throw new Error('unknown format');
    const grid = (v: unknown, what: string): number[] => {
      if (!Array.isArray(v) || v.length !== CELLS || !v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0)) {
        throw new Error(`bad ${what}`);
      }
      return [...v];
    };
    const num = (v: unknown, what: string): number => {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`bad ${what}`);
      return v;
    };
    this.traffic = grid(data.traffic, 'traffic');
    this.won = grid(data.won, 'won');
    this.lost = grid(data.lost, 'lost');
    this.matches = Math.max(0, Math.floor(num(data.matches, 'matches')));
    this.opponents = new Map();
    if (!Array.isArray(data.opponents)) throw new Error('bad opponents');
    for (const entry of data.opponents.slice(0, MAX_OPPONENTS)) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !entry[1] || typeof entry[1] !== 'object') throw new Error('bad opponent');
      const o = entry[1] as Record<string, unknown>;
      this.opponents.set(entry[0].slice(0, 16), {
        presence: grid(o.presence, 'presence'),
        killedFrom: grid(o.killedFrom, 'killedFrom'),
        won: Math.max(0, num(o.won, 'won')),
        lost: Math.max(0, num(o.lost, 'lost')),
        seen: num(o.seen, 'seen'),
      });
    }
    if (!Array.isArray(data.styles) || data.styles.length < 1 || data.styles.length > 12) throw new Error('bad styles');
    this.styles = data.styles.map((v) => {
      const s = v as Record<string, unknown>;
      const style = { score: num(s.score, 'score'), lives: Math.max(0, Math.floor(num(s.lives, 'lives'))) } as Style;
      for (const k of KEYS) style[k] = clampTo(num(s[k], k), RANGES[k]);
      return style;
    });
  }
}
