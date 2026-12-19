// The game's sound, heard from where you stand. Recorded sounds (soundFiles.ts, public/sounds/)
// play where there are any; every other sound is synthesized (audioSynth.ts, run in a worker:
// audioWorker.ts), and the synthesized ones also stand in until the recordings have loaded, or if
// the browser can't decode them. Here they are placed in the world and mixed.
//
// A sound in the world comes from somewhere: it is panned round your head (HRTF), quieter with
// distance (6 dB for each doubling, as sound falls off outdoors), duller with distance as the air
// soaks up the highs, late by the time sound takes to get there (343 m/s, so a far shot's crack
// arrives after its bullet), muffled and quieter behind walls, and it echoes off the level: a
// gunshot or a blast slaps back off each wall, container and crate that can reflect it to you
// (reflections.ts), each echo from its point on the face, and a short outdoor reverb fills in
// behind (wetter far away and behind cover). Far gunshots and blasts crossfade to their distant
// versions. Wind and off-map gunfire fill the gaps. A limiter keeps the loudest moments clean.
// A grenade going off close leaves your ears ringing and the world muffled for a few seconds, as
// does dying.
import { eyeHeight, shellStages, type ThrowStyle, type WeaponId } from '../../shared/constants';
import type { Vec3 } from '../../shared/math';
import { MAG_SEAT, synthesize, type Mono, type ReloadPart, type SoundSamples } from './audioSynth';
import type { Reflection } from './reflections';
import { SOUND_FILES, SOUND_GAINS, SOUND_LEADS } from './soundFiles';
import type { Surface } from './surfaces';
import { BOLT_PHASES, RELOAD_BOLT } from './boltCycle';
import type { DebrisKind } from './debris';

type Pace = 'crouch' | 'walk' | 'sprint';

const SPEED_OF_SOUND = 343; // m/s
const MAX_DELAY = 0.45; // the longest a sound waits for its trip to you (s)
const AMBIENCE = 0.04; // the wind's level
const ECHO = 0.55; // how loud an echo off a wall is against the sound itself, before the wall and the distance
const UNMUFFLED = 20000; // the world's low-pass when your hearing is fine (Hz)
// Keeping heavy fire light on the audio thread. An HRTF panner convolves on every block, and one
// rifle on full auto can have a hundred voices ringing: past these many at once, sounds are panned
// the cheap way (equal power), and another soldier's shot plays without its echoes.
const MAX_HRTF = 24; // HRTF-panned sounds playing at once
/**
 * Shared mechanical sounds and casings. Every weapon has its own set of reports.
 */
const ACTION_OF: Record<WeaponId, 'rifle' | 'pistol'> = { rifle: 'rifle', pistol: 'pistol', sniper: 'rifle', mp5: 'pistol', shotgun: 'rifle' };
/** Each gun's report: its pitch (playback rate), loudness and how far off it is still heard (m). */
const SHOT_VOICE: Record<WeaponId, { pitch: number; loud: number; range: number }> = {
  rifle: { pitch: 1, loud: 1, range: 400 },
  pistol: { pitch: 1, loud: 1, range: 400 },
  sniper: { pitch: 0.9, loud: 1.3, range: 600 },
  mp5: { pitch: 1, loud: 0.92, range: 350 },
  shotgun: { pitch: 0.96, loud: 1.25, range: 450 },
};
const MAX_ECHOES = 48; // echoes playing at once, before other soldiers' shots stop adding theirs
const SHOT_ECHOES = 3; // the strongest few echoes of another soldier's shot (yours and blasts: 6)

/** The samples as AudioBuffers, laid out the same (the reverb's two channels in one buffer). */
type Buffers<T> = T extends Mono ? AudioBuffer : T extends [Mono, Mono] ? AudioBuffer : T extends Mono[] ? AudioBuffer[] : { [K in keyof T]: Buffers<T[K]> };
type Bank = Buffers<SoundSamples>;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * How much of the close, mid-distance and far recordings make up a gunshot heard `d` metres away:
 * the close report alone within 8 m, the mid one by 28 m, the far one past 75 m, crossfaded at
 * equal power (the three weights' squares add up to 1).
 */
export function distanceMix(d: number): [near: number, mid: number, far: number] {
  const a = smoothstep(8, 28, d) * (Math.PI / 2);
  const b = smoothstep(40, 75, d) * (Math.PI / 2);
  return [Math.cos(a), Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b)];
}

/**
 * What the slow work makes, kept for the next match (each match has its own GameAudio and audio
 * context, but an AudioBuffer can be played by any context at its sample rate): the synthesized
 * sounds by sample rate, and each slot's decoded recordings by sample rate ("48000:reload.magIn").
 * A recording that fails to load is dropped, so the next match tries it again.
 */
const synthesized = new Map<number, Promise<Bank>>();
const decoded = new Map<string, { list: Promise<AudioBuffer[]>; by: BaseAudioContext; done: boolean }>();
/** A recording's level (SOUND_GAINS), applied as it plays rather than written into its samples. */
const levelOf = new WeakMap<AudioBuffer, number>();

/** An empty buffer: one not tied to any context, where the browser allows it. */
function newBuffer(ctx: BaseAudioContext, channels: number, length: number): AudioBuffer {
  try {
    return new AudioBuffer({ numberOfChannels: channels, length, sampleRate: ctx.sampleRate });
  } catch {
    return ctx.createBuffer(channels, length, ctx.sampleRate);
  }
}

