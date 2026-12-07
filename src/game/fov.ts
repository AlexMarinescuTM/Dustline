// Field of view setting. The number the player picks is the horizontal FOV on a 16:9 screen,
// the usual convention in shooters. The vertical FOV is derived from it and kept for every
// screen shape ("Hor+"): a wider screen shows more at the sides, a narrower one less.

export const FOV_MIN = 60;
export const FOV_MAX = 120;
export const FOV_DEFAULT = 90;

const REFERENCE_ASPECT = 16 / 9;
const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** A saved or typed value as a valid setting: whole degrees from FOV_MIN to FOV_MAX, else the default. */
export function parseFov(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return FOV_DEFAULT;
  return Math.min(FOV_MAX, Math.max(FOV_MIN, Math.round(v)));
}

/** The vertical FOV (degrees, as THREE.PerspectiveCamera takes it) for a horizontal FOV on 16:9. */
export function verticalFov(horizontal: number): number {
  return deg(2 * Math.atan(Math.tan(rad(horizontal) / 2) / REFERENCE_ASPECT));
}

/** Narrows a vertical FOV so the view is magnified `zoom` times (the size of things on screen). */
export function zoomedFov(vertical: number, zoom: number): number {
  return deg(2 * Math.atan(Math.tan(rad(vertical) / 2) / zoom));
}
