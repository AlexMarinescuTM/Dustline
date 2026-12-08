// Crosshair settings (Options → Crosshair): a type, and a size as a percentage of the full crosshair.
// The size scales the lines' length and the gap between them, which is also the circle's radius
// (both still widen with the gun's spread). Lines and the circle stay 2 px thick, and the dot
// shrinks only from 4 px to 3 px, so a small crosshair stays sharp and easy to see.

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

/**
 * The parts a crosshair is drawn from: four lines (top, bottom, right, left) outside the gap, a
 * circle on the gap's edge, and a dot in the middle.
 */
export type CrosshairPart = 'n' | 's' | 'e' | 'w' | 'ring' | 'dot';

export type CrosshairType = 'cross' | 'crossDot' | 't' | 'circle' | 'circleDot' | 'dot';

/** Every type, in the order Options shows them. The first is the default. */
export const CROSSHAIR_TYPES: readonly { id: CrosshairType; label: string; parts: readonly CrosshairPart[] }[] = [
  { id: 'cross', label: 'Cross', parts: ['n', 's', 'e', 'w'] },
  { id: 'crossDot', label: 'Cross + Dot', parts: ['n', 's', 'e', 'w', 'dot'] },
  { id: 't', label: 'T', parts: ['s', 'e', 'w'] },
  { id: 'circle', label: 'Circle', parts: ['ring'] },
  { id: 'circleDot', label: 'Circle + Dot', parts: ['ring', 'dot'] },
  { id: 'dot', label: 'Dot', parts: ['dot'] },
];

/** The default type: the four lines the crosshair has always had (with no centre dot). */
export const CROSSHAIR_TYPE_DEFAULT: CrosshairType = 'cross';

/** A saved or chosen value as a valid type, else the default. */
export function parseCrosshairType(v: unknown): CrosshairType {
  return CROSSHAIR_TYPES.find((t) => t.id === v)?.id ?? CROSSHAIR_TYPE_DEFAULT;
}

/** The parts of a type. */
export function crosshairParts(type: CrosshairType): readonly CrosshairPart[] {
  return (CROSSHAIR_TYPES.find((t) => t.id === type) ?? CROSSHAIR_TYPES[0]).parts;
}

/** Line length and gap at full size, in CSS pixels. The gap widens with the gun's spread (up to GAP_MAX). */
const LINE = 10;
const GAP_BASE = 4;
const GAP_MAX = 80;
/** The dot's diameter at the smallest and the full size, in CSS pixels. Rounded to whole pixels so it stays crisp. */
const DOT_MIN = 3;
const DOT_MAX = 4;

/**
 * The crosshair's CSS variables for a size setting and a spread gap in pixels (HudState.crosshairGap):
 * line length, gap (the circle's radius too) and dot diameter.
 */
export function crosshairStyle(size: number, spreadGap: number): Record<string, string> {
  const pct = parseCrosshairSize(size);
  const k = pct / 100;
  const px = (v: number) => `${Math.round(v * 100) / 100}px`;
  return {
    '--len': px(LINE * k),
    '--gap': px(Math.min(GAP_MAX, GAP_BASE + spreadGap) * k),
    '--dot': px(Math.round(DOT_MIN + ((DOT_MAX - DOT_MIN) * (pct - CROSSHAIR_MIN)) / (CROSSHAIR_MAX - CROSSHAIR_MIN))),
  };
}
