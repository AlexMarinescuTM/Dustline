// Gameplay constants shared by client and server.

// Bots. The lobby holds the chosen number of bots + 1; each human who joins takes a bot's place.
export const BOT_SKILLS = ['easy', 'medium', 'hard'] as const;
export type BotSkill = (typeof BOT_SKILLS)[number];
export const MIN_BOTS = 1;
export const MAX_BOTS = 8;
export const DEFAULT_BOTS = 3;
export const BOT_NAMES = [
  'Pvt. Kowalski',
  'Sgt. Reyes',
  'Cpl. Novak',
  'Lt. Okafor',
  'Pvt. Ivanov',
  'Sgt. Haddad',
  'Cpl. Lindqvist',
  'Pvt. Moreau',
];
export const MAX_PLAYERS = MAX_BOTS + 1;
/** Lobby size when the server runs without bots (BOTS=off). */
export const NO_BOTS_LOBBY = 4;

export function isBotSkill(v: unknown): v is BotSkill {
  return typeof v === 'string' && (BOT_SKILLS as readonly string[]).includes(v);
}

/** A valid list of bot difficulties (MIN_BOTS..MAX_BOTS entries), or null. Used for network input and saved settings. */
export function parseBotList(v: unknown): BotSkill[] | null {
  if (!Array.isArray(v) || v.length < MIN_BOTS || v.length > MAX_BOTS || !v.every(isBotSkill)) return null;
  return [...v];
}

export const TICK_RATE = 30; // server simulation + snapshot rate (Hz)
export const INPUT_RATE = 30; // how often the client sends its position (Hz)

// Player body
export const PLAYER_RADIUS = 0.4;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.62;
export const STEP_HEIGHT = 0.45;

// Movement
export const WALK_SPEED = 5.5;
export const SPRINT_SPEED = 8.5;
export const ADS_SPEED = 3.2;
export const JUMP_SPEED = 7.2;
export const GRAVITY = 20;

// Hitboxes (relative to feet position)
export const BODY_HALF_WIDTH = 0.36;
export const BODY_HEIGHT = 1.45;
export const HEAD_CENTER_Y = 1.6;
export const HEAD_RADIUS = 0.24;

// Match rules
export const MAX_HP = 100;
export const RESPAWN_TIME = 3; // seconds
export const SPAWN_PROTECTION = 1.5; // seconds of invulnerability after spawning
export const KILL_LIMIT = 20;
export const MATCH_TIME = 5 * 60; // seconds
export const INTERMISSION = 10; // seconds between matches

// The only weapon: an assault rifle
export const RIFLE = {
  name: 'M4 Carbine',
  damage: 25,
  headshotMultiplier: 2,
  fireInterval: 0.1, // 600 rpm
  magSize: 30,
  reserveAmmo: 120,
  reloadTime: 2.1,
  range: 200,
  hipSpread: 0.014, // radians
  adsSpread: 0.003,
  moveSpread: 0.022,
  airSpread: 0.05,
} as const;

// One per player slot (MAX_PLAYERS)
export const PLAYER_COLORS = [
  0xd64545, 0x3f7fd6, 0x45b862, 0xe0b030, 0xe07a30, 0x9a5ad6, 0x38c0c8, 0xe060a8, 0xd8d8d8,
];
export const PLAYER_COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Orange', 'Purple', 'Cyan', 'Pink', 'White'];
