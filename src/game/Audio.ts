// All sounds are synthesized with the Web Audio API – no audio files needed.
import type { WeaponId } from '../../shared/constants';
import type { Surface } from './surfaces';

/** Bullet impacts are heard up to this far away (m). */
const IMPACT_RANGE = 60;
/** ...at full loudness within this distance (m), then half as loud with each doubling of it. */
const IMPACT_NEAR = 3;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * How loud a bullet impact is at `distance` metres: 1 (as loud as before) within IMPACT_NEAR, then
 * half as loud each time the distance doubles, as sound spreads in open air (-6 dB), fading out
 * over the last quarter of the range. (It used to fade over the whole range, so an impact 15 m away
 * was only 4.4 dB quieter than one 2 m away, and near and far sounded alike.)
 */
export function impactLoudness(distance: number): number {
  if (distance >= IMPACT_RANGE) return 0;
  const spread = IMPACT_NEAR / Math.max(distance, IMPACT_NEAR);
  const edge = Math.min(1, (IMPACT_RANGE - distance) / (IMPACT_RANGE / 4));
  return spread * edge;
}

/** The highest frequencies left in an impact `distance` metres away (Hz): halved every 18 m. */
export function impactCutoff(distance: number): number {
  return Math.min(18000, 18000 * Math.pow(0.5, Math.max(0, distance - IMPACT_NEAR) / 18));
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private reloadSounds: AudioBufferSourceNode[] = [];

  constructor(private volume: number) {}

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(ctx.destination);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.ctx = ctx;
    } catch {
      return null;
    }
    return this.ctx;
  }

  resume() {
    this.ensure()?.resume().catch(() => {});
  }

  close() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  /** Where a sound goes: panned left or right (`pan`), and through a low-pass filter if `lowpass` (Hz). */
  private out(pan = 0, lowpass = 0): AudioNode | null {
    const ctx = this.ensure();
    if (!ctx || !this.master || ctx.state !== 'running') return null;
    let dest: AudioNode = this.master;
    if (pan && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(dest);
      dest = p;
    }
    if (lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lowpass;
      f.Q.value = 0.5; // a gentle slope, no peak
      f.connect(dest);
      dest = f;
    }
    return dest;
  }

  private noiseBurst(dest: AudioNode, at: number, dur: number, vol: number, type: BiquadFilterType, freq: number, freqEnd?: number, q = 1) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, at);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(at, Math.random() * 0.5);
    src.stop(at + dur + 0.05);
    return src;
  }

  private tone(dest: AudioNode, at: number, dur: number, vol: number, type: OscillatorType, freq: number, freqEnd?: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(dest);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  /** Gunshot. `distance` muffles and quietens shots from other players. */
  shot(local: boolean, distance = 0, pan = 0, weapon: WeaponId = 'rifle') {
    const dest = this.out(pan);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    const far = Math.min(1, distance / 80);
    if (weapon === 'pistol') {
      // Sharper and shorter than the rifle, with less low end
      const vol = local ? 0.6 : Math.max(0.05, 0.5 * (1 - far));
      this.noiseBurst(dest, t, local ? 0.18 : 0.28, vol, 'lowpass', local ? 7500 : 4500 - far * 3000, 500);
      this.tone(dest, t, 0.08, vol * (local ? 0.8 : 0.5), 'sine', 240, 70);
      if (local) this.noiseBurst(dest, t, 0.025, 0.14, 'highpass', 4500);
      return;
    }
    const vol = local ? 0.75 : Math.max(0.06, 0.6 * (1 - far));
    this.noiseBurst(dest, t, local ? 0.28 : 0.4, vol, 'lowpass', local ? 6000 : 4000 - far * 3000, 350);
    this.tone(dest, t, 0.14, vol * (local ? 1 : 0.6), 'sine', 160, 42);
    if (local) this.noiseBurst(dest, t, 0.03, 0.12, 'highpass', 3500);
  }

  hitmarker(head: boolean) {
    const dest = this.out();
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.tone(dest, t, 0.06, 0.22, 'triangle', head ? 2400 : 1600);
    if (head) this.tone(dest, t + 0.03, 0.08, 0.16, 'triangle', 3200);
  }

  killConfirm() {
    const dest = this.out();
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.tone(dest, t, 0.09, 0.18, 'sine', 880);
    this.tone(dest, t + 0.08, 0.16, 0.18, 'sine', 1320);
  }

  hurt() {
    const dest = this.out();
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(dest, t, 0.18, 0.5, 'lowpass', 500, 120);
    this.tone(dest, t, 0.2, 0.4, 'sine', 90, 50);
  }

  death() {
    const dest = this.out();
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.tone(dest, t, 0.6, 0.4, 'sawtooth', 220, 55);
    this.noiseBurst(dest, t, 0.4, 0.3, 'lowpass', 800, 100);
  }

  /**
   * Reload clicks, spread over the reload time `T` (seconds). Only a reload from empty racks
   * the bolt (or slide); a tactical reload keeps its chambered round.
   */
  reload(T: number, empty: boolean) {
    const dest = this.out();
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.reloadSounds = empty
      ? [
          // Timed with the reload animation (Weapon.ts ReloadPlan)
          this.noiseBurst(dest, t + T * 0.12, 0.05, 0.25, 'bandpass', 2200, undefined, 3), // mag release
          this.noiseBurst(dest, t + T * 0.55, 0.06, 0.35, 'bandpass', 1500, undefined, 3), // mag in
          this.noiseBurst(dest, t + T * 0.8, 0.04, 0.3, 'highpass', 3000), // bolt back
          this.noiseBurst(dest, t + T * 0.88, 0.05, 0.35, 'bandpass', 1800, undefined, 2), // bolt forward
        ]
      : [
          // The tactical animation is the same magazine change, stretched (Weapon.ts tacticalPlan)
          this.noiseBurst(dest, t + T * 0.15, 0.05, 0.25, 'bandpass', 2200, undefined, 3), // mag release
          this.noiseBurst(dest, t + T * 0.68, 0.06, 0.35, 'bandpass', 1500, undefined, 3), // mag in
          this.noiseBurst(dest, t + T * 0.76, 0.03, 0.18, 'bandpass', 1200, undefined, 2), // palm tap on the mag
        ];
  }

  /** Silences the rest of a reload that was interrupted (for example by switching weapons). */
  cancelReload() {
    for (const s of this.reloadSounds) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.reloadSounds = [];
  }

  weaponSwitch() {
    const dest = this.out();
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(dest, t, 0.05, 0.18, 'bandpass', 1200, undefined, 2);
    this.noiseBurst(dest, t + 0.18, 0.04, 0.22, 'bandpass', 2400, undefined, 3);
  }

  dryFire() {
    const dest = this.out();
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.03, 0.25, 'highpass', 4000);
  }

  footstep(sprint: boolean) {
    const dest = this.out();
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.09, sprint ? 0.16 : 0.1, 'lowpass', 700, 200);
  }

  jumpLand() {
    const dest = this.out();
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.12, 0.22, 'lowpass', 500, 150);
  }

  /** A spent casing hitting the ground: a light metallic clink, quieter further away. */
  casing(distance: number, pan: number, pistol: boolean) {
    const dest = this.out(pan);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    const vol = 0.07 * Math.max(0, 1 - distance / 12);
    if (vol < 0.004) return;
    const f = (pistol ? 5200 : 4300) * (0.9 + Math.random() * 0.2);
    this.tone(dest, t, 0.07, vol, 'triangle', f, f * 0.94);
    this.tone(dest, t, 0.05, vol * 0.5, 'sine', f * 1.52);
  }

  /** An empty magazine hitting the ground. */
  magDrop(distance: number) {
    const dest = this.out();
    if (!dest) return;
    const t = this.ctx!.currentTime;
    const vol = 0.22 * Math.max(0, 1 - distance / 15);
    if (vol < 0.01) return;
    this.noiseBurst(dest, t, 0.1, vol, 'lowpass', 900, 250);
    this.tone(dest, t, 0.06, vol * 0.4, 'triangle', 1400, 1100);
  }

  /**
   * A bullet hitting the level, by what it hit (surfaces.ts). `distance` (m) from the listener:
   * half as loud with each doubling of it (impactLoudness), duller (the air and the ground take
   * the highs first: impactCutoff) and later (sound takes 3 ms a metre); `pan`: -1 left .. 1 right.
   * - metal (containers): a bright tick, then the steel rings (inharmonic partials, the higher ones
   *   dying first) over the container's hollow boom; sometimes a ricochet whines off
   * - wood (crates): a dull thunk with splinters crackling
   * - stone (concrete walls, barriers): a hard crack and a short ping, then grit trickling down;
   *   now and then a ricochet
   * - masonry (block walls): a duller crack and a thud, and a longer crumble of falling bits
   * - sand (sandbags, the ground): a soft thud and a puff
   */
  impact(surface: Surface, distance: number, pan: number) {
    const loud = impactLoudness(distance);
    if (loud <= 0) return;
    const dest = this.out(pan, impactCutoff(distance));
    if (!dest) return;
    const t = this.ctx!.currentTime + distance / 343;
    const vol = 0.34 * loud;
    const dull = 1 - 0.6 * Math.min(1, distance / 40); // the high end fades first with distance
    const grit = (count: number, over: number, v: number, lo: number, hi: number) => {
      for (let i = 0; i < count; i++) this.noiseBurst(dest, t + rnd(0.01, over), rnd(0.008, 0.02), v * rnd(0.5, 1), 'bandpass', rnd(lo, hi) * dull, undefined, 4);
    };
    switch (surface) {
      case 'metal': {
        this.noiseBurst(dest, t, 0.012, vol * 0.9, 'highpass', 3200 * dull);
        const f0 = rnd(360, 620);
        const modes: [number, number, number][] = [[1, 0.5, 0.5], [2.32, 0.32, 0.34], [4.25, 0.22 * dull, 0.22], [6.63, 0.12 * dull, 0.13]];
        for (const [ratio, gain, len] of modes) this.tone(dest, t, len * rnd(0.8, 1.2), vol * gain, 'sine', f0 * ratio * rnd(0.98, 1.02));
        this.tone(dest, t, 0.24, vol * 0.45, 'sine', rnd(95, 140), rnd(65, 85));
        if (Math.random() < 0.3) this.ricochet(dest, t + 0.008, vol);
        break;
      }
      case 'wood':
        this.noiseBurst(dest, t, 0.09, vol * 0.95, 'lowpass', 1300 * dull, 300);
        this.tone(dest, t, 0.1, vol * 0.6, 'sine', rnd(170, 240), rnd(105, 140));
        grit(4, 0.06, vol * 0.28, 2600, 5200);
        break;
      case 'stone':
        this.noiseBurst(dest, t, 0.03, vol, 'highpass', 1900 * dull);
        this.noiseBurst(dest, t, 0.045, vol * 0.45, 'bandpass', rnd(2300, 3000) * dull, undefined, 6);
        this.noiseBurst(dest, t + 0.02, 0.26, vol * 0.2, 'lowpass', 2600 * dull, 600);
        grit(5, 0.28, vol * 0.1, 1500, 4200);
        if (Math.random() < 0.15) this.ricochet(dest, t + 0.006, vol * 0.8);
        break;
      case 'masonry':
        this.noiseBurst(dest, t, 0.045, vol * 1.9, 'bandpass', 1400 * dull, undefined, 1.2);
        this.noiseBurst(dest, t, 0.08, vol * 0.7, 'lowpass', 600, 200);
        this.noiseBurst(dest, t + 0.03, 0.32, vol * 0.24, 'lowpass', 1800 * dull, 400);
        grit(7, 0.38, vol * 0.1, 1200, 3600);
        if (Math.random() < 0.08) this.ricochet(dest, t + 0.006, vol * 0.7);
        break;
      case 'sand':
        this.noiseBurst(dest, t, 0.12, vol * 1.3, 'lowpass', 380, 120);
        this.noiseBurst(dest, t, 0.1, vol * 0.55, 'bandpass', 900, undefined, 0.8);
        this.noiseBurst(dest, t + 0.01, 0.07, vol * 0.08 * dull, 'highpass', 2500);
        break;
    }
  }

  /** A bullet glancing off and flying on: a falling whine with a slight wobble, and a hiss. */
  private ricochet(dest: AudioNode, at: number, vol: number) {
    const f = rnd(2600, 3900);
    const len = rnd(0.3, 0.5);
    this.tone(dest, at, len, vol * 0.35, 'sine', f, f * rnd(0.25, 0.35));
    this.tone(dest, at, len * 0.9, vol * 0.18, 'sine', f * 1.03, f * rnd(0.26, 0.34));
    this.noiseBurst(dest, at, len * 0.7, vol * 0.12, 'bandpass', f * 0.8, f * 0.3, 3);
  }

  whiz(pan: number) {
    const dest = this.out(pan);
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.14, 0.22, 'bandpass', 3500, 1200, 4);
  }
}
