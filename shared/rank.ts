// Ranks, in the manner of Call of Duty 4: Modern Warfare's multiplayer: 55 levels, each reached at a
// total of XP (RANKS). XP comes from kills, by how hard the one killed was, and from assists (XP).
// The server works out who earned what (server/game.ts); each player's total is kept in their own
// browser (src/game/progress.ts). No unlockables yet.
import type { BotSkill } from './constants';

export interface RankDef {
  /** 1 .. MAX_LEVEL */
  level: number;
  name: string;
  /** The total XP that reaches this level (0 for the first). */
  xp: number;
  /** The insignia worn at this level (RankInsignia draws it). */
  insignia: Insignia;
}

/**
 * The insignia, as the owner's table pairs them with the ranks: US Marine Corps enlisted grades
 * (E1 .. E9: chevrons, rockers, crossed rifles, a bursting bomb), then US Army officers' (OF1 .. OF6:
 * bars, oak leaves, an eagle) and general officers' stars (OF7 .. OF11: one to five).
 */
export const INSIGNIA = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E9', 'OF1', 'OF2', 'OF3', 'OF4', 'OF5', 'OF6', 'OF7', 'OF8', 'OF9', 'OF10', 'OF11'] as const;
export type Insignia = (typeof INSIGNIA)[number];

/**
 * The levels, as Call of Duty 4's rank table has them
 * (https://callofduty.fandom.com/wiki/Ranks/Call_of_Duty_4:_Modern_Warfare), from the owner's copy of
 * it (the Sheet "CoD4 Modern Warfare ranks and EP", 2026-12-19): each rank's name, the total XP that
 * reaches it, and its insignia.
 */
export const RANKS: readonly RankDef[] = [
  { level: 1, name: 'Private First Class', xp: 0, insignia: 'E1' },
  { level: 2, name: 'Private First Class I', xp: 30, insignia: 'E1' },
  { level: 3, name: 'Private First Class II', xp: 120, insignia: 'E1' },
  { level: 4, name: 'Lance Corporal', xp: 270, insignia: 'E2' },
  { level: 5, name: 'Lance Corporal I', xp: 480, insignia: 'E2' },
  { level: 6, name: 'Lance Corporal II', xp: 750, insignia: 'E2' },
  { level: 7, name: 'Corporal', xp: 1080, insignia: 'E3' },
  { level: 8, name: 'Corporal I', xp: 1470, insignia: 'E3' },
  { level: 9, name: 'Corporal II', xp: 1920, insignia: 'E3' },
  { level: 10, name: 'Sergeant', xp: 2430, insignia: 'E4' },
  { level: 11, name: 'Sergeant I', xp: 3000, insignia: 'E4' },
  { level: 12, name: 'Sergeant II', xp: 3650, insignia: 'E4' },
  { level: 13, name: 'Staff Sergeant', xp: 4380, insignia: 'E5' },
  { level: 14, name: 'Staff Sergeant I', xp: 5190, insignia: 'E5' },
  { level: 15, name: 'Staff Sergeant II', xp: 6080, insignia: 'E5' },
  { level: 16, name: 'Gunnery Sergeant', xp: 7050, insignia: 'E6' },
  { level: 17, name: 'Gunnery Sergeant I', xp: 8100, insignia: 'E6' },
  { level: 18, name: 'Gunnery Sergeant II', xp: 9230, insignia: 'E6' },
  { level: 19, name: 'Master Sergeant', xp: 10440, insignia: 'E7' },
  { level: 20, name: 'Master Sergeant I', xp: 11730, insignia: 'E7' },
  { level: 21, name: 'Master Sergeant II', xp: 13100, insignia: 'E7' },
  { level: 22, name: 'Master Gunnery Sergeant', xp: 14550, insignia: 'E9' },
  { level: 23, name: 'Master Gunnery Sergeant I', xp: 16080, insignia: 'E9' },
  { level: 24, name: 'Master Gunnery Sergeant II', xp: 17690, insignia: 'E9' },
  { level: 25, name: 'Second Lieutenant', xp: 19380, insignia: 'OF1' },
  { level: 26, name: 'Second Lieutenant I', xp: 21150, insignia: 'OF1' },
  { level: 27, name: 'Second Lieutenant II', xp: 23000, insignia: 'OF1' },
  { level: 28, name: 'First Lieutenant', xp: 24930, insignia: 'OF2' },
  { level: 29, name: 'First Lieutenant I', xp: 26940, insignia: 'OF2' },
  { level: 30, name: 'First Lieutenant II', xp: 29030, insignia: 'OF2' },
  { level: 31, name: 'Captain', xp: 31240, insignia: 'OF3' },
  { level: 32, name: 'Captain I', xp: 33570, insignia: 'OF3' },
  { level: 33, name: 'Captain II', xp: 36020, insignia: 'OF3' },
  { level: 34, name: 'Major', xp: 38590, insignia: 'OF4' },
  { level: 35, name: 'Major I', xp: 41280, insignia: 'OF4' },
  { level: 36, name: 'Major II', xp: 44090, insignia: 'OF4' },
  { level: 37, name: 'Lieutenant Colonel', xp: 47020, insignia: 'OF5' },
  { level: 38, name: 'Lieutenant Colonel I', xp: 50070, insignia: 'OF5' },
  { level: 39, name: 'Lieutenant Colonel II', xp: 53240, insignia: 'OF5' },
  { level: 40, name: 'Colonel', xp: 56530, insignia: 'OF6' },
  { level: 41, name: 'Colonel I', xp: 59940, insignia: 'OF6' },
  { level: 42, name: 'Colonel II', xp: 63470, insignia: 'OF6' },
  { level: 43, name: 'Brigadier General', xp: 67120, insignia: 'OF7' },
  { level: 44, name: 'Brigadier General I', xp: 70890, insignia: 'OF7' },
  { level: 45, name: 'Brigadier General II', xp: 74780, insignia: 'OF7' },
  { level: 46, name: 'Major General', xp: 78790, insignia: 'OF8' },
  { level: 47, name: 'Major General I', xp: 82920, insignia: 'OF8' },
  { level: 48, name: 'Major General II', xp: 87170, insignia: 'OF8' },
  { level: 49, name: 'Lieutenant General', xp: 91540, insignia: 'OF9' },
  { level: 50, name: 'Lieutenant General I', xp: 96030, insignia: 'OF9' },
  { level: 51, name: 'Lieutenant General II', xp: 100640, insignia: 'OF9' },
  { level: 52, name: 'General', xp: 105370, insignia: 'OF10' },
  { level: 53, name: 'General I', xp: 110220, insignia: 'OF10' },
  { level: 54, name: 'General II', xp: 115190, insignia: 'OF10' },
  { level: 55, name: 'Commander', xp: 120280, insignia: 'OF11' },
];

