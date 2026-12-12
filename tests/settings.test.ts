import { describe, expect, it } from 'vitest';
import { parseSkill } from '../server/bot';
import {
  CROSSHAIR_COLORS,
  CROSSHAIR_COLOR_DEFAULT,
  CROSSHAIR_DEFAULT,
  CROSSHAIR_MAX,
  CROSSHAIR_MIN,
  CROSSHAIR_TYPES,
  CROSSHAIR_TYPE_DEFAULT,
  crosshairColorName,
  crosshairParts,
  crosshairStyle,
  parseCrosshairColor,
  parseCrosshairSize,
  parseCrosshairType,
} from '../src/game/crosshair';
import { FOV_DEFAULT, FOV_MAX, FOV_MIN, parseFov, verticalFov, zoomedFov } from '../src/game/fov';
import { DEFAULT_GRAPHICS, parseGraphics } from '../src/game/graphics';
import { DEFAULT_HITMARKER, parseHitmarker } from '../src/game/hitmarker';

describe('field of view', () => {
  it('parseFov keeps whole degrees within the limits, else the default', () => {
    expect(parseFov(100)).toBe(100);
    expect(parseFov(99.6)).toBe(100);
    expect(parseFov(10)).toBe(FOV_MIN);
    expect(parseFov(500)).toBe(FOV_MAX);
    for (const bad of [NaN, Infinity, '90', null, undefined]) expect(parseFov(bad)).toBe(FOV_DEFAULT);
  });
  it('90° across a 16:9 screen is about 58.7° up and down', () => {
    expect(verticalFov(90)).toBeCloseTo(58.72, 2);
  });
  it('a wider horizontal FOV gives a wider vertical one', () => {
    expect(verticalFov(FOV_MAX)).toBeGreaterThan(verticalFov(FOV_MIN));
  });
  it('zooming narrows the view, and a zoom of 1 changes nothing', () => {
    expect(zoomedFov(60, 1)).toBeCloseTo(60, 9);
    expect(zoomedFov(60, 2)).toBeLessThan(60);
  });
});

describe('crosshair', () => {
  it('parseCrosshairSize keeps whole percentages within the limits, else the default', () => {
    expect(parseCrosshairSize(50.4)).toBe(50);
    expect(parseCrosshairSize(5)).toBe(CROSSHAIR_MIN);
    expect(parseCrosshairSize(250)).toBe(CROSSHAIR_MAX);
    expect(parseCrosshairSize('50')).toBe(CROSSHAIR_DEFAULT);
    expect(parseCrosshairSize(NaN)).toBe(CROSSHAIR_DEFAULT);
  });
  it('parseCrosshairType accepts the known types only', () => {
    for (const t of CROSSHAIR_TYPES) expect(parseCrosshairType(t.id)).toBe(t.id);
    expect(parseCrosshairType('star')).toBe(CROSSHAIR_TYPE_DEFAULT);
    expect(parseCrosshairType(undefined)).toBe(CROSSHAIR_TYPE_DEFAULT);
  });
  it('every type draws at least one part', () => {
    for (const t of CROSSHAIR_TYPES) expect(crosshairParts(t.id).length).toBeGreaterThan(0);
  });
  it('parseCrosshairColor takes #rrggbb (in lower case), else the default', () => {
    expect(parseCrosshairColor('#4DFF5E')).toBe('#4dff5e');
    for (const bad of ['#fff', 'red', '4dff5e', '#4dff5g', 0xffffff, null]) expect(parseCrosshairColor(bad)).toBe(CROSSHAIR_COLOR_DEFAULT);
  });
  it('names the presets, and calls any other color custom', () => {
    for (const c of CROSSHAIR_COLORS) expect(crosshairColorName(c.hex.toUpperCase())).toBe(c.label);
    expect(crosshairColorName('#123456')).toBe('Custom');
  });
  it('a dark crosshair gets a light outline so it still shows', () => {
    expect(crosshairStyle(100, 0, '#000000')['--outline']).toContain('255, 255, 255');
    expect(crosshairStyle(100, 0, '#ffffff')['--outline']).toContain('0, 0, 0');
  });
  it('the gap widens with the spread, up to a limit', () => {
    const gap = (spread: number) => parseFloat(crosshairStyle(100, spread)['--gap']);
    expect(gap(10)).toBeGreaterThan(gap(0));
    expect(gap(1000)).toBe(gap(5000));
  });
});

describe('hitmarker and graphics settings', () => {
  it('fall back to the defaults for anything that is not true or false', () => {
    expect(parseHitmarker(null)).toEqual(DEFAULT_HITMARKER);
    expect(parseHitmarker({ show: 'no', sound: 0, headRed: undefined })).toEqual(DEFAULT_HITMARKER);
    expect(parseGraphics('vsync')).toEqual(DEFAULT_GRAPHICS);
    expect(parseGraphics({ vsync: 1, showFps: 'yes' })).toEqual(DEFAULT_GRAPHICS);
  });
  it('keep saved true and false values', () => {
    expect(parseHitmarker({ show: false, sound: true, headRed: false })).toEqual({ show: false, sound: true, headRed: false });
    expect(parseGraphics({ vsync: false, showFps: true, showFrameTime: true, ambientOcclusion: false, bloom: false, motionBlur: true })).toEqual({
      vsync: false,
      showFps: true,
      showFrameTime: true,
      ambientOcclusion: false,
      bloom: false,
      motionBlur: true,
    });
  });
  it('turn ambient occlusion and bloom on in settings saved before they existed', () => {
    expect(parseGraphics({ vsync: false, showFps: true, showFrameTime: false })).toEqual({
      vsync: false,
      showFps: true,
      showFrameTime: false,
      ambientOcclusion: true,
      bloom: true,
      motionBlur: false,
    });
  });
  it('leave motion blur off in settings saved before it existed', () => {
    expect(parseGraphics({ vsync: true, showFps: false, showFrameTime: false, ambientOcclusion: true, bloom: true }).motionBlur).toBe(false);
    expect(DEFAULT_GRAPHICS.motionBlur).toBe(false);
  });
});

describe('parseSkill (BOT_SKILL)', () => {
  it('reads a difficulty, ignoring case and spaces', () => {
    expect(parseSkill(' HARD ')).toBe('hard');
    expect(parseSkill('easy')).toBe('easy');
  });
  it('treats the old name "normal", an unknown name and none at all as medium', () => {
    expect(parseSkill('normal')).toBe('medium');
    expect(parseSkill('impossible')).toBe('medium');
    expect(parseSkill(undefined)).toBe('medium');
  });
});