/** The synthesized samples as AudioBuffers (one channel; two for the reverb). */
function toBuffers(ctx: BaseAudioContext, s: SoundSamples): Bank {
  const one = (x: Mono) => {
    const b = newBuffer(ctx, 1, x.length);
    b.copyToChannel(x as Float32Array<ArrayBuffer>, 0);
    return b;
  };
  const convert = (v: unknown): unknown => {
    if (v instanceof Float32Array) return one(v);
    if (Array.isArray(v)) {
      if (v === s.reverb) {
        const b = newBuffer(ctx, 2, v[0].length);
        b.copyToChannel(v[0], 0);
        b.copyToChannel(v[1], 1);
        return b;
      }
      return v.map(convert);
    }
    return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, convert(x)]));
  };
  return convert(s) as Bank;
}

/** A bank of its own over the same buffers: a match swaps recordings into its bank as they load. */
function copyBank<T>(v: T): T {
  if (v instanceof AudioBuffer) return v;
  if (Array.isArray(v)) return v.map(copyBank) as T;
  return Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, copyBank(x)])) as T;
}

/** The synthesized sounds, built in a worker so the game doesn't stall for the half second it takes (here, if a worker can't be had). */
function synthesizeAt(ctx: BaseAudioContext): Promise<Bank> {
  const sr = ctx.sampleRate;
  let bank = synthesized.get(sr);
  if (bank) return bank;
  bank = new Promise<SoundSamples>((resolve) => {
    try {
      const worker = new Worker(new URL('./audioWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<SoundSamples>) => {
        worker.terminate();
        resolve(e.data);
      };
      worker.onerror = () => {
        worker.terminate();
        resolve(synthesize(sr));
      };
      worker.postMessage({ sr });
    } catch {
      resolve(synthesize(sr));
    }
  }).then((s) => toBuffers(ctx, s));
  synthesized.set(sr, bank);
  bank.catch(() => synthesized.delete(sr));
  return bank;
}

/** A slot's recordings (soundFiles.ts), decoded at `ctx`'s sample rate. */
function recordings(ctx: BaseAudioContext, slot: string): Promise<AudioBuffer[]> {
  const key = `${ctx.sampleRate}:${slot}`;
  const had = decoded.get(key);
  // (Still decoding in a match that has ended: that context may never finish it, so start again)
  if (had && (had.done || had.by.state !== 'closed')) return had.list;
  const base = `${import.meta.env.BASE_URL ?? '/'}sounds/`;
  const level = Math.pow(10, (SOUND_GAINS[slot] ?? 0) / 20);
  const list = Promise.all(
    Array.from({ length: SOUND_FILES[slot] }, (_, i) =>
      fetch(`${base}${slot}-${i}.m4a`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
        .then((data) => ctx.decodeAudioData(data)),
    ),
  ).then((bufs) => {
    if (level !== 1) for (const b of bufs) levelOf.set(b, level);
    entry.done = true;
    return bufs;
  });
  const entry = { list, by: ctx, done: false };
  decoded.set(key, entry);
  list.catch(() => {
    if (decoded.get(key) === entry) decoded.delete(key);
  });
  return list;
}

/** How a sound in the world is heard. */
interface Place {
  gain: number; // its loudness within `ref`
  ref?: number; // full loudness within this distance (m); half at twice it, and so on
  range?: number; // past this it isn't heard (it fades out over the last fifth)
  rate?: number; // playback rate (pitch); varied a little by default
  wet?: number; // extra reverb on top of what distance adds
  delay?: number; // seconds from now, before the trip to you
  path?: number; // how far the sound travels to you, if not straight (an echo off a wall)
  cutoff?: number; // an extra low-pass (Hz): what a soft wall takes out of an echo
  blocked?: boolean; // whether a wall is in the way, if already known (one check for all of a sound's layers)
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private bank: Bank | null = null;
  private master: GainNode | null = null;
  private world: GainNode | null = null; // everything heard in the world (muffled when deafened)
  private muffle: BiquadFilterNode | null = null;
  private reverbIn: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private ears: Vec3 = [0, 0, 0];
  private reloadSounds: AudioBufferSourceNode[] = [];
  private last = new Map<AudioBuffer[], AudioBuffer>();
  private recorded = new Set<string>(); // the bank's places now holding recordings ("gunshotOwn.rifle")
  private dead = false;
  private nextDistantFire = 0;
  private hrtf = 0; // HRTF-panned sounds playing now
  private echoing = 0; // echoes playing now
  /** True when something blocks the straight line between two points (a wall between you and a sound). */
  occluded: ((from: Vec3, to: Vec3) => boolean) | null = null;
  /** The echoes (at most `max`) of a sound made at `from` heard at `to` (reflections.ts, against the level). */
  reflect: ((from: Vec3, to: Vec3, max: number) => Reflection[]) | null = null;

  constructor(private volume: number) {}

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      this.ctx = ctx;
      // master (volume) -> limiter -> soft clip -> speakers; the world and the reverb's return feed
      // the master through the muffle filter; the HUD's ticks go straight to the master
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.knee.value = 6;
      limiter.ratio.value = 14;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.2;
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      // The limiter takes 2 ms to act, so a gunshot's first spike could pass full scale: the soft
      // clip rounds anything over 0.8 off towards 1 instead of letting the speakers clip it hard
      const clip = ctx.createWaveShaper();
      const curve = new Float32Array(2049);
      for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1; // WaveShaper input spans -1..1
        const a = Math.abs(x);
        curve[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2));
      }
      clip.curve = curve;
      this.master.connect(limiter).connect(clip).connect(ctx.destination);
      this.muffle = ctx.createBiquadFilter();
      this.muffle.type = 'lowpass';
      this.muffle.frequency.value = UNMUFFLED;
      this.muffle.Q.value = 0.5;
      this.muffle.connect(this.master);
      this.world = ctx.createGain();
      this.world.connect(this.muffle);
      this.convolver = ctx.createConvolver();
      this.reverbIn = ctx.createGain();
      const reverbOut = ctx.createGain();
      reverbOut.gain.value = 0.9;
      this.reverbIn.connect(this.convolver).connect(reverbOut).connect(this.world);
      this.makeSounds();
    } catch {
      this.ctx = null;
      return null;
    }
    return this.ctx;
  }

  /**
   * The synthesized sounds, from the last match if it had them (synthesizeAt). Sounds asked for
   * before they are ready are skipped.
   */
  private makeSounds() {
    const ctx = this.ctx!;
    synthesizeAt(ctx)
      .then((bank) => {
        if (this.ctx !== ctx) return; // closed meanwhile
        this.bank = copyBank(bank);
        this.convolver!.buffer = this.bank.reverb;
        this.startWind();
        this.loadRecorded();
      })
      .catch(() => {});
  }

  /**
   * Swaps in the recorded sounds (soundFiles.ts) as they load (at once, from the last match). A
   * sound keeps its synthesized version until all its recordings have decoded, and for good if any
   * fails.
   */
  private loadRecorded() {
    const ctx = this.ctx;
    if (!ctx || typeof fetch === 'undefined') return;
    for (const slot of Object.keys(SOUND_FILES)) {
      recordings(ctx, slot)
        .then((list) => {
          if (this.ctx !== ctx || !this.bank) return;
          // "reload.magIn" → bank.reload.magIn
          const keys = slot.split('.');
          let at = this.bank as unknown as Record<string, unknown>;
          for (const k of keys.slice(0, -1)) at = at[k] as Record<string, unknown>;
          const last = keys[keys.length - 1];
          if (at && Array.isArray(at[last])) at[last] = list;
          else if (at && at[last] instanceof AudioBuffer) at[last] = list[0];
          else return;
          this.recorded.add(slot);
        })
        .catch(() => {}); // keeps the synthesized sound
    }
  }

  resume() {
    this.ensure()?.resume().catch(() => {});
  }

  close() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.nextDistantFire = 0;
  }

  /** Ready to play: the context exists and is running. */
  private get live() {
    const ctx = this.ensure();
    return !!ctx && ctx.state === 'running' && !!this.bank;
  }

  /** One of a sound's variants, not the same one twice running. */
  private pick(list: AudioBuffer[]) {
    if (list.length === 1) return list[0];
    let b = list[Math.floor(Math.random() * list.length)];
    if (b === this.last.get(list)) b = list[(list.indexOf(b) + 1) % list.length];
    this.last.set(list, b);
    return b;
  }

  /** Where you hear from (your head, world space) and which way you face. Called every frame. */
  setListener(pos: Vec3, forward: Vec3, up: Vec3) {
    this.ears = pos;
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos[0];
      l.positionY.value = pos[1];
      l.positionZ.value = pos[2];
      l.forwardX.value = forward[0];
      l.forwardY.value = forward[1];
      l.forwardZ.value = forward[2];
      l.upX.value = up[0];
      l.upY.value = up[1];
      l.upZ.value = up[2];
    } else {
      l.setPosition(...pos);
      l.setOrientation(...forward, ...up);
    }
  }

  /** Plays a sound in your own head or hands: not placed, a little reverb. Returns its source. */
  private local(buf: AudioBuffer, gain: number, opts: { rate?: number; at?: number; wet?: number; ui?: boolean } = {}) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate ?? rnd(0.98, 1.02);
    const g = ctx.createGain();
    g.gain.value = gain * (levelOf.get(buf) ?? 1);
    src.connect(g).connect(opts.ui ? this.master! : this.world!);
    if (!opts.ui) {
      const send = ctx.createGain();
      send.gain.value = opts.wet ?? 0.1;
      g.connect(send).connect(this.reverbIn!);
    }
    src.start(opts.at ?? ctx.currentTime);
    return src;
  }

  /** Plays a sound from a point in the world, heard from where you are (see the top of the file). */
  private at(buf: AudioBuffer, pos: Vec3, p: Place) {
    const ctx = this.ctx!;
    const e = this.ears;
    const d = p.path ?? Math.hypot(pos[0] - e[0], pos[1] - e[1], pos[2] - e[2]);
    const range = p.range ?? 100;
    if (d > range) return null;
    const ref = p.ref ?? 2;
    const echo = p.path !== undefined;
    const blocked = !echo && (p.blocked ?? this.blockedAt(pos, d)); // an echo is heard only when it isn't
    const gain = p.gain * Math.min(1, ref / Math.max(ref, d)) * (blocked ? 0.45 : 1) * (1 - smoothstep(range * 0.8, range, d));
    if (gain < 0.002) return null;
    let cutoff = Math.min(UNMUFFLED, 24000 / (1 + d / 14));
    if (blocked) cutoff = Math.min(cutoff, 700 + 2600 / (1 + d / 12));
    if (p.cutoff) cutoff = Math.min(cutoff, p.cutoff);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = p.rate ?? rnd(0.97, 1.03);
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = cutoff;
    air.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.value = gain * (levelOf.get(buf) ?? 1);
    const pan = ctx.createPanner();
    // HRTF close by, while there's room for it; an echo comes off a wall from all over, so it's
    // panned the cheap way (and so is anything far)
    const hrtf = !echo && d < 40 && this.hrtf < MAX_HRTF;
    pan.panningModel = hrtf ? 'HRTF' : 'equalpower';
    pan.distanceModel = 'linear';
    pan.rolloffFactor = 0; // the distance loss is ours, above
    if (pan.positionX) {
      pan.positionX.value = pos[0];
      pan.positionY.value = pos[1];
      pan.positionZ.value = pos[2];
    } else pan.setPosition(...pos);
    src.connect(air).connect(g).connect(pan).connect(this.world!);
    const send = ctx.createGain();
    send.gain.value = (p.wet ?? 0) + 0.1 + 0.4 * Math.min(1, d / 70) + (blocked ? 0.25 : 0);
    g.connect(send).connect(this.reverbIn!);
    src.start(ctx.currentTime + (p.delay ?? 0) + Math.min(MAX_DELAY, d / SPEED_OF_SOUND));
    if (hrtf || echo) {
      if (hrtf) this.hrtf++;
      if (echo) this.echoing++;
      src.onended = () => {
        if (hrtf) this.hrtf--;
        if (echo) this.echoing--;
      };
    }
    return src;
  }

  /** Whether a wall is between you and a sound at `pos`, `d` metres away. */
  private blockedAt(pos: Vec3, d: number) {
    return d > 1 && !!this.occluded?.(this.ears, pos);
  }

  private distance(pos: Vec3) {
    const e = this.ears;
    return Math.hypot(pos[0] - e[0], pos[1] - e[1], pos[2] - e[2]);
  }

  private startWind() {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.bank!.wind;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = AMBIENCE;
    src.connect(g).connect(this.world!);
    src.start();
  }

  /** Off-map fighting. One event at a time on the audio clock, with no timers left on exit. */
  updateAmbience(playing: boolean) {
    const ctx = this.ctx;
    const b = this.bank;
    if (!playing || !ctx || ctx.state !== 'running' || !b) {
      this.nextDistantFire = 0;
      return;
    }
    const now = ctx.currentTime;
    if (!this.nextDistantFire) this.nextDistantFire = now + rnd(2, 5);
    if (now < this.nextDistantFire) return;
    this.nextDistantFire = now + rnd(6, 15);

    // Keep a broad stereo image so these don't point to an enemy like a positional shot.
    const burst = Math.random() < 0.65;
    const takes = burst ? b.distantBurst : Math.random() < 0.5 ? b.gunshotFar.rifle : b.gunshotFar.sniper;
    const buf = this.pick(takes);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rnd(0.82, 1);
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = rnd(550, 1050);
    air.Q.value = 0;
    const gain = ctx.createGain();
    gain.gain.value = (burst ? rnd(0.065, 0.1) : rnd(0.085, 0.13)) * (levelOf.get(buf) ?? 1);
    const pan = ctx.createStereoPanner();
    pan.pan.value = rnd(-0.4, 0.4);
    src.connect(air).connect(gain).connect(pan).connect(this.world!);
    gain.connect(this.reverbIn!);
    src.start(now);
  }

  /**
   * Your hearing dulled: the world low-passed down to `to` Hz from `at` (context time), then
   * clearing over `recover` seconds (never, if 0).
   */
  private deafen(to: number, at: number, recover: number) {
    const f = this.muffle!.frequency;
    f.cancelScheduledValues(at);
    f.setValueAtTime(Math.max(f.value, to), at);
    f.exponentialRampToValueAtTime(to, at + 0.03);
    if (recover > 0) f.exponentialRampToValueAtTime(UNMUFFLED, at + 0.03 + recover);
  }

  /** Ears ringing after a blast: a high tone (two close pitches, so it wavers) fading over `len` s. */
  private ring(at: number, level: number, len: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    g.connect(this.master!);
    const f = rnd(3600, 4200);
    for (const pitch of [f, f + rnd(4, 9)]) {
      const o = ctx.createOscillator();
      o.frequency.value = pitch;
      o.connect(g);
      o.start(at);
      o.stop(at + len + 0.05);
    }
  }

  // ---- Weapons ------------------------------------------------------------------------

  /** A gunshot heard `d` metres away: the close report, the mid-distance one and the far one, by distanceMix. */
  private shotLayers(weapon: WeaponId, d: number): [AudioBuffer, number, number][] {
    const b = this.bank!;
    const [near, mid, far] = distanceMix(d);
    const out: [AudioBuffer, number, number][] = [];
    if (near > 0.01) out.push([this.pick(b.gunshot[weapon]), 1.1 * near, 0]);
    if (mid > 0.01) out.push([this.pick(b.gunshotMid[weapon]), 1.15 * mid, 0.1]);
    if (far > 0.01) out.push([this.pick(b.gunshotFar[weapon]), 1.2 * far, 0.2]);
    return out;
  }

  /**
   * The echoes (the strongest `max`) of a loud sound made at `from` (reflections.ts): each played
   * from its point on the wall, late by its longer path, as `layers` say the sound is heard that far
   * away.
   */
  private echoes(from: Vec3, gain: number, ref: number, range: number, layers: (d: number) => [AudioBuffer, number, number][], max = 6, rate?: number) {
    if (!this.reflect) return;
    for (const r of this.reflect(from, this.ears, max)) {
      for (const [buf, g, wet] of layers(r.path)) {
        this.at(buf, r.at, { gain: gain * g * r.level * ECHO, ref, range, path: r.path, cutoff: r.cutoff, wet, rate });
      }
    }
  }

  /** A gunshot: yours (`from` null), or another soldier's from `from`. */
  shot(weapon: WeaponId, from: Vec3 | null) {
    if (!this.live) return;
    const b = this.bank!;
    const { pitch, loud, range } = SHOT_VOICE[weapon];
    const rate = rnd(0.98, 1.02) * pitch; // same pitch across microphones and wall reflections
    if (!from) {
      this.local(this.pick(b.gunshotOwn[weapon]), weapon === 'pistol' ? 0.78 : 0.9 * loud, { rate, wet: weapon === 'sniper' ? 0.55 : 0.4 });
      // The recording from behind the gun has its action in it; the synthesized shot needs it added
      // (the sniper rifle's bolt and the shotgun's pump are worked by hand afterwards: boltCycle, pump)
      if (weapon !== 'sniper' && weapon !== 'shotgun' && !this.recorded.has(`gunshotOwn.${weapon}`)) this.local(this.pick(b.action[ACTION_OF[weapon]]), 0.3, { rate: rnd(0.96, 1.04) });
      // Your own shot slapping back off the walls round you (as loud as another soldier's at your side)
      this.echoes(this.ears, weapon === 'pistol' ? 0.85 : loud, 4, range, (d) => this.shotLayers(weapon, d), 6, rate);
      return;
    }
    const d = this.distance(from);
    const blocked = this.blockedAt(from, d);
    for (const [buf, g, wet] of this.shotLayers(weapon, d)) this.at(buf, from, { gain: g * loud, ref: 4, range, wet, blocked, rate });
    // Under heavy fire the echoes already ringing fill in for the ones this shot would add
    if (this.echoing < MAX_ECHOES) this.echoes(from, loud, 4, range, (dist) => this.shotLayers(weapon, dist), SHOT_ECHOES, rate);
  }

  /**
   * The sniper rifle's bolt worked by hand (boltCycle.ts), starting `delay` seconds from now and
   * taking `T`: the handle turned up, the bolt drawn back and pushed home, the handle turned down.
   */
  boltCycle(T: number, delay = 0) {
    if (!this.live) return;
    const r = this.bank!.reload;
    const t0 = this.ctx!.currentTime + delay;
    const { lift, back, forward, down } = BOLT_PHASES;
    const parts: [ReloadPart, number, number, number][] = [
      ['boltLift', lift[0] + 0.02, 0.4, 1], // unlocked
      ['boltBack', back[0], 0.4, 1], // drawn back, the case flicked out
      ['boltForward', forward[0], 0.32, 1], // pushed home on a new round
      ['chargeHome', down[0] + 0.03, 0.38, 0.85], // locked
    ];
    for (const [part, when, gain, rate] of parts) {
      this.reloadSounds.push(this.local(this.pick(r[part]), gain, { at: t0 + T * when, wet: 0.06, rate: rate * rnd(0.97, 1.03) }));
    }
  }

  /**
   * The shotgun's pump worked (Weapon.ts' pumpAt), over `T` seconds starting `delay` from now: the
   * fore-end pulled back (the hull flicked out), and pushed home on a fresh shell.
   */
  pump(T: number, delay = 0) {
    if (!this.live) return;
    const r = this.bank!.reload;
    const t0 = this.ctx!.currentTime + delay;
    const parts: [ReloadPart, number, number, number][] = [
      ['pumpBack', 0.1, 0.43, 1],
      ['pumpHome', 0.6, 0.42, 1],
    ];
    for (const [part, when, gain, rate] of parts) {
      this.reloadSounds.push(this.local(this.pick(r[part]), gain, { at: t0 + T * when, wet: 0.06, rate: rate * rnd(0.97, 1.03) }));
    }
  }

  /**
   * A shell-at-a-time reload's sounds (shellStages, Weapon.ts' stages), from `since` seconds into
   * it: for each shell the hand at the belt, then the shell clicking into the tube; from empty the
   * pump worked after the first.
   */
  shellReload(s: { enter: number; each: number; exit: number; rack: number }, shells: number, empty: boolean, since: number) {
    if (!this.live) return;
    const r = this.bank!.reload;
    const t0 = this.ctx!.currentTime - since;
    const parts: [ReloadPart, number, number, number][] = [];
    for (const step of shellStages(s, shells, !empty)) {
      const at = step.start, T = step.time;
      if (step.stage === 'shell') {
        const lead = this.recorded.has('reload.shellIn') ? SOUND_LEADS['reload.shellIn'] : MAG_SEAT;
        parts.push(['pouch', at + 0.1 * T, 0.25, 1.15], ['shellIn', at + 0.74 * T - lead, 0.4, 1]);
      } else if (step.stage === 'rack') {
        parts.push(['pumpBack', at + 0.44 * T, 0.43, 1.1], ['pumpHome', at + 0.67 * T, 0.42, 1.1]);
      }
    }
    const now = this.ctx!.currentTime;
    for (const [part, when, gain, rate] of parts) {
      if (t0 + when < now - 0.01) continue; // already heard
      this.reloadSounds.push(this.local(this.pick(r[part]), gain, { at: Math.max(now, t0 + when), wet: 0.06, rate: rate * rnd(0.97, 1.03) }));
    }
  }

  /** A bullet passing close to you, at its closest point: the supersonic crack. */
  bulletPass(at: Vec3) {
    if (!this.live) return;
    this.at(this.pick(this.bank!.crack), at, { gain: 0.75, ref: 1, range: 10 });
  }

  /** A bullet hitting the level at `at`, by what it hit (audioSynth.ts impact); sometimes it ricochets. */
  impact(surface: Surface, at: Vec3) {
    if (!this.live) return;
    const b = this.bank!;
    this.at(this.pick(b.impact[surface]), at, { gain: 0.55, ref: 3, range: 60 }); // full within 3 m, then -6 dB per doubling (as PR #30 tuned it)
    const ricochet = surface === 'metal' ? 0.3 : surface === 'stone' ? 0.15 : surface === 'masonry' ? 0.08 : 0;
    if (Math.random() < ricochet) this.at(this.pick(b.ricochet), at, { gain: 0.33, ref: 3, range: 60, delay: 0.008 });
  }

  /** A bullet striking another soldier at `at`. */
  bodyHit(at: Vec3, head: boolean) {
    if (!this.live) return;
    const b = this.bank!;
    this.at(this.pick(head ? b.headHit : b.bodyHit), at, { gain: 0.9, ref: 2, range: 45 });
  }

  /** You were hit: the blow, and your hearing jolted for a moment. */
  hurt(head: boolean) {
    if (!this.live) return;
    const ctx = this.ctx!;
    this.local(this.pick(this.bank!.hurt), 0.85);
    if (this.dead) return;
    this.deafen(head ? 900 : 2400, ctx.currentTime, head ? 1.2 : 0.35);
    if (head) this.ring(ctx.currentTime, 0.03, 1.4);
  }

  /** You died: you fall, and the world goes dull and distant until you respawn. */
  death() {
    if (!this.live) return;
    this.local(this.pick(this.bank!.bodyFall), 0.7);
    this.dead = true;
    this.deafen(650, this.ctx!.currentTime + 0.05, 0);
  }

  /** You are back in the fight: your hearing clears. */
  respawned() {
    this.dead = false;
    if (!this.ctx || !this.muffle) return;
    const t = this.ctx.currentTime;
    const f = this.muffle.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(Math.max(100, f.value), t);
    f.exponentialRampToValueAtTime(UNMUFFLED, t + 0.4);
  }

  /** A bot's voice comes from head height, followed by its kit striking the ground. */
  bodyFall(at: Vec3, bot: boolean, crouching: boolean) {
    if (!this.live) return;
    const b = this.bank!;
    if (bot) {
      const head: Vec3 = [at[0], at[1] + eyeHeight(crouching), at[2]];
      this.at(this.pick(b.botDeath), head, { gain: 0.63, ref: 3, range: 38, delay: 0.065, rate: rnd(0.92, 1.03) });
    }
    this.at(this.pick(b.bodyFall), at, { gain: 0.8, ref: 2, range: 40, delay: bot ? (crouching ? 0.23 : 0.36) : 0 });
  }

  /**
   * Reload sounds, timed to the hands over the reload time `T` (seconds) (Weapon.ts, each gun's
   * ReloadPlan). Only a reload from empty works the bolt or slide; a tactical reload keeps its
   * chambered round, and its magazine change is stretched (in at 0.68, then a palm tap).
   * - The rifle from empty: the release pressed as the magazine is flicked out (0.17), the hand in
   *   the pouch (0.27), the magazine seated (0.645), the charging handle drawn back (0.8) and the
   *   bolt slamming home (0.88). Once recorded, half the time that last pair is one recording of the
   *   whole rack (handle back and let fly), timed by its slam; the other half, the handle's latch
   *   lands with the bolt.
   * - The pistol from empty (Weapon.ts's plan since the reload was matched to its video): the
   *   magazine dropped (0.09), the pouch (0.26), the magazine in (0.55), the slide drawn back to
   *   the end of its travel (0.75) and let go (0.825).
   */
  reload(T: number, empty: boolean, weapon: WeaponId = 'rifle') {
    if (!this.live) return;
    const r = this.bank!.reload;
    const t0 = this.ctx!.currentTime;
    const pistol = weapon === 'pistol';
    const magOut: ReloadPart = pistol ? 'pistolMagRelease' : 'magRelease';
    const magIn: ReloadPart = pistol ? 'pistolMagIn' : 'magIn';
    if (weapon === 'mp5') {
      // As Weapon.ts' buildMp5 times it: the magazine pulled out (0.12), the pouch (0.27), the new
      // one seated (0.53), and from empty the cocking handle pulled back (0.7) and let fly (0.785)
      this.cancelReload();
      const parts: [ReloadPart, number, number][] = empty
        ? [[magOut, 0.12, 0.5], ['pouch', 0.27, 0.4], [magIn, 0.53, 0.55], ['chargeBack', 0.7, 0.5], ['boltHome', 0.785, 0.6], ['chargeHome', 0.79, 0.3]]
        : [[magOut, 0.15, 0.5], ['pouch', 0.35, 0.4], [magIn, 0.68, 0.55], ['tap', 0.75, 0.4]];
      for (const [part, when, gain] of parts) {
        const lead = this.recorded.has(`reload.${part}`) ? (SOUND_LEADS[`reload.${part}`] ?? 0) : part === magIn ? MAG_SEAT : 0;
        this.reloadSounds.push(this.local(this.pick(r[part]), gain, { at: t0 + Math.max(0, T * when - lead), wet: 0.06, rate: rnd(1.02, 1.08) }));
      }
      return;
    }
    if (weapon === 'sniper') {
      // Its magazine pulled out (0.12) and dropped, the pouch (0.27), the new one seated (0.5), and
      // from empty the bolt worked (RELOAD_BOLT)
      this.cancelReload();
      const parts: [ReloadPart, number, number][] = empty ? [[magOut, 0.12, 0.5], ['pouch', 0.27, 0.4], [magIn, 0.5, 0.55]] : [[magOut, 0.15, 0.5], ['pouch', 0.33, 0.4], [magIn, 0.68, 0.55], ['tap', 0.75, 0.4]];
      for (const [part, when, gain] of parts) {
        const lead = this.recorded.has(`reload.${part}`) ? (SOUND_LEADS[`reload.${part}`] ?? 0) : part === magIn ? MAG_SEAT : 0;
        this.reloadSounds.push(this.local(this.pick(r[part]), gain, { at: t0 + Math.max(0, T * when - lead), wet: 0.06, rate: rnd(0.9, 0.95) }));
      }
      if (empty) this.boltCycle(T * (RELOAD_BOLT[1] - RELOAD_BOLT[0]), T * RELOAD_BOLT[0]);
      return;
    }
    const rack: [ReloadPart, number, number][] =
      this.recorded.has('reload.rack') && Math.random() < 0.5
        ? [['rack', 0.88, 0.65]]
        : [
            ['chargeBack', 0.8, 0.5],
            ['boltHome', 0.88, 0.65],
            ['chargeHome', 0.88, 0.35],
          ];
    const parts: [ReloadPart, number, number][] = !empty
      ? [
          [magOut, pistol ? 0.115 : 0.18, 0.5],
          ['pouch', pistol ? 0.36 : 0.3, 0.4],
          [magIn, 0.68, 0.55],
          ['tap', 0.76, 0.45],
        ]
      : !pistol
        ? [[magOut, 0.17, 0.5], ['pouch', 0.27, 0.4], [magIn, 0.645, 0.55], ...rack]
        : [
            [magOut, 0.09, 0.5],
            ['pouch', 0.26, 0.4],
            [magIn, 0.55, 0.55],
            ['slideBack', 0.75, 0.5],
            ['slideHome', 0.825, 0.6],
          ];
    this.cancelReload();
    for (const [part, when, gain] of parts) {
      // A sound is timed by its moment (a magazine seating, the bolt or slide slamming home): MAG_SEAT
      // into a synthesized magazine, wherever the recording has it in a recorded one (SOUND_LEADS,
      // soundFiles.ts)
      const slot = `reload.${part}`;
      const lead = this.recorded.has(slot) ? (SOUND_LEADS[slot] ?? 0) : part === magIn ? MAG_SEAT : 0;
      this.reloadSounds.push(this.local(this.pick(r[part]), gain, { at: t0 + Math.max(0, T * when - lead), wet: 0.06 }));
    }
  }

  /** Silences the rest of a reload that was interrupted (switching weapons, dying). */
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

  /** Bringing up a gun, or a grenade. */
  weaponSwitch(grenade = false) {
    if (!this.live) return;
    const b = this.bank!;
    this.local(this.pick(grenade ? b.switchGrenade : b.switchGun), 0.45, { wet: 0.05 });
  }

  /** The trigger pulled on an empty chamber. */
  dryFire(weapon: WeaponId = 'rifle') {
    if (!this.live) return;
    const r = this.bank!.reload;
    this.local(this.pick(weapon === 'pistol' ? r.pistolDry : r.dry), 0.5, { wet: 0.05 });
  }

  /** The sniper scope's power ring turned (a step of zoom), or the gun brought up to the eye. */
  scopeClick() {
    if (!this.live) return;
    this.local(this.pick(this.bank!.reload.triggerReset), 0.2, { wet: 0.02, rate: rnd(1.25, 1.35) });
  }

  /** The trigger let go after firing: it resets with a small click under your finger. */
  triggerReset(weapon: WeaponId) {
    if (!this.live) return;
    const r = this.bank!.reload;
    this.local(this.pick(weapon === 'pistol' ? r.pistolTriggerReset : r.triggerReset), 0.3, { wet: 0.03 });
  }

  // ---- Movement -----------------------------------------------------------------------

  /** Local and remote steps follow the animated boot contact. Crouching quiets the tread
   * and keeps the player's kit still. */
  footstep(surface: Surface, pace: Pace, at?: Vec3) {
    if (!this.live) return;
    const b = this.bank!;
    const run = pace === 'sprint', quiet = pace === 'crouch';
    const step = this.pick((run ? b.runStep : b.footstep)[surface]);
    const rate = quiet ? rnd(0.85, 0.94) : rnd(0.94, 1.06);
    if (at) {
      this.at(step, at, { gain: quiet ? 0.18 : run ? 0.75 : 0.45, ref: 2, range: quiet ? 12 : 35, rate });
      if (run) this.at(this.pick(b.gear), at, { gain: 0.2, ref: 2, range: 16, delay: 0.045 });
    } else {
      this.local(step, quiet ? 0.085 : run ? 0.3 : 0.2, { rate, wet: 0.04 });
      if (!quiet) this.local(this.pick(b.gear), run ? 0.11 : 0.045, { at: this.ctx!.currentTime + rnd(0.03, 0.07), rate: rnd(0.91, 1.09), wet: 0.02 });
    }
  }

  /** Landing from a jump or a fall. */
  jumpLand(surface: Surface) {
    if (!this.live) return;
    const b = this.bank!;
    this.local(this.pick(b.landing[surface]), 0.45, { wet: 0.05 });
    this.local(this.pick(b.gear), 0.19, { at: this.ctx!.currentTime + 0.06 });
  }

  // ---- Things falling --------------------------------------------------------------

  /** A spent casing landing at `at` (brass rings on hard ground; a dull tick on sand). */
  casing(at: Vec3, gun: WeaponId, surface: Surface, speed: number) {
    if (!this.live) return;
    const b = this.bank!;
    const soft = surface === 'sand';
    const takes = soft ? b.casingSand : gun === 'shotgun' ? b.hull : b.casing[ACTION_OF[gun]];
    const level = soft ? 0.3 : gun === 'shotgun' ? 0.3 : surface === 'metal' ? 0.57 : 0.5;
    const gain = level * Math.min(1, speed / 5);
    const rate = gun === 'sniper' ? rnd(0.76, 0.84) : rnd(0.96, 1.04);
    this.at(this.pick(takes), at, { gain, ref: 1, range: 14, rate, cutoff: surface === 'wood' ? 4800 : undefined });
  }

  /** A magazine landing at `at`. */
  magDrop(at: Vec3, surface: Surface, speed: number, kind: Extract<DebrisKind, `${string}Mag`>) {
    if (!this.live) return;
    const pitch = { rifleMag: 0.93, pistolMag: 1.15, sniperMag: 0.85, mp5Mag: 1.04 }[kind];
    const gain = (surface === 'sand' ? 0.38 : 0.55) * Math.min(1, speed / 4);
    this.at(this.pick(this.bank!.magDrop[surface]), at, { gain, ref: 1, range: 20, rate: pitch * rnd(0.97, 1.03) });
  }

  /** A grenade's lever landing at `at`: a light tink (deeper than brass), or a tick on sand. */
  spoonLand(at: Vec3, surface: Surface) {
    if (!this.live) return;
    const b = this.bank!;
    this.at(this.pick(surface === 'sand' ? b.casingSand : b.casing.rifle), at, { gain: 0.3, ref: 1, range: 14, rate: rnd(0.5, 0.6) });
  }

  // ---- The HUD ----------------------------------------------------------------------

  hitmarker(head: boolean) {
    if (!this.live) return;
    const b = this.bank!;
    this.local(head ? b.headTick[0] : b.hitTick[0], 0.32, { ui: true, rate: 1 });
  }

  killConfirm() {
    if (!this.live) return;
    this.local(this.bank!.killTick[0], 0.32, { ui: true, rate: 1 });
  }

  // ---- Grenades -----------------------------------------------------------------------

  /** You draw the pin, `after` seconds from now. */
  pinPull(after = 0) {
    if (!this.live) return;
    this.local(this.pick(this.bank!.pinPull), 0.5, { at: this.ctx!.currentTime + after, wet: 0.04 });
  }

  /** Your arm swinging through a throw. */
  throwSwish(style: ThrowStyle) {
    if (!this.live) return;
    const b = this.bank!;
    this.local(this.pick(style === 'far' ? b.swishFar : b.swishNear), 0.4, { wet: 0.02 });
  }

  /** A grenade's lever springing off as it is thrown: yours (`at` null), or another soldier's at `at`. */
  spoonRelease(at: Vec3 | null) {
    if (!this.live) return;
    const buf = this.pick(this.bank!.spoon);
    if (at) this.at(buf, at, { gain: 0.5, ref: 1.5, range: 25 });
    else this.local(buf, 0.45, { wet: 0.05 });
  }

  /** A grenade bouncing at `at`, hitting at `speed` m/s, off `surface`. */
  grenadeBounce(at: Vec3, speed: number, surface: Surface) {
    if (!this.live) return;
    const gain = Math.min(1, speed / 8) * 0.9;
    this.at(this.pick(this.bank!.bounce[surface]), at, { gain, ref: 2, range: 45, rate: rnd(0.94, 1.06) });
  }

  /**
   * A grenade going off at `at`. Close, it is deafening: the world muffled and your ears ringing,
   * for longer the closer you were.
   */
  explosion(at: Vec3) {
    if (!this.live) return;
    const b = this.bank!;
    const d = this.distance(at);
    const layers = (dist: number) => {
      const near = 1 - smoothstep(25, 110, dist);
      const far = smoothstep(15, 80, dist);
      const out: [AudioBuffer, number, number][] = [];
      if (near > 0.01) out.push([this.pick(b.explosion), 1.4 * near, 0.3]);
      if (far > 0.01) out.push([this.pick(b.explosionFar), 1.5 * far, 0.3]);
      return out;
    };
    const blocked = this.blockedAt(at, d);
    for (const [buf, g, wet] of layers(d)) this.at(buf, at, { gain: g, ref: 6, range: 700, rate: rnd(0.95, 1.05), wet, blocked });
    this.echoes([at[0], Math.max(at[1], 1), at[2]], 1, 6, 700, layers); // traced from the fireball, a metre up, not from the grenade on the ground
    const k = 1 - d / 14;
    if (k > 0 && !this.dead) {
      const arrive = this.ctx!.currentTime + Math.min(MAX_DELAY, d / SPEED_OF_SOUND) + 0.04;
      this.deafen(2500 - 2150 * k, arrive, 1.5 + 3.5 * k);
      this.ring(arrive, 0.02 + 0.06 * k, 2 + 3 * k);
    }
  }
}
