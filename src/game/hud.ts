import type { PrimaryId } from '../../shared/constants';
import type { Phase, PlayerSnapshot, Standing, XpReason } from '../../shared/protocol';
import type { RankInfo } from '../../shared/rank';
import type { FrameReport } from './graphics';

export interface KillFeedItem {
  key: number;
  killer: string;
  killerColor: number;
  victim: string;
  victimColor: number;
  head: boolean;
  grenade: boolean; // killed by a grenade
  mine: boolean;
  time: number;
}

/** XP just earned other than in a kill's popup (an assist), shown by the crosshair for a moment ("+10 ASSIST"). */
export interface XpPopup {
  key: number;
  amount: number;
  reason: XpReason;
}

/** Your rank in the HUD: where it stands, what was just earned, and a promotion just made. */
export interface HudRank {
  rank: RankInfo;
  popups: XpPopup[];
  /** Promoted just now: the new rank, shown for a few seconds. */
  promoted: { key: number; level: number; name: string } | null;
  /** XP earned this match (the match's end shows it). */
  matchXp: number;
}

export interface DamageIndicator {
  key: number;
  angle: number; // degrees, 0 = in front, clockwise
  opacity: number;
}

/** What the HUD shows of a player (the scoreboard and the score chips): not where they are. */
export type HudPlayer = Pick<PlayerSnapshot, 'id' | 'name' | 'color' | 'kills' | 'deaths' | 'bot' | 'skill' | 'alive' | 'waiting'>;

export interface HudState {
  myId: string;
  hp: number;
  alive: boolean;
  shielded: boolean;
  weaponName: string;
  magSize: number;
  ammo: number;
  reserve: number;
  reloading: boolean;
  reloadProgress: number;
  grenades: number; // grenades left
  grenadeOut: boolean; // a grenade is in hand instead of the gun
  crosshairGap: number;
  ads: boolean;
  timeLeft: number;
  phase: Phase;
  killLimit: number;
  players: HudPlayer[];
  killFeed: KillFeedItem[];
  hitMarker: { key: number; head: boolean; kill: boolean } | null;
  /** Your kill just now: who, whether a headshot, and the XP it earned (the kill's and its headshot bonus). */
  killPopup: { key: number; victim: string; name: string; head: boolean; xp: number } | null;
  damage: DamageIndicator[];
  damageFlash: number;
  respawnIn: number;
  killedBy: { name: string; color: number } | null;
  matchEnd: { winner: string | null; standings: Standing[]; restartIn: number } | null;
  locked: boolean;
  /** You have joined the match (the join screen's button); until then the join screen shows. */
  deployed: boolean;
  /** The loadout's primary weapon: what your next spawn brings (the join and pause screens can change it). */
  loadout: PrimaryId;
  /** Looking through the sniper's scope: its zoom (×), else null. */
  scopeZoom: number | null;
  /** While scoped: your breath left to hold (0..1), and whether you are out of it (gasping). */
  breath: { left: number; gasping: boolean } | null;
  showScores: boolean;
  /** Your rank and XP (shared/rank.ts, kept by progress.ts). */
  xp: HudRank;
  /** Frame rate and frame times, for the counters (null until the first half second is measured). */
  frames: FrameReport | null;
}
