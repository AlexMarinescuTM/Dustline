// Original menu sound design and the looping Mobilisation score.
export type MenuSound = 'click' | 'confirm';

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let musicBuffer: AudioBuffer | null = null;
let loading: Promise<void> | null = null;
let music: AudioBufferSourceNode | null = null;
let musicGain: GainNode | null = null;
let master = 0.7;
let musicVolume = 0.45;
let mounted = false;
let sleepTimer = 0;
let offset = 0;
let started = 0;

const audible = () => mounted && !document.hidden;
const clamp = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;

/** Called during a gesture. Construction and resume may be blocked by the browser. */
function context(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AC();
    noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.5), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    musicGain = ctx.createGain();
    musicGain.gain.value = 0;
    musicGain.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

function fadeMusic(level: number, duration: number) {
  if (!ctx || !musicGain) return;
  const gain = musicGain.gain;
  gain.cancelAndHoldAtTime(ctx.currentTime);
  gain.linearRampToValueAtTime(level, ctx.currentTime + duration);
}

function syncMusic() {
  const c = ctx;
  if (!c || !musicGain || c.state !== 'running' || !audible()) return;
  if (!music && musicBuffer && master * musicVolume > 0) {
    music = c.createBufferSource();
    music.buffer = musicBuffer;
    music.loop = true;
    music.connect(musicGain);
    started = c.currentTime;
    music.start(0, offset % musicBuffer.duration);
  }
  fadeMusic(master * musicVolume * 0.65, 0.45);
}

function loadMusic(c: AudioContext) {
  if (musicBuffer || loading) return;
  loading = (async () => {
    try {
      const response = await fetch('/music/mobilisation.ogg');
      if (!response.ok) throw new Error('Menu soundtrack unavailable');
      musicBuffer = await c.decodeAudioData(await response.arrayBuffer());
      // Deployment or a hidden tab can happen while fetching or decoding.
      syncMusic();
    } catch {
      // The menu and its feedback remain usable if the track cannot be loaded.
    } finally {
      loading = null;
    }
  })();
}

function wakeMenuSound() {
  if (!audible()) return;
  clearTimeout(sleepTimer);
  const c = context();
  if (!c) return;
  void c.resume().then(syncMusic).catch(() => {});
  if (master * musicVolume > 0) loadMusic(c);
}

function pauseMenuSound() {
  if (!ctx) return;
  fadeMusic(0, 0.18);
  clearTimeout(sleepTimer);
  // Allow the confirmation sound and fade to finish before suspending.
  sleepTimer = window.setTimeout(() => {
    const c = ctx;
    if (!c || audible()) return;
    if (music) {
      offset += c.currentTime - started;
      music.stop();
      music.disconnect();
      music = null;
    }
    void c.suspend().then(() => {
      // A quick return to the menu can race the asynchronous suspend.
      if (audible()) wakeMenuSound();
    }).catch(() => {});
  }, 350);
}

function visibility() {
  if (document.hidden) pauseMenuSound();
  else if (ctx) wakeMenuSound();
}

/** Menu lifetime, including React StrictMode's setup/cleanup/setup. */
export function mountMenuSound() {
  mounted = true;
  clearTimeout(sleepTimer);
  document.addEventListener('pointerdown', wakeMenuSound);
  document.addEventListener('keydown', wakeMenuSound);
  document.addEventListener('visibilitychange', visibility);
  // Browsers require a gesture on a fresh page. Returning from a match can resume.
  if (ctx || navigator.userActivation?.hasBeenActive) wakeMenuSound();
  return () => {
    mounted = false;
    document.removeEventListener('pointerdown', wakeMenuSound);
    document.removeEventListener('keydown', wakeMenuSound);
    document.removeEventListener('visibilitychange', visibility);
    pauseMenuSound();
  };
}

export function setMenuVolume(volume: number, soundtrack: number) {
  master = clamp(volume);
  musicVolume = clamp(soundtrack);
  if (!ctx) return;
  if (master * musicVolume > 0 && audible()) loadMusic(ctx);
  syncMusic();
}

function tick(c: BaseAudioContext, out: AudioNode, at: number, freq: number, q: number, gain: number, decay: number, buffer: AudioBuffer) {
  const src = c.createBufferSource();
  src.buffer = buffer;
  const band = c.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  src.connect(band).connect(g).connect(out);
  src.start(at, Math.random() * 0.1);
  src.stop(at + decay + 0.01);
  src.onended = () => { src.disconnect(); band.disconnect(); g.disconnect(); };
}

function knock(c: BaseAudioContext, out: AudioNode, at: number, from: number, to: number, gain: number, decay: number) {
  const o = c.createOscillator();
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + decay);
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  o.connect(g).connect(out);
  o.start(at);
  o.stop(at + decay + 0.01);
  o.onended = () => { o.disconnect(); g.disconnect(); };
}

/** Also usable in an OfflineAudioContext to audition exactly the same cues. */
export function renderMenuCue(c: BaseAudioContext, out: AudioNode, buffer: AudioBuffer, sound: MenuSound, at: number) {
  const v = 0.96 + Math.random() * 0.08;
  // A dry switch snap with a low chassis knock and a gritty contact settling.
  tick(c, out, at, 2200*v, 0.75, .74, .022, buffer);
  tick(c, out, at+.006, 680*v, 1.1, .48, .045, buffer);
  knock(c, out, at, 156*v, 87, .31, .052);
  tick(c, out, at+.026, 3400*v, 1.4, .20, .012, buffer);
  tick(c, out, at+.035, 1150*v, .8, .12, .07, buffer);
  if (sound === 'confirm') {
    // The latch releases, followed by a solid closing action and a short room tail.
    const close = at + .065;
    tick(c, out, close, 1450*v, .7, .85, .045, buffer);
    knock(c, out, close, 105*v, 53, .42, .12);
    tick(c, out, close+.012, 4100*v, 1.5, .28, .025, buffer);
    tick(c, out, close+.034, 750*v, 1.2, .19, .12, buffer);
  }
}

export function playMenuSound(volume: number, sound: MenuSound = 'click') {
  if (!(volume > 0) || document.hidden) return;
  const c = context();
  if (!c || !noise) return;
  void c.resume().catch(() => {});
  const out = c.createGain();
  out.gain.value = 0.55 * clamp(volume);
  out.connect(c.destination);
  renderMenuCue(c, out, noise, sound, c.currentTime + 0.005);
  setTimeout(() => out.disconnect(), 400);
}
