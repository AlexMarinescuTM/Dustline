// The recorded sounds that replace synthesized ones (audioSynth.ts), by their place in the sound
// bank: "gunshot.rifle" has n files, public/sounds/gunshot.rifle-0.m4a and on. Written by
// tools/sounds/build.ts from tools/sounds/recipe.json (which records where each recording came
// from and its license: see public/sounds/CREDITS.md); don't edit it by hand.
/**
 * How much louder than its files a sound is played (dB). The files are levelled to the same peak,
 * but a real gunshot is a spike with little behind it, so it needs more gain than a dense one to be
 * heard as loud.
 */
export const SOUND_GAINS: Record<string, number> = {
  'gunshot.rifle': 4,
  'gunshotMid.rifle': 8,
  'gunshotFar.rifle': 8,
  'gunshot.pistol': 4,
  'gunshotMid.pistol': 8,
  'gunshotFar.pistol': 8,
  'gunshot.sniper': 4,
  'gunshotMid.sniper': 8,
  'gunshotFar.sniper': 8,
  'reload.boltHome': 3,
  'reload.rack': 3,
  'reload.slideHome': 3,
  'reload.pistolMagRelease': 4
};
/** Where a sound's moment to time it by falls in each of its recordings (s), if not at the start: a magazine's seating click, the bolt or slide slamming home. */
export const SOUND_LEADS: Record<string, number> = {
  'reload.magIn': 0.32,
  'reload.boltHome': 0.012,
  'reload.rack': 0.228,
  'reload.slideHome': 0.012,
  'reload.pistolMagIn': 0.12,
  'reload.boltUp': 0.012,
  'reload.boltBack': 0.13,
  'reload.boltForward': 0.12,
  'reload.sniperMagIn': 0.237
};
export const SOUND_FILES: Record<string, number> = {
  'gunshotOwn.rifle': 7,
  'gunshotOwn.pistol': 6,
  'gunshot.rifle': 10,
  'gunshot.pistol': 6,
  'gunshotMid.rifle': 4,
  'gunshotMid.pistol': 4,
  'gunshotFar.rifle': 4,
  'gunshotFar.pistol': 4,
  'gunshotOwn.sniper': 4,
  'gunshot.sniper': 6,
  'gunshotMid.sniper': 4,
  'gunshotFar.sniper': 4,
  'reload.magRelease': 3,
  'reload.magIn': 1,
  'reload.chargeBack': 1,
  'reload.boltHome': 3,
  'reload.rack': 1,
  'reload.chargeHome': 1,
  'reload.dry': 1,
  'reload.triggerReset': 2,
  'reload.slideBack': 2,
  'reload.slideHome': 2,
  'reload.pistolMagRelease': 1,
  'reload.pistolMagIn': 2,
  'reload.pistolDry': 1,
  'reload.pistolTriggerReset': 1,
  'reload.boltUp': 2,
  'reload.boltBack': 2,
  'reload.boltForward': 2,
  'reload.sniperMagRelease': 2,
  'reload.sniperMagIn': 1
};
