// All sounds are synthesized with the Web Audio API – no audio files needed.
import type { WeaponId } from '../../shared/constants';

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

  private out(pan = 0): AudioNode | null {
    const ctx = this.ensure();
    if (!ctx || !this.master || ctx.state !== 'running') return null;
    if (pan && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(this.master);
      return p;
    }
    return this.master;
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

  whiz(pan: number) {
    const dest = this.out(pan);
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.14, 0.22, 'bandpass', 3500, 1200, 4);
  }
}