export const MAX_LEVEL = RANKS.length;

/**
 * XP per kill, by who was killed: a hard bot or a human 100, a medium bot 50. Easy bots give
 * nothing (too easy to count). A headshot kill adds a bonus: a hard bot 25, a human 20, a medium bot
 * 10. An assist gives 10, on anyone whose kill counts.
 */
export const XP = {
  bot: { easy: 0, medium: 50, hard: 100 } satisfies Record<BotSkill, number>,
  player: 100,
  headshot: { easy: 0, medium: 10, hard: 25 } satisfies Record<BotSkill, number>,
  playerHeadshot: 20,
  assist: 10,
} as const;

/** Who was killed, as far as XP goes: a bot (and how hard) or a human. */
export interface XpVictim {
  bot: boolean;
  skill?: BotSkill;
}

/** The XP for killing `v`. A bot of unknown difficulty counts as medium (the server's default). */
export function killXp(v: XpVictim): number {
  return v.bot ? XP.bot[v.skill ?? 'medium'] : XP.player;
}

/** The bonus for killing `v` with a headshot: a hard bot 25, a human 20, a medium bot 10, an easy bot nothing. */
export function headshotXp(v: XpVictim): number {
  return v.bot ? XP.headshot[v.skill ?? 'medium'] : XP.playerHeadshot;
}

/** The XP for an assist on `v`'s death: only when killing them counts. */
export function assistXp(v: XpVictim): number {
  return killXp(v) > 0 ? XP.assist : 0;
}

/** Where a total of XP stands. */
export interface RankInfo {
  level: number;
  name: string;
  /** The total XP. */
  xp: number;
  /** XP earned since reaching this level. */
  xpIntoLevel: number;
  /** XP this level takes to the next (null at the top). */
  xpForNext: number | null;
  /** The next rank's name (null at the top). */
  nextName: string | null;
}

/** The rank a total of XP has reached (XP below 0, or not a number, counts as 0). */
export function rankFor(xp: number): RankInfo {
  const total = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  let i = 0;
  while (i + 1 < RANKS.length && RANKS[i + 1].xp <= total) i++;
  const r = RANKS[i], next = RANKS[i + 1];
  return {
    level: r.level,
    name: r.name,
    xp: total,
    xpIntoLevel: total - r.xp,
    xpForNext: next ? next.xp - r.xp : null,
    nextName: next ? next.name : null,
  };
}
