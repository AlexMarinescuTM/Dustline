/**
 * Hitmarker options (Options → Crosshair), saved with the other settings. The hitmarker is the X
 * that flashes over the crosshair when your shot hits someone: white on the body, red on a headshot,
 * bigger and red on a kill, with a tick sound on every hit.
 */
export interface HitmarkerSettings {
  /** Show the X on hits and kills. */
  show: boolean;
  /** Play the tick on hits (higher on a headshot). Works with the X hidden too. The kill chime is separate. */
  sound: boolean;
  /** A headshot's X is red. Off: it is white like a body hit. A kill's X stays red either way. */
  headRed: boolean;
}

/** All on: the hitmarker as it always was. */
export const DEFAULT_HITMARKER: HitmarkerSettings = { show: true, sound: true, headRed: true };

/** Saved hitmarker settings, with anything missing or not a true/false value set to its default. */
export function parseHitmarker(saved: unknown): HitmarkerSettings {
  const s = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {};
  const flag = (k: keyof HitmarkerSettings) => (typeof s[k] === 'boolean' ? (s[k] as boolean) : DEFAULT_HITMARKER[k]);
  return { show: flag('show'), sound: flag('sound'), headRed: flag('headRed') };
}
