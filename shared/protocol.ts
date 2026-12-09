import type { BotSkill, CaliberId, MatchRules, WeaponId } from './constants';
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

export type ServerMsg =
  /** `killLimit`: the lobby's, which its first player may have chosen */
  | { t: 'welcome'; id: string; killLimit: number }
  | { t: 'full'; max: number }
  | { t: 'state'; players: PlayerSnapshot[]; timeLeft: number; phase: Phase }
  | { t: 'spawn'; pos: Vec3; yaw: number; seq: number }
  /** `hitPlayer`: the bullet wounded someone (so there is blood); `head`: in the head (only with hitPlayer) */
  | { t: 'shot'; from: string; weapon: WeaponId; origin: Vec3; end: Vec3; normal: Vec3 | null; hitPlayer: boolean; head: boolean }
  /** `from`: the attacker's eyes; `at`: where the bullet struck; `caliber`: the round, which sets how hard the hit shoves the body */
  | { t: 'hit'; attacker: string; victim: string; damage: number; head: boolean; from: Vec3; at: Vec3; caliber: CaliberId }
  | { t: 'kill'; killer: string; victim: string; head: boolean }
  | { t: 'matchEnd'; winner: string | null; standings: Standing[]; restartIn: number }
  | { t: 'matchStart' };

export type ClientMsg =
  /**
   * `bots`: difficulty per bot; `rules`: match length and kill limit. Both are only used by the
   * first human on an empty server; otherwise ignored.
   */
  | { t: 'join'; name: string; bots?: BotSkill[]; rules?: MatchRules }
  /** `lean`: -1 .. 1 (left .. right); a client that leaves it out never leans */
  | { t: 'input'; pos: Vec3; yaw: number; pitch: number; crouch: boolean; lean?: number; seq: number }
  | { t: 'shoot'; weapon: WeaponId; origin: Vec3; dir: Vec3; seq: number };
