// The main menu's click: a short mechanical click, like a rifle's selector switch, synthesized
// with the Web Audio API like the game's other sounds (no audio files).

/** `click`: any button or slider; `confirm`: Deploy and Connect, a heavier clack like a bolt going home. */
export type MenuSound = 'click' | 'confirm';

/** How loud the click is at full volume, next to the game's other sounds. */
const LEVEL = 0.55;

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let sleepTimer = 0;

/** The menu's audio context, made on the first click (browsers only allow sound after one). */
function context(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
    // A tenth of a second of white noise is plenty for clicks
    const len = Math.round(ctx.sampleRate * 0.1);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  } catch {
    ctx = null;
  }
  return ctx;
}

/** A burst of noise through a band-pass filter: the sharp "tick" of metal parts striking. */
function tick(c: AudioContext, out: AudioNode, at: number, freq: number, q: number, gain: number, decay: number) {
  const src = c.createBufferSource();
  src.buffer = noise;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  src.connect(band).connect(g).connect(out);
  src.start(at, Math.random() * 0.05);
  src.stop(at + decay + 0.01);
}

/** A tone that drops in pitch as it dies away: the ring or the knock of a part. */
function ping(c: AudioContext, out: AudioNode, at: number, from: number, to: number, type: OscillatorType, gain: number, decay: number) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + decay);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + decay + 0.01);
}

/** Plays a menu sound at `volume` (0–1, the Volume setting). */
export function playMenuSound(volume: number, sound: MenuSound = 'click') {
  if (!(volume > 0)) return;
  const c = context();
  if (!c || !noise) return;
  clearTimeout(sleepTimer);
  if (c.state !== 'running') c.resume().catch(() => {});
  const out = c.createGain();
  out.gain.value = LEVEL * Math.min(1, volume);
  out.connect(c.destination);
  // A few milliseconds ahead, so a context that is just waking up doesn't cut the start
  const t = c.currentTime + 0.005;
  // A little variety, so repeated clicks don't sound like a loop
  const v = 0.94 + Math.random() * 0.12;
  if (sound === 'click') {
    // The lever snaps over: a bright tick, a short metallic ring and a small knock...
    tick(c, out, t, 3400 * v, 1.6, 0.9, 0.018);
    ping(c, out, t, 2300 * v, 1400 * v, 'triangle', 0.22, 0.03);
    ping(c, out, t, 190 * v, 120, 'sine', 0.28, 0.04);
    // ...then settles into its detent, quieter and higher
    tick(c, out, t + 0.022, 5200 * v, 2.2, 0.35, 0.012);
  } else {
    // The click, then the bolt slamming home: a heavier, lower clack
    tick(c, out, t, 3000 * v, 1.4, 0.8, 0.02);
    ping(c, out, t, 2000 * v, 1200 * v, 'triangle', 0.18, 0.03);
    const home = t + 0.075;
    tick(c, out, home, 1500 * v, 0.9, 1.0, 0.05);
    ping(c, out, home, 900 * v, 500 * v, 'triangle', 0.25, 0.08);
    ping(c, out, home, 130 * v, 70, 'sine', 0.42, 0.1);
    tick(c, out, home + 0.012, 4200 * v, 2, 0.5, 0.03);
  }
  // Let go of the output once the sound is over
  setTimeout(() => out.disconnect(), 400);
}

/**
 * Called when the menu closes: suspends the menu's audio once its last sound has played, so it
 * doesn't keep an audio thread busy during a match. The next click wakes it again.
 */
export function sleepMenuSound() {
  const c = ctx;
  if (!c) return;
  clearTimeout(sleepTimer);
  sleepTimer = window.setTimeout(() => {
    if (c.state === 'running') c.suspend().catch(() => {});
  }, 500);
}
