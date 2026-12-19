// Your rank: the XP you have earned, kept in this browser (localStorage), as there are no accounts.
// The server sends what each kill and assist is worth ({ t: 'xp' }, shared/rank.ts); the engine adds
// it here. The menu shows the rank and can reset it; anything showing it listens with onProgress.
import { rankFor, RANKS, type RankInfo } from '../../shared/rank';

export const PROGRESS_KEY = 'dustline.progress';

export interface Progress {
  /** The total XP. */
  xp: number;
}

/** What adding XP did: the rank before and after, and whether it went up a level. */
export interface XpGain {
  before: RankInfo;
  after: RankInfo;
  rankedUp: boolean;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** Where it is kept: the browser's localStorage (none in Node: nothing is kept there). */
let store: Store | null = typeof localStorage === 'undefined' ? null : localStorage;
/** For the tests: keep it somewhere else. */
export function setProgressStore(s: Store | null) {
  store = s;
}

const listeners = new Set<(p: Progress) => void>();

/** The XP the last level is reached at: more counts for nothing. */
const cap = () => RANKS[RANKS.length - 1]?.xp ?? 0;

const clean = (xp: unknown) => (typeof xp === 'number' && Number.isFinite(xp) ? Math.min(cap(), Math.max(0, Math.floor(xp))) : 0);

/** Your progress as kept (0 XP if nothing is kept, or what is kept can't be read). */
export function loadProgress(): Progress {
  try {
    const raw = store?.getItem(PROGRESS_KEY);
    return { xp: raw ? clean((JSON.parse(raw) as Partial<Progress>).xp) : 0 };
  } catch {
    return { xp: 0 };
  }
}

function save(p: Progress) {
  try {
    store?.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    // full or not allowed: the XP counts for this session only
  }
  for (const fn of listeners) fn(p);
}

/** Adds XP (whole, positive amounts only) and keeps it. */
export function addXp(amount: number): XpGain {
  const before = loadProgress();
  const after = { xp: clean(before.xp + Math.max(0, Math.floor(amount))) };
  if (after.xp !== before.xp) save(after);
  const b = rankFor(before.xp), a = rankFor(after.xp);
  return { before: b, after: a, rankedUp: a.level > b.level };
}

/** Back to the first rank, with no XP. */
export function resetProgress() {
  try {
    store?.removeItem(PROGRESS_KEY);
  } catch {
    // not allowed: nothing was kept anyway
  }
  for (const fn of listeners) fn({ xp: 0 });
}

/** Calls `fn` whenever your progress changes (XP added, or reset). Returns how to stop. */
export function onProgress(fn: (p: Progress) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
