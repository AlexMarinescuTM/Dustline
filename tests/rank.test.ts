import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assistXp, headshotXp, killXp, MAX_LEVEL, RANKS, rankFor, XP } from '../shared/rank';
import { addXp, loadProgress, onProgress, PROGRESS_KEY, resetProgress, setProgressStore } from '../src/game/progress';

// Ranks (shared/rank.ts): the XP rules the owner set, the Call of Duty 4 rank table, and where a
// total of XP stands; and your progress as kept in the browser (src/game/progress.ts).

describe('XP', () => {
  it('a kill: hard bots and humans 100, medium bots 50, easy bots nothing', () => {
    expect(killXp({ bot: true, skill: 'hard' })).toBe(100);
    expect(killXp({ bot: true, skill: 'medium' })).toBe(50);
    expect(killXp({ bot: true, skill: 'easy' })).toBe(0);
    expect(killXp({ bot: false })).toBe(100);
    expect(killXp({ bot: true })).toBe(XP.bot.medium); // a bot of unknown difficulty: the server's default
  });

  it('a headshot kill adds a bonus: hard bots 25, humans 20, medium bots 10; nothing on easy bots', () => {
    expect(headshotXp({ bot: true, skill: 'hard' })).toBe(25);
    expect(headshotXp({ bot: false })).toBe(20);
    expect(headshotXp({ bot: true, skill: 'medium' })).toBe(10);
    expect(headshotXp({ bot: true, skill: 'easy' })).toBe(0);
  });

  it('an assist: 10, on anyone whose kill counts', () => {
    expect(assistXp({ bot: false })).toBe(10);
    expect(assistXp({ bot: true, skill: 'hard' })).toBe(10);
    expect(assistXp({ bot: true, skill: 'medium' })).toBe(10);
    expect(assistXp({ bot: true, skill: 'easy' })).toBe(0);
  });
});

describe('the rank table', () => {
  it('has 55 levels, numbered in order, the first at 0 XP, each further up than the last', () => {
    expect(MAX_LEVEL).toBe(55);
    RANKS.forEach((r, i) => {
      expect(r.level).toBe(i + 1);
      expect(r.name.trim()).not.toBe('');
      if (i > 0) expect(r.xp).toBeGreaterThan(RANKS[i - 1].xp);
    });
    expect(RANKS[0].xp).toBe(0);
  });

  it('puts a total of XP at the level it has reached, with what is left to the next', () => {
    for (let i = 1; i < RANKS.length; i++) {
      const r = RANKS[i], prev = RANKS[i - 1];
      expect(rankFor(r.xp)).toMatchObject({ level: r.level, name: r.name, xpIntoLevel: 0 });
      expect(rankFor(r.xp - 1)).toMatchObject({ level: prev.level, xpIntoLevel: r.xp - 1 - prev.xp, xpForNext: r.xp - prev.xp, nextName: r.name });
    }
  });

  it('stops at the top rank, and counts nonsense as 0', () => {
    const top = RANKS[RANKS.length - 1];
    expect(rankFor(top.xp + 1e6)).toMatchObject({ level: MAX_LEVEL, xpForNext: null, nextName: null });
    for (const bad of [-50, Number.NaN, Number.POSITIVE_INFINITY]) expect(rankFor(bad)).toMatchObject({ level: 1, xp: 0 });
  });
});

describe('your progress', () => {
  let kept: Map<string, string>;
  beforeEach(() => {
    kept = new Map();
    setProgressStore({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) });
  });
  afterEach(() => setProgressStore(null));

  it('starts at the first rank, adds XP and keeps it', () => {
    expect(loadProgress()).toEqual({ xp: 0 });
    addXp(50);
    addXp(10);
    expect(loadProgress()).toEqual({ xp: 60 });
    expect(JSON.parse(kept.get(PROGRESS_KEY)!)).toEqual({ xp: 60 });
  });

  it('says when XP brings a promotion', () => {
    const second = RANKS[1];
    addXp(second.xp - 1);
    const gain = addXp(1);
    expect(gain.rankedUp).toBe(true);
    expect(gain.after).toMatchObject({ level: 2, name: second.name });
    expect(addXp(0).rankedUp).toBe(false);
  });

  it('never goes past the top rank, nor takes away XP', () => {
    const top = RANKS[RANKS.length - 1].xp;
    addXp(top + 5000);
    expect(loadProgress().xp).toBe(top);
    addXp(-100);
    expect(loadProgress().xp).toBe(top);
  });

  it('reads a damaged record as 0 XP', () => {
    kept.set(PROGRESS_KEY, '{not json');
    expect(loadProgress()).toEqual({ xp: 0 });
    kept.set(PROGRESS_KEY, JSON.stringify({ xp: 'lots' }));
    expect(loadProgress()).toEqual({ xp: 0 });
  });

  it('can be reset, and tells whoever listens about every change', () => {
    const seen: number[] = [];
    const stop = onProgress((p) => seen.push(p.xp));
    addXp(100);
    resetProgress();
    stop();
    addXp(10);
    expect(seen).toEqual([100, 0]);
    expect(kept.has(PROGRESS_KEY)).toBe(true); // the last 10, after it stopped listening
    expect(loadProgress()).toEqual({ xp: 10 });
  });
});

describe('the insignia', () => {
  it('draws one for every level, named after its rank, the same for each level of a grade', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { RankInsignia } = await import('../src/components/RankInsignia');
    const drawn = new Map<string, string>();
    for (const r of RANKS) {
      const svg = renderToStaticMarkup(createElement(RankInsignia, { level: r.level, size: 40 }));
      expect(svg).toMatch(/^<svg [^>]*height="40"/);
      expect(svg).toContain(`aria-label="${r.name}"`);
      expect(svg).toMatch(/<(path|rect|polygon|circle)/);
      const shape = svg.replace(/aria-label="[^"]*"/, '');
      if (drawn.has(r.insignia)) expect(shape).toBe(drawn.get(r.insignia));
      drawn.set(r.insignia, shape);
    }
    expect(new Set(drawn.values()).size).toBe(drawn.size); // each grade its own
  });
});
