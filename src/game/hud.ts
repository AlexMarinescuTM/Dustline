import type { Phase, PlayerSnapshot, Standing } from '../../shared/protocol';

export interface KillFeedItem {
  key: number;
  killer: string;
  killerColor: number;
  victim: string;
  victimColor: number;
  head: boolean;
  mine: boolean;
  time: number;
}

export interface DamageIndicator {
  key: number;
  angle: number; // degrees, 0 = in front, clockwise
  opacity: number;
}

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
  crosshairGap: number;
  ads: boolean;
  timeLeft: number;
  phase: Phase;
  killLimit: number;
  players: PlayerSnapshot[];
  killFeed: KillFeedItem[];
  hitMarker: { key: number; head: boolean; kill: boolean } | null;
  killPopup: { key: number; name: string; head: boolean } | null;
  damage: DamageIndicator[];
  damageFlash: number;
  respawnIn: number;
  killedBy: { name: string; color: number } | null;
  matchEnd: { winner: string | null; standings: Standing[]; restartIn: number } | null;
  locked: boolean;
  showScores: boolean;
}
