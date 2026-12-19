import type { BotSkill, HitCause, MatchRules, PrimaryId, ThrowStyle, WeaponId } from './constants';
import type { Vec3 } from './math';

/** Network messages (JSON over a WebSocket). `t` is the message type. */

export interface PlayerSnapshot {
  id: string;
  name: string;
  color: number;
  pos: Vec3;
  yaw: number;
  pitch: number;
  hp: number;
  alive: boolean;
  kills: number;
  deaths: number;
  bot: boolean;
  /** Bots only: their difficulty */
  skill?: BotSkill;
  /** true while the player is protected right after spawning */
  shielded: boolean;
  crouching: boolean;
  /** -1 (leaning fully left) .. 1 (fully right); see leanShift */
  lean: number;
  /** true for a human who has joined the lobby but not the match yet (they haven't sent `deploy`): not on the map */
  waiting?: boolean;
  /** Their primary weapon (the loadout they spawned with); left out for the battle rifle */
  primary?: PrimaryId;
  /** true while they look through a sniper scope (the lens glints towards whoever it points at) */
  scoped?: boolean;
}

export interface Standing {
  id: string;
  name: string;
  color: number;
  kills: number;
  deaths: number;
  bot: boolean;
  skill?: BotSkill;
}

export type Phase = 'playing' | 'ended';

/** Where one of a shotgun shot's pellets ended (see ServerMsg `shot`). */
export interface PelletEnd {
  end: Vec3;
  normal: Vec3 | null;
  hitPlayer: boolean;
  head: boolean;
}

export type ServerMsg =
  /** `killLimit`: the lobby's, which its first player may have chosen */
  | { t: 'welcome'; id: string; killLimit: number }
  | { t: 'full'; max: number }
  /** `time`: the server's clock (s), so clients can draw everyone at an even pace (src/game/interp.ts) */
  | { t: 'state'; time: number; players: PlayerSnapshot[]; timeLeft: number; phase: Phase }
  /** `primary`: the loadout's primary weapon you spawn with (an older server sends none: the rifle) */
  | { t: 'spawn'; pos: Vec3; yaw: number; seq: number; primary?: PrimaryId }
  /**
   * `hitPlayer`: the bullet wounded someone (so there is blood); `head`: in the head (only with
   * hitPlayer). A shotgun's shot is its first pellet; `pellets` are the others, each the same way.
   */
  | { t: 'shot'; from: string; weapon: WeaponId; origin: Vec3; end: Vec3; normal: Vec3 | null; hitPlayer: boolean; head: boolean; pellets?: PelletEnd[] }
  /**
   * `from`: the attacker's eyes (for a grenade: where it went off); `at`: where it struck; `cause`:
   * the round, or 'frag' for a grenade, which sets how hard the hit shoves the body
   */
  | { t: 'hit'; attacker: string; victim: string; damage: number; head: boolean; from: Vec3; at: Vec3; cause: HitCause }
  /** `grenade`: killed by a grenade (the killer threw it; the killer is the victim if they blew themselves up) */
  | { t: 'kill'; killer: string; victim: string; head: boolean; grenade?: boolean }
  /**
   * A grenade left someone's hand: it flies from `pos` at `vel` (shared/grenade.ts steps it the same
   * everywhere) and goes off `fuse` seconds after this message. `style`: overhand or lob.
   */
  | { t: 'grenade'; id: number; owner: string; pos: Vec3; vel: Vec3; fuse: number; style: ThrowStyle }
  /** Grenade `id` went off at `pos`. */
  | { t: 'explode'; id: number; pos: Vec3 }
  | { t: 'matchEnd'; winner: string | null; standings: Standing[]; restartIn: number }
  | { t: 'matchStart' }
  /**
   * XP you earned (sent to you alone; shared/rank.ts sets how much): for the kill of `victim`, the
   * headshot bonus on top (sent after the kill's), or an assist on it (you hurt them this life and
   * someone else finished them). Clients add it to the rank kept in the browser (src/game/progress.ts).
   */
  | { t: 'xp'; amount: number; reason: XpReason; victim: string };

/** What XP was earned for. */
export type XpReason = 'kill' | 'headshot' | 'assist';

export type ClientMsg =
  /**
   * `bots`: difficulty per bot; `rules`: match length and kill limit. Both are only used by the
   * first human on an empty server; otherwise ignored.
   */
  | { t: 'join'; name: string; bots?: BotSkill[]; rules?: MatchRules; primary?: PrimaryId }
  /** The primary weapon to take from the next spawn on (the loadout screen, mid-match) */
  | { t: 'loadout'; primary: PrimaryId }
  /**
   * Into the match: a human who joins the lobby waits outside it (watching) until they send this,
   * then spawns on the next tick. Sent once; later ones are ignored.
   */
  | { t: 'deploy' }
  /** `lean`: -1 .. 1 (left .. right); a client that leaves it out never leans. `scoped`: looking through a sniper scope */
  | { t: 'input'; pos: Vec3; yaw: number; pitch: number; crouch: boolean; lean?: number; scoped?: boolean; seq: number }
  /**
   * `view`: the server time the shooter was seeing the others at (they are drawn a little in the
   * past); the server checks the shot against where they were then. Left out: the present.
   * `seed`: a shotgun's pattern (pelletDirs), so the shooter sees the pellets go where the server has them.
   */
  | { t: 'shoot'; weapon: WeaponId; origin: Vec3; dir: Vec3; seq: number; view?: number; seed?: number }
  /**
   * Throw a grenade from the hand at `origin`, towards where you look (`dir`), as `style`.
   * `carry`: your own velocity, which the grenade keeps.
   */
  | { t: 'throw'; style: ThrowStyle; origin: Vec3; dir: Vec3; carry: Vec3; seq: number };
