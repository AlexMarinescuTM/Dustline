// Crosshair size setting (Options → Crosshair): a percentage of the full crosshair. The lines'
// length and the gap between them (which still widens with the gun's spread) shrink together; the
// lines stay 2 px thick so a small crosshair stays sharp and easy to see.

/** The smallest size: a third of the full crosshair. */
export const CROSSHAIR_MIN = 33;
/** The largest size, and the default: the crosshair as it always was. */
export const CROSSHAIR_MAX = 100;
export const CROSSHAIR_DEFAULT = CROSSHAIR_MAX;

/** A saved or chosen value as a valid setting: a whole percentage from CROSSHAIR_MIN to CROSSHAIR_MAX, else the default. */
export function parseCrosshairSize(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return CROSSHAIR_DEFAULT;
  return Math.min(CROSSHAIR_MAX, Math.max(CROSSHAIR_MIN, Math.round(v)));
}

/** Line length and gap at full size, in CSS pixels. The gap widens with the gun's spread (up to GAP_MAX). */
const LINE = 10;
const GAP_BASE = 4;
const GAP_MAX = 80;

/** The crosshair's CSS variables for a size setting and a spread gap in pixels (HudState.crosshairGap). */
export function crosshairStyle(size: number, spreadGap: number): Record<string, string> {
  const k = parseCrosshairSize(size) / 100;
  const px = (v: number) => `${Math.round(v * 100) / 100}px`;
  return { '--len': px(LINE * k), '--gap': px(Math.min(GAP_MAX, GAP_BASE + spreadGap) * k) };
}
