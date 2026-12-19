// Every sound in the game, built sample by sample. Recordings (soundFiles.ts) replace many of them
// once loaded; these stand in until then, and stay for the rest. Each is layered the way a sound
// designer layers a recording: a gunshot is the muzzle blast's pressure wave, its crack, the bark
// of the gas, the low boom and, for your own gun, the bolt or slide cycling; a footstep on sand is
// a heel and a toe, each a soft thud and a crunch of grains. Ringing parts (steel, brass, wood)
// are sums of decaying sine "modes" at the object's own frequencies. Each sound comes in a few
// variants so repeats don't sound the same. Plain arithmetic on Float32Arrays (no Web Audio), so
// it is quick and comes out the same every time; Audio.ts turns the results into AudioBuffers.
import type { WeaponId } from '../../shared/constants';
import type { Surface } from './surfaces';

export type Mono = Float32Array;
type FilterType = 'lowpass' | 'highpass' | 'bandpass';
type Freq = number | [number, number];

/** A seeded random number generator (mulberry32), so a variant is the same every time. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The building blocks: noise, filters, envelopes, ringing modes and pressure waves. */
class Synth {
  private r = rng(1);
  constructor(readonly sr: number) {}

  seed(s: number) {
    this.r = rng(s);
  }
  rand(a = 0, b = 1) {
    return a + this.r() * (b - a);
  }
  buf(sec: number): Mono {
    return new Float32Array(Math.max(1, Math.round(sec * this.sr)));
  }
  noise(sec: number): Mono {
    const x = this.buf(sec);
    for (let i = 0; i < x.length; i++) x[i] = this.r() * 2 - 1;
    return x;
  }

  /**
   * Filters `x` in place (a biquad, as in the Web Audio API). `f`: a frequency, or [from, to]
   * swept exponentially over `sweep` seconds (default: the whole buffer).
   */
  filter(x: Mono, type: FilterType, f: Freq, q = 0.707, sweep?: number): Mono {
    const sr = this.sr;
    let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
    const set = (freq: number) => {
      const w = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
      const c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
      if (type === 'lowpass') {
        b0 = (1 - c) / 2;
        b1 = 1 - c;
        b2 = b0;
      } else if (type === 'highpass') {
        b0 = (1 + c) / 2;
        b1 = -(1 + c);
        b2 = b0;
      } else {
        b0 = al;
        b1 = 0;
        b2 = -al;
      }
      b0 /= a0;
      b1 /= a0;
      b2 /= a0;
      a1 = (-2 * c) / a0;
      a2 = (1 - al) / a0;
    };
    const [f0, f1] = typeof f === 'number' ? [f, f] : f;
    const span = Math.max(1, Math.round((sweep ?? x.length / sr) * sr));
    set(f0);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      if (f0 !== f1 && (i & 31) === 0) set(f0 * Math.pow(f1 / f0, Math.min(1, i / span)));
      const xi = x[i];
      const y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = xi;
      y2 = y1;
      y1 = y;
      x[i] = y;
    }
    return x;
  }

  /** Shapes `x` in place: silent before `start`, rising over `attack`, then dying away (time constant `tau`), all in seconds. */
  env(x: Mono, attack: number, tau: number, start = 0): Mono {
    const sr = this.sr;
    for (let i = 0; i < x.length; i++) {
      const t = i / sr - start;
      if (t < 0) x[i] = 0;
      else x[i] *= (attack > 0 && t < attack ? t / attack : 1) * Math.exp(-Math.max(0, t - attack) / tau);
    }
    return x;
  }

  /** Multiplies `x` by `m` sample by sample. */
  mul(x: Mono, m: Mono): Mono {
    for (let i = 0; i < x.length; i++) x[i] *= m[i] ?? 0;
    return x;
  }

  /** Adds `src` into `dst` from `at` seconds, times `gain`. */
  mix(dst: Mono, src: Mono, at = 0, gain = 1): Mono {
    const i0 = Math.round(at * this.sr);
    const n = Math.min(src.length, dst.length - i0);
    for (let i = 0; i < n; i++) dst[i0 + i] += src[i] * gain;
    return dst;
  }

  /** A burst of filtered noise added at `at`: rising over `attack`, dying with `tau` (seconds). */
  burst(dst: Mono, at: number, type: FilterType, f: Freq, q: number, amp: number, attack: number, tau: number) {
    const len = Math.min(attack + tau * 7, dst.length / this.sr - at);
    if (len <= 0) return;
    const n = this.noise(len);
    this.filter(n, type, f, q);
    this.env(n, attack, tau);
    this.mix(dst, n, at, amp);
  }

  /**
   * A ringing mode: a sine at `f` Hz from `at`, dying with time constant `tau` (s). `glide`: its
   * pitch at the end as a share of `f` (a thump that drops, a whine that falls).
   */
  mode(dst: Mono, at: number, f: number, amp: number, tau: number, glide = 1) {
    const sr = this.sr;
    const i0 = Math.round(at * sr);
    const n = Math.min(dst.length - i0, Math.round(tau * 7 * sr));
    let ph = this.rand(0, Math.PI * 2);
    for (let i = 0; i < n; i++) {
      const fr = glide === 1 ? f : f * Math.pow(glide, i / n);
      ph += (2 * Math.PI * fr) / sr;
      dst[i0 + i] += amp * Math.sin(ph) * Math.exp(-i / sr / tau) * Math.min(1, i / 16);
    }
  }

  /** A low thump falling from `f0` to `f1` Hz. */
  thump(dst: Mono, at: number, f0: number, f1: number, amp: number, tau: number) {
    this.mode(dst, at, f0, amp, tau, f1 / f0);
  }

  /** A whine falling from `f0` to `f1` Hz over `len` s, with a wobble (a ricochet, a fragment). */
  whine(dst: Mono, at: number, f0: number, f1: number, len: number, amp: number) {
    const sr = this.sr;
    const i0 = Math.round(at * sr);
    const n = Math.min(dst.length - i0, Math.round(len * sr));
    const wob = this.rand(25, 40);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n, t = i / sr;
      const fr = f0 * Math.pow(f1 / f0, u) * (1 + 0.025 * Math.sin(2 * Math.PI * wob * t));
      ph += (2 * Math.PI * fr) / sr;
      dst[i0 + i] += amp * Math.sin(ph) * Math.min(1, t / 0.004) * Math.pow(1 - u, 1.5);
    }
  }

  /**
   * A pressure wave: up sharply, down well past zero, back (an N-wave), `len` s long. The front of
   * a muzzle blast, a supersonic bullet's crack or a grenade's blast.
   */
  nwave(dst: Mono, at: number, len: number, amp: number) {
    const i0 = Math.round(at * this.sr);
    const n = Math.round(len * this.sr);
    for (let i = 0; i < n && i0 + i < dst.length; i++) {
      const u = i / n;
      dst[i0 + i] += amp * (u < 0.08 ? u / 0.08 : u < 0.75 ? 1 - (2 * (u - 0.08)) / 0.67 : -1 + (u - 0.75) / 0.25);
    }
  }

  /** `count` tiny clicks from `at` over `over` s, thicker at first (grit, grains, falling chips). */
  grit(dst: Mono, at: number, over: number, count: number, amp: number, lo: number, hi: number) {
    for (let i = 0; i < count; i++) {
      const u = Math.pow(this.r(), 1.6);
      this.burst(dst, at + u * over, 'bandpass', this.rand(lo, hi), 3, amp * (1 - u * 0.8) * this.rand(0.3, 1), 0.0002, this.rand(0.001, 0.003));
    }
  }

  /** A slow random swell, `len` s: values between 1 - depth and 1 changing about `rate` times a second. */
  wobble(len: number, rate: number, depth: number): Mono {
    const x = this.buf(len);
    const pts = Array.from({ length: Math.ceil(len * rate) + 2 }, () => 1 - depth * this.r());
    for (let i = 0; i < x.length; i++) {
      const u = (i / this.sr) * rate;
      const k = Math.floor(u);
      let f = u - k;
      f = f * f * (3 - 2 * f);
      x[i] = pts[k] * (1 - f) + pts[k + 1] * f;
    }
    return x;
  }

  /** Soft saturation, as a loud sound pushes a microphone and its preamp. */
  saturate(x: Mono, drive: number): Mono {
    const k = Math.tanh(drive);
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * drive) / k;
    return x;
  }

  /** Fades the last `sec` s out (so nothing ends on a click). */
  fadeOut(x: Mono, sec: number): Mono {
    const n = Math.min(x.length, Math.round(sec * this.sr));
    for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
    return x;
  }

  /** Scales `x` so its loudest sample is `peak`. */
  normalize(x: Mono, peak = 0.9): Mono {
    let m = 0;
    for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
    if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
    return x;
  }

  // ---- Shared pieces ----------------------------------------------------------------

  /** A small metal click (a magazine catch, a trigger, a lever): a tick and two bright modes. */
  click(x: Mono, at: number, f: number, amp: number) {
    this.burst(x, at, 'highpass', 3000, 0.7, 0.5 * amp, 0.0001, 0.0015);
    this.mode(x, at, f * this.rand(0.97, 1.03), 0.35 * amp, 0.008);
    this.mode(x, at, f * 1.62 * this.rand(0.97, 1.03), 0.2 * amp, 0.005);
  }

  /** Steel parts slamming together (a bolt or slide going home): a sharp tick, ringing steel, a knock. */
  clack(x: Mono, at: number, f: number, amp: number) {
    this.burst(x, at, 'highpass', 1500, 0.7, 0.45 * amp, 0.0001, 0.004);
    this.mode(x, at, f, 0.5 * amp, 0.03);
    this.mode(x, at, f * 2.1, 0.3 * amp, 0.02);
    this.mode(x, at, f * 3.4, 0.2 * amp, 0.012);
    this.thump(x, at, 210, 120, 0.3 * amp, 0.02);
  }

  /** Metal sliding on metal (a magazine in its well, a slide drawn back): a rough, narrow hiss. */
  scrape(x: Mono, at: number, len: number, f: number, amp: number) {
    const n = this.noise(len);
    this.filter(n, 'bandpass', [f, f * 1.3], 2.5);
    this.env(n, len * 0.3, len * 0.35);
    this.mul(n, this.wobble(len, 120, 0.7));
    this.mix(x, n, at, amp);
  }

  /** Cloth and webbing moving (a hand in a pouch, a weapon swung round). */
  rustle(x: Mono, at: number, len: number, amp: number) {
    const n = this.noise(len);
    this.filter(n, 'bandpass', 1700, 0.5);
    this.env(n, len * 0.3, len * 0.35);
    this.mul(n, this.wobble(len, 30, 0.9));
    this.mix(x, n, at, amp);
  }
}

// ---- Recipes ------------------------------------------------------------------------

type Gun = 'rifle' | 'pistol';

/**
 * A gunshot as heard close by: the muzzle blast's pressure front, its crack, the bark of the
 * escaping gas and a short low concussion. A long pure sine here sounds like a drum machine
 * under automatic fire, so most of the weight comes from turbulent air.
 */
function gunshot(s: Synth, gun: WeaponId): Mono {
  const rifle = gun !== 'pistol' && gun !== 'mp5';
  const decay = { rifle: 0.075, sniper: 0.115, shotgun: 0.095, pistol: 0.04, mp5: 0.032 }[gun];
  const x = s.buf(rifle ? 0.8 : 0.55);
  s.nwave(x, 0, gun === 'shotgun' ? 0.0038 : rifle ? 0.0022 : 0.0016, 1);
  s.burst(x, 0, 'lowpass', rifle ? 9000 : 11000, 0.7, 0.9, 0.0002, rifle ? 0.005 : 0.0035);
  s.burst(x, 0, 'highpass', 2500, 0.7, 0.35, 0.0001, 0.0018);
  s.burst(x, 0.0005, 'bandpass', [rifle ? 1250 : 1900, 650], 0.8, 0.85, 0.001, rifle ? 0.026 : 0.016);
  s.burst(x, 0, 'lowpass', [rifle ? 800 : 1300, 140], 0.7, 2.4, 0.0015, decay);
  s.thump(x, 0, rifle ? s.rand(92, 108) : s.rand(160, 180), rifle ? 40 : 60, 0.55, decay * 0.3);
  s.burst(x, 0.002, 'highpass', 5000, 0.7, 0.12, 0.002, 0.03);
  s.saturate(x, 2.2);
  s.fadeOut(x, 0.1);
  return s.normalize(x, 0.95);
}

/**
 * A gunshot far off: the crack is gone (the air has soaked up the highs), leaving a dull pop and
 * a boom that rolls on, with echoes coming back off the walls and dunes.
 */
function gunshotFar(s: Synth, gun: WeaponId): Mono {
  const rifle = gun !== 'pistol' && gun !== 'mp5';
  const x = s.buf(2.4);
  s.burst(x, 0, 'lowpass', rifle ? 1800 : 2400, 0.7, 0.8, 0.001, 0.012);
  s.burst(x, 0, 'lowpass', [500, 120], 0.8, 1.8, 0.004, rifle ? 0.14 : 0.1);
  s.thump(x, 0, s.rand(85, 125), 35, 0.28, 0.035);
  const tail = s.noise(2.3);
  s.filter(tail, 'lowpass', 300, 0.6);
  s.env(tail, 0.06, 0.55);
  s.mul(tail, s.wobble(2.3, 9, 0.8));
  s.mix(x, tail, 0.03, 0.55);
  s.burst(x, s.rand(0.2, 0.3), 'lowpass', 700, 0.7, 0.35, 0.003, 0.05);
  s.burst(x, s.rand(0.5, 0.7), 'lowpass', 500, 0.7, 0.2, 0.004, 0.07);
  s.fadeOut(x, 0.4);
  return s.normalize(x, 0.9);
}

/** Short bursts beyond the arena, including the last shot's trailing echoes. */
function distantBurst(s: Synth): Mono {
  const x = s.buf(2.6);
  const interval = s.rand(0.065, 0.115);
  const count = Math.floor(s.rand(3, 6));
  const shot = gunshotFar(s, 'mp5');
  for (let i = 0; i < count; i++) s.mix(x, shot, i * interval, s.rand(0.65, 1));
  return s.normalize(s.fadeOut(x, 0.3));
}

/** Your own gun's action cycling after a shot: the bolt or slide slamming back, then home. */
function action(s: Synth, gun: Gun): Mono {
  const rifle = gun === 'rifle';
  const x = s.buf(0.16);
  const back = rifle ? 0.028 : 0.018;
  const home = back + (rifle ? 0.035 : 0.028);
  const modes: [number, number, number][] = rifle
    ? [[1650, 0.5, 0.012], [2950, 0.35, 0.009], [4700, 0.25, 0.006], [6300, 0.15, 0.004]]
    : [[2100, 0.45, 0.01], [3600, 0.3, 0.007], [5600, 0.2, 0.005]];
  s.burst(x, back, 'highpass', 2500, 0.7, 0.4, 0.0002, 0.002);
  for (const [f, a, tau] of modes) s.mode(x, back, f * s.rand(0.97, 1.03), a, tau);
  s.burst(x, home, 'bandpass', 1800, 1.2, 0.5, 0.0002, 0.004);
  for (const [f, a, tau] of modes) s.mode(x, home, f * 0.9 * s.rand(0.97, 1.03), a * 0.8, tau);
  s.fadeOut(x, 0.03);
  return s.normalize(x, 0.9);
}

/** A supersonic bullet passing close: its sharp crack, then the air whipping behind it. */
function crack(s: Synth): Mono {
  const x = s.buf(0.3);
  s.nwave(x, 0, 0.0007, 1);
  s.burst(x, 0, 'highpass', 3000, 0.7, 0.5, 0.0001, 0.0012);
  s.burst(x, 0.002, 'bandpass', [4200, 1300], 2.5, 0.35, 0.004, 0.06);
  s.fadeOut(x, 0.05);
  return s.normalize(x, 0.9);
}

/** A glancing impact with a brief tumbling whistle in the spray of fragments. */
function ricochet(s: Synth): Mono {
  const x = s.buf(0.45);
  const f = s.rand(2400, 3800);
  const len = s.rand(0.09, 0.29);
  s.whine(x, 0, f, f * s.rand(0.35, 0.65), len, 0.18);
  s.mul(x, s.wobble(0.45, 80, 0.85));
  s.burst(x, 0, 'bandpass', [f, f * 0.3], 2, 0.8, 0.001, 0.065);
  s.grit(x, 0.004, 0.18, 12, 0.24, 2000, 7500);
  s.fadeOut(x, 0.08);
  return s.normalize(x, 0.9);
}

/**
 * A bullet hitting the level, by what it hits (surfaces.ts):
 * - metal (containers): a bright tick, the steel panel ringing (inharmonic partials, the higher
 *   ones dying first) over the container's hollow boom
 * - wood (crates): a dull thunk and splinters crackling
 * - stone (concrete walls, barriers): a hard crack and a short ping, chips, then grit trickling down
 * - masonry (block walls): a duller crack and a thud, and a longer crumble
 * - sand (sandbags, the ground): a soft thud, a spray of sand and grains pattering down
 */
function impact(s: Synth, surface: Surface): Mono {
  const x = s.buf(surface === 'metal' ? 0.9 : 0.5);
  switch (surface) {
    case 'metal': {
      s.burst(x, 0, 'highpass', 3200, 0.7, 0.8, 0.0001, 0.002);
      const f0 = s.rand(360, 620);
      for (const [k, a, tau] of [[1, 0.3, 0.17], [2.32, 0.22, 0.12], [4.25, 0.18, 0.08], [6.63, 0.11, 0.05], [8.9, 0.06, 0.03]]) {
        s.mode(x, 0, f0 * k * s.rand(0.98, 1.02), a, tau * s.rand(0.8, 1.2));
        s.burst(x, 0, 'bandpass', f0 * k, 6, 0.85, 0.0004, tau);
      }
      s.burst(x, 0.002, 'lowpass', 480, 1, 1.9, 0.001, 0.09);
      s.grit(x, 0.007, 0.19, 9, 0.28, 1800, 6800);
      break;
    }
    case 'wood':
      s.burst(x, 0, 'lowpass', [1500, 300], 0.8, 1, 0.0005, 0.03);
      s.mode(x, 0, s.rand(170, 230), 0.6, 0.06);
      s.mode(x, 0, s.rand(380, 460), 0.3, 0.04);
      s.mode(x, 0, s.rand(700, 820), 0.15, 0.025);
      s.grit(x, 0.002, 0.07, 7, 0.3, 2500, 5200);
      break;
    case 'stone':
      s.burst(x, 0, 'highpass', 1800, 0.7, 1, 0.0001, 0.006);
      s.mode(x, 0, s.rand(2300, 3000), 0.3, 0.02);
      s.burst(x, 0, 'bandpass', 900, 1, 0.4, 0.0005, 0.012);
      s.grit(x, 0.01, 0.3, 10, 0.15, 1500, 4200);
      s.burst(x, 0.02, 'lowpass', 2500, 0.7, 0.1, 0.02, 0.12);
      break;
    case 'masonry':
      s.burst(x, 0, 'bandpass', 1400, 1.2, 1, 0.0002, 0.012);
      s.burst(x, 0, 'lowpass', 500, 0.7, 0.6, 0.001, 0.04);
      s.burst(x, 0.03, 'lowpass', 1800, 0.7, 0.18, 0.02, 0.15);
      s.grit(x, 0.02, 0.38, 14, 0.15, 1200, 3600);
      break;
    case 'sand':
      s.burst(x, 0, 'lowpass', 320, 0.7, 1, 0.0008, 0.04);
      s.burst(x, 0, 'bandpass', s.rand(380, 520), 0.8, 1.4, 0.0004, 0.023);
      s.burst(x, 0.003, 'bandpass', 2500, 0.7, 0.18, 0.01, 0.08);
      s.grit(x, 0.02, 0.35, 22, 0.06, 2500, 6000);
      break;
  }
  s.fadeOut(x, 0.05);
  return s.normalize(x, 0.9);
}

/** A bullet striking a soldier: a heavy, wet thwack. A headshot adds the crack of the helmet. */
function bodyHit(s: Synth, head: boolean): Mono {
  const x = s.buf(0.3);
  s.burst(x, 0, 'lowpass', 1100, 0.7, 1, 0.0005, 0.02);
  s.thump(x, 0, s.rand(140, 160), 75, 0.8, 0.035);
  s.burst(x, 0.001, 'bandpass', 1700, 1.5, 0.45, 0.0005, 0.01);
  if (head) {
    s.burst(x, 0, 'highpass', 2600, 0.7, 0.6, 0.0001, 0.003);
    s.mode(x, 0, s.rand(2700, 3100), 0.25, 0.03);
    s.mode(x, 0, s.rand(4400, 4800), 0.12, 0.02);
  }
  s.fadeOut(x, 0.04);
  return s.normalize(x, 0.9);
}

/** You being hit: the blow felt through your own body, close and low, and your kit jolting. */
function hurt(s: Synth): Mono {
  const x = s.buf(0.45);
  s.burst(x, 0, 'lowpass', 450, 0.7, 1, 0.001, 0.05);
  s.thump(x, 0, 80, 38, 1, 0.1);
  s.burst(x, 0.002, 'bandpass', 2800, 0.6, 0.15, 0.003, 0.05);
  s.fadeOut(x, 0.06);
  return s.normalize(x, 0.9);
}

/** A short, breathy grunt when voice recordings aren't available. Pass a rough pulse train
 * through two vowel resonances and let the voice break up into an exhale. */
function botDeath(s: Synth): Mono {
  const x = s.buf(0.54);
  const throat = s.noise(0.54);
  const pitch = s.rand(115, 170);
  let phase = 0;
  for (let i = 0; i < throat.length; i++) {
    const t = i / s.sr;
    phase += (pitch * (1 - 0.85 * t) + s.rand(-25, 25)) / s.sr;
    const pulse = Math.exp(-12 * (phase % 1));
    throat[i] = pulse * Math.max(0, 1 - 3.5 * t) + 0.09 * throat[i];
  }
  s.mix(x, s.filter(throat.slice(), 'bandpass', [590, 330], 4));
  s.mix(x, s.filter(throat, 'bandpass', [1250, 920], 6), 0, 0.48);
  s.mul(x, s.wobble(0.54, 38, 0.5));
  return s.normalize(s.fadeOut(s.env(x, 0.04, 0.18), 0.12));
}

/** A soldier falling: the body hitting the ground, then the limbs, the kit clattering and the rifle. */
function bodyFall(s: Synth): Mono {
  const x = s.buf(1);
  s.burst(x, 0, 'lowpass', [400, 150], 0.7, 1, 0.004, 0.07);
  s.thump(x, 0, 90, 45, 0.8, 0.08);
  s.burst(x, 0.13, 'lowpass', 300, 0.7, 0.55, 0.003, 0.05);
  for (let i = 0; i < 5; i++) {
    const at = s.rand(0.05, 0.4), f = s.rand(1800, 3500);
    s.mode(x, at, f, 0.15, 0.01);
    s.mode(x, at, f * 1.6, 0.08, 0.008);
    s.burst(x, at, 'highpass', 3000, 0.7, 0.1, 0.0001, 0.002);
  }
  const gunAt = s.rand(0.18, 0.26);
  for (const [f, a, tau] of [[950, 0.3, 0.05], [2250, 0.2, 0.03], [3900, 0.12, 0.02]]) s.mode(x, gunAt, f * s.rand(0.95, 1.05), a, tau);
  s.burst(x, gunAt, 'bandpass', 1200, 1, 0.3, 0.0002, 0.01);
  s.burst(x, 0.02, 'lowpass', 2500, 0.7, 0.12, 0.02, 0.12);
  s.fadeOut(x, 0.1);
  return s.normalize(x, 0.9);
}

/** A footstep, heel then toe, on what you stand on. */
function footstep(s: Synth, surface: Surface, pace: 'walk' | 'run' | 'land' = 'walk'): Mono {
  const x = s.buf(surface === 'metal' ? 0.6 : 0.34);
  const toe = pace === 'run' ? s.rand(0.022, 0.045) : s.rand(0.043, 0.085);
  if (pace === 'land') s.burst(x, 0.008, 'lowpass', 190, 0.9, 3.6, 0.004, 0.065);
  // Weight going onto the heel, rubber flexing, then the tread dragging across loose dirt.
  const soft = surface === 'sand';
  s.burst(x, 0, 'lowpass', s.rand(170, 270), 0.9, 2.4, 0.002, 0.038);
  const scuff = s.noise(0.21);
  s.filter(scuff, 'bandpass', soft ? [750, 2300] : [500, 1400], 0.8);
  s.mul(scuff, s.wobble(0.21, 95, 0.95));
  s.mix(x, s.env(scuff, s.rand(0.026, 0.06), 0.05), toe * 0.65, soft ? 0.42 : 0.2);
  for (const [at, a] of [[0, 1], [toe, s.rand(0.38, 0.72)]]) {
    switch (surface) {
      case 'sand':
        s.burst(x, at, 'bandpass', s.rand(900, 1400), 0.6, 0.5 * a, 0.004, 0.025);
        s.burst(x, at, 'lowpass', 220, 0.7, 0.45 * a, 0.002, 0.02);
        s.grit(x, at, 0.06, 22, 0.3 * a, 2000, 6000);
        break;
      case 'stone':
      case 'masonry':
        s.burst(x, at, 'highpass', 1800, 0.7, 0.35 * a, 0.0003, 0.003);
        s.burst(x, at, 'bandpass', 2200, 0.8, 0.4 * a, 0.002, 0.012);
        s.burst(x, at, 'lowpass', 300, 0.7, 0.5 * a, 0.001, 0.02);
        s.grit(x, at, 0.04, 6, 0.25 * a, 2500, 6000); // grit under the boot
        break;
      case 'wood':
        s.mode(x, at, s.rand(200, 240), 0.5 * a, 0.035);
        s.mode(x, at, s.rand(440, 520), 0.3 * a, 0.02);
        s.burst(x, at, 'lowpass', 900, 0.7, 0.5 * a, 0.001, 0.02);
        break;
      case 'metal':
        s.mode(x, at, s.rand(150, 175), 0.36 * a, 0.08);
        s.burst(x, at, 'bandpass', s.rand(340, 400), 3, 2 * a, 0.002, 0.07);
        s.mode(x, at, s.rand(600, 700), 0.2 * a, 0.04);
        s.burst(x, at, 'lowpass', 700, 0.7, 0.45 * a, 0.001, 0.02);
        s.burst(x, at, 'highpass', 2500, 0.7, 0.15 * a, 0.0002, 0.002);
        break;
    }
  }
  s.fadeOut(x, 0.03);
  return s.normalize(x, 0.9);
}

/** Kit rattling on a running soldier: buckles, magazines in their pouches, webbing. */
function gear(s: Synth): Mono {
  const x = s.buf(0.3);
  for (let i = 0; i < 6; i++) {
    const at = s.rand(0, 0.12);
    s.mode(x, at, s.rand(2500, 5500), s.rand(0.1, 0.25), s.rand(0.004, 0.012));
    s.burst(x, at, 'highpass', 4000, 0.7, 0.08, 0.0002, 0.0015);
  }
  s.burst(x, 0, 'bandpass', 2800, 0.5, 0.25, 0.02, 0.05);
  s.fadeOut(x, 0.04);
  return s.normalize(x, 0.8);
}

/** The parts of a reload, each its own sound, so they can be timed to the hands (the pistol's magazine and trigger have their own). */
const RELOAD_PARTS = ['magRelease', 'pouch', 'magIn', 'tap', 'chargeBack', 'boltHome', 'slideBack', 'slideHome', 'dry', 'pistolMagRelease', 'pistolMagIn', 'pistolDry'] as const;
/**
 * The gun sounds added later: the rifle's charging handle drawn back and let fly in one go, the
 * handle latching home, and each gun's trigger resetting as it is let go after a shot. They are
 * made after every other sound, from seeds of their own, so adding them changed none of the rest.
 */
const LATER_PARTS = ['rack', 'chargeHome', 'triggerReset', 'pistolTriggerReset', 'boltLift', 'boltBack', 'boltForward', 'pumpBack', 'pumpHome', 'shellIn'] as const;
export type ReloadPart = (typeof RELOAD_PARTS)[number] | (typeof LATER_PARTS)[number];
/** When the magazine seats in a magIn sound (it slides in first). */
export const MAG_SEAT = 0.06;
/** When the bolt slams home in a rack sound (after the handle's pull). */
const RACK_SLAM = 0.2;

function reloadPart(s: Synth, part: ReloadPart): Mono {
  const x = s.buf(part === 'pouch' ? 0.3 : part === 'rack' ? 0.45 : 0.25);
  switch (part) {
    case 'boltLift':
      s.clack(x, 0.01, 1450, 0.65);
      break;
    case 'boltBack':
    case 'boltForward':
    case 'pumpBack':
    case 'pumpHome': {
      const back = part === 'boltBack' || part === 'pumpBack';
      s.scrape(x, 0, 0.12, back ? 1600 : 2100, 0.75);
      s.clack(x, 0.12, back ? 850 : 1100, 0.9);
      break;
    }
    case 'shellIn':
      s.scrape(x, 0, MAG_SEAT, 1250, 0.45);
      s.click(x, MAG_SEAT, 1750, 1);
      break;
    case 'magRelease': // the catch pressed, the magazine sliding out of the well
      s.click(x, 0, 2600, 1);
      s.scrape(x, 0.01, 0.07, 2000, 0.4);
      break;
    case 'pistolMagRelease': // the same, smaller: a polymer frame and a short magazine
      s.click(x, 0, 3300, 1);
      s.scrape(x, 0.008, 0.045, 2600, 0.35);
      break;
    case 'pistolMagIn':
      s.scrape(x, 0, MAG_SEAT, 2400, 0.35);
      s.click(x, MAG_SEAT, 2100, 1.1);
      s.thump(x, MAG_SEAT, 320, 190, 0.25, 0.012);
      break;
    case 'pistolDry': // a striker falling on nothing: lighter than the rifle's hammer
      s.click(x, 0, 4100, 0.9);
      break;
    case 'pouch': // a hand in a magazine pouch
      s.rustle(x, 0, 0.2, 0.6);
      s.grit(x, 0.02, 0.12, 12, 0.12, 3000, 7000);
      break;
    case 'magIn': // the magazine slid up the well, then the catch snapping into it
      s.scrape(x, 0, MAG_SEAT, 1800, 0.45);
      s.click(x, MAG_SEAT, 1500, 1.2);
      s.thump(x, MAG_SEAT, 260, 150, 0.35, 0.015);
      break;
    case 'tap': // the palm slapping the magazine home
      s.burst(x, 0, 'lowpass', 700, 0.7, 0.8, 0.0005, 0.015);
      s.click(x, 0.002, 1200, 0.4);
      break;
    case 'chargeBack': // the rifle's charging handle drawn back against its spring
      s.click(x, 0, 3000, 0.3);
      s.scrape(x, 0, 0.09, 2600, 0.5);
      break;
    case 'boltHome': // the bolt let go: it slams home, chambering a round
      s.clack(x, 0, 1100, 1);
      break;
    case 'slideBack': // the pistol's slide drawn back
      s.click(x, 0, 3500, 0.3);
      s.scrape(x, 0, 0.05, 3000, 0.5);
      break;
    case 'slideHome': // ... and let go: it snaps forward
      s.clack(x, 0, 1400, 0.9);
      break;
    case 'dry': // the trigger on an empty chamber: the hammer falls on nothing
      s.click(x, 0, 3200, 1);
      s.mode(x, 0, 5100, 0.12, 0.005);
      break;
    case 'rack': // the charging handle drawn back and let fly: the bolt slams home
      s.click(x, 0, 3000, 0.3);
      s.scrape(x, 0, 0.09, 2600, 0.5);
      s.clack(x, RACK_SLAM, 1100, 1);
      break;
    case 'chargeHome': // the charging handle latching home
      s.click(x, 0, 2800, 0.6);
      break;
    case 'triggerReset': // the trigger let forward after a shot: the sear catching again
      s.click(x, 0, 2600, 0.5);
      break;
    case 'pistolTriggerReset': // the same in the pistol's striker trigger: lighter and brighter
      s.click(x, 0, 3800, 0.5);
      break;
  }
  s.fadeOut(x, 0.03);
  return s.normalize(x, 0.9);
}

/** Putting one weapon away and bringing up another: webbing rustling, then the weapon's clack. */
function weaponSwitch(s: Synth, grenade: boolean): Mono {
  const x = s.buf(0.32);
  s.rustle(x, 0, 0.16, 0.6);
  if (grenade) {
    // A grenade out of its pouch: a soft knock of steel in the hand
    s.mode(x, 0.15, s.rand(650, 750), 0.3, 0.02);
    s.burst(x, 0.15, 'lowpass', 900, 0.7, 0.3, 0.0005, 0.01);
  } else s.clack(x, 0.17, 900, 0.5);
  s.fadeOut(x, 0.03);
  return s.normalize(x, 0.9);
}

/** One contact only. The debris simulation supplies each subsequent bounce. */
function casing(s: Synth, kind: Gun | 'sand' | 'hull'): Mono {
  const x = s.buf(0.18);
  if (kind === 'sand') {
    s.burst(x, 0, 'lowpass', 2100, 0.7, 1, 0.0003, 0.007);
    s.grit(x, 0.001, 0.05, 16, 0.28, 1400, 6100);
    return s.normalize(x, 0.6);
  }
  const hull = kind === 'hull';
  const f = (hull ? 1450 : kind === 'pistol' ? 5200 : 4300) * s.rand(0.92, 1.08);
  s.burst(x, 0, 'bandpass', f, 0.7, 1, 0.0001, hull ? 0.009 : 0.002);
  s.mode(x, 0, f, 0.4, hull ? 0.012 : 0.035);
  s.mode(x, 0, f * 1.57, 0.25, 0.018);
  if (hull) s.burst(x, 0.006, 'bandpass', 560, 2, 1.4, 0.001, 0.025);
  return s.normalize(s.fadeOut(x, 0.04));
}

/** One magazine strike, with the follower rattling inside the empty shell. */
function magDrop(s: Synth, surface: Surface): Mono {
  const x = s.buf(0.3);
  const f = { metal: 470, wood: 230, stone: 920, masonry: 660, sand: 270 }[surface];
  s.burst(x, 0, 'lowpass', f, 0.85, 1.3, 0.0005, 0.035);
  s.burst(x, 0, 'bandpass', f * 2, 1.4, 0.6, 0.0002, 0.016);
  if (surface === 'metal') s.mode(x, 0, s.rand(370, 480), 0.19, 0.085);
  if (surface === 'sand') s.grit(x, 0, 0.12, 36, 0.2, 900, 4000);
  s.click(x, s.rand(0.006, 0.02), s.rand(1300, 1900), surface === 'sand' ? 0.1 : 0.35);
  return s.normalize(s.fadeOut(x, 0.06));
}

/** Hit marker: a dry tick; a headshot adds the bright ping of a helmet. */
function hitTick(s: Synth, head: boolean): Mono {
  const x = s.buf(0.25);
  s.burst(x, 0, 'highpass', 2000, 0.7, 0.8, 0.0001, 0.002);
  s.mode(x, 0, 2400, 0.3, 0.012);
  if (head) {
    s.mode(x, 0.002, 3300, 0.5, 0.06);
    s.mode(x, 0.002, 5200, 0.25, 0.04);
  }
  s.fadeOut(x, 0.03);
  return s.normalize(x, 0.9);
}

/** Kill confirmed: two low ticks and a soft thump. */
function killTick(s: Synth): Mono {
  const x = s.buf(0.3);
  s.burst(x, 0, 'highpass', 1600, 0.7, 0.6, 0.0001, 0.002);
  s.mode(x, 0, 1500, 0.35, 0.02);
  s.burst(x, 0.075, 'highpass', 1600, 0.7, 0.6, 0.0001, 0.002);
  s.mode(x, 0.075, 1800, 0.35, 0.025);
  s.thump(x, 0.075, 180, 90, 0.4, 0.05);
  s.fadeOut(x, 0.03);
  return s.normalize(x, 0.85);
}

// ---- Grenade --------------------------------------------------------------------------

/** The pin drawn: its wire dragging through the fuze, a tick as it clears, the ring jingling. */
function pinPull(s: Synth): Mono {
  const x = s.buf(0.45);
  const drag = s.noise(0.11);
  s.filter(drag, 'bandpass', [3200, 4200], 3);
  s.env(drag, 0.03, 0.05);
  s.mul(drag, s.wobble(0.11, 60, 0.7));
  s.mix(x, drag, 0, 0.5);
  s.mode(x, 0, 2800, 0.12, 0.02);
  s.burst(x, 0.11, 'highpass', 3500, 0.7, 0.35, 0.0001, 0.0015);
  s.mode(x, 0.11, 3900, 0.3, 0.035);
  s.mode(x, 0.11, 6200, 0.15, 0.02);
  s.mode(x, 0.16, 2500, 0.18, 0.05);
  s.mode(x, 0.16, 4100, 0.1, 0.03);
  s.mode(x, 0.21, 2650, 0.08, 0.04);
  s.fadeOut(x, 0.05);
  return s.normalize(x, 0.9);
}

/**
 * The lever let go: it springs off with a ping, the striker snaps onto the primer, and the delay
 * element starts to fizz (it burns for the fuse's 3 seconds).
 */
function spoon(s: Synth): Mono {
  const x = s.buf(1.2);
  const k = s.rand(0.95, 1.05);
  s.burst(x, 0, 'highpass', 3000, 0.7, 0.4, 0.0001, 0.002);
  s.mode(x, 0, 2200 * k, 0.5, 0.09);
  s.mode(x, 0, 3650 * k, 0.3, 0.06);
  s.mode(x, 0, 5400 * k, 0.18, 0.035);
  s.burst(x, 0.018, 'bandpass', 1600, 1, 0.6, 0.0001, 0.004);
  s.burst(x, 0.018, 'highpass', 2500, 0.7, 0.4, 0.0001, 0.0012);
  const fizz = s.noise(1.1);
  s.filter(fizz, 'bandpass', 5500, 0.8);
  s.env(fizz, 0.05, 0.5);
  s.mix(x, fizz, 0.03, 0.06);
  s.fadeOut(x, 0.2);
  return s.normalize(x, 0.9);
}

/** The arm swinging through a throw (harder for a long throw). */
function swish(s: Synth, far: boolean): Mono {
  const x = s.buf(0.42);
  const n = s.noise(0.38);
  s.filter(n, 'bandpass', far ? [500, 2200] : [400, 1400], 0.9);
  s.env(n, 0.12, 0.08);
  s.mix(x, n, 0, 1);
  s.fadeOut(x, 0.05);
  return s.normalize(x, far ? 0.9 : 0.7);
}

/** A grenade bouncing off something: the steel ball's own ring over what it hit. */
function bounce(s: Synth, surface: Surface): Mono {
  const x = s.buf(0.7);
  switch (surface) {
    case 'sand':
      s.burst(x, 0, 'lowpass', 280, 0.7, 1, 0.001, 0.03);
      s.thump(x, 0, 110, 70, 0.6, 0.03);
      s.grit(x, 0.002, 0.05, 10, 0.25, 1500, 4000);
      break;
    case 'metal': {
      s.burst(x, 0, 'highpass', 2500, 0.7, 0.5, 0.0001, 0.002);
      const f0 = s.rand(380, 460);
      for (const [k, a, tau] of [[1, 0.5, 0.3], [2.4, 0.3, 0.18], [4.1, 0.2, 0.09], [6.5, 0.1, 0.05]]) s.mode(x, 0, f0 * k, a, tau);
      s.mode(x, 0, s.rand(1800, 2000), 0.2, 0.04);
      s.thump(x, 0, 140, 90, 0.4, 0.05);
      break;
    }
    case 'wood':
      s.mode(x, 0, s.rand(240, 280), 0.6, 0.05);
      s.mode(x, 0, s.rand(560, 620), 0.35, 0.03);
      s.mode(x, 0, s.rand(1050, 1150), 0.15, 0.02);
      s.burst(x, 0, 'lowpass', 1200, 0.7, 0.6, 0.0005, 0.015);
      s.mode(x, 0, s.rand(1800, 2000), 0.12, 0.03);
      break;
    case 'stone':
    case 'masonry':
      s.burst(x, 0, 'highpass', 2000, 0.7, 0.6, 0.0001, 0.003);
      s.mode(x, 0, s.rand(1800, 1900), 0.35, 0.03);
      s.mode(x, 0, s.rand(3000, 3200), 0.2, 0.02);
      s.burst(x, 0, 'bandpass', 1200, 1, 0.4, 0.0003, 0.01);
      s.grit(x, 0.003, 0.05, 6, 0.15, 2000, 5000);
      break;
  }
  s.fadeOut(x, 0.05);
  return s.normalize(x, 0.9);
}

/**
 * A grenade going off close by: the blast front's hard crack, a boom you feel in your chest, the
 * roar of the fireball and the air rushing back, fragments and grit raining down for a couple of
 * seconds, and the report rolling back off the buildings.
 */
function explosion(s: Synth): Mono {
  const x = s.buf(3.6);
  s.nwave(x, 0, 0.004, 1);
  s.burst(x, 0, 'lowpass', 8000, 0.7, 1, 0.0002, 0.008);
  s.thump(x, 0, s.rand(65, 85), 28, 1.2, 0.055);
  s.burst(x, 0, 'lowpass', [600, 90], 0.7, 3.8, 0.002, 0.3);
  s.burst(x, 0.005, 'lowpass', [2500, 350], 0.7, 0.7, 0.01, 0.45);
  for (let i = 0; i < 70; i++) {
    const at = 0.12 + 1.8 * Math.pow(s.rand(), 1.4);
    const a = 0.25 * (1 - (at - 0.12) / 1.9) * s.rand(0.3, 1);
    if (s.rand() < 0.6) s.burst(x, at, 'lowpass', 1800, 0.7, a, 0.0003, 0.004);
    else {
      s.burst(x, at, 'highpass', 2500, 0.7, a, 0.0001, 0.0015);
      s.mode(x, at, s.rand(2000, 4500), a * 0.5, 0.006);
    }
  }
  for (const [at, a] of [[0.17, 0.4], [0.38, 0.28], [0.7, 0.18], [1.1, 0.1]]) s.burst(x, at + s.rand(-0.03, 0.03), 'lowpass', 450, 0.7, a, 0.008, 0.12);
  const rumble = s.noise(3.4);
  s.filter(rumble, 'lowpass', 140, 0.7);
  s.env(rumble, 0.1, 1);
  s.mul(rumble, s.wobble(3.4, 4, 0.6));
  s.mix(x, rumble, 0.02, 0.5);
  s.saturate(x, 1.8);
  s.fadeOut(x, 0.5);
  return s.normalize(x, 0.97);
}

/** A grenade going off far away: a pop and a deep boom rolling on like thunder. */
function explosionFar(s: Synth): Mono {
  const x = s.buf(4.5);
  s.burst(x, 0, 'lowpass', [900, 200], 0.7, 1, 0.002, 0.04);
  s.thump(x, 0, s.rand(55, 75), 30, 0.8, 0.07);
  s.burst(x, 0, 'lowpass', [300, 80], 0.7, 3.5, 0.01, 0.45);
  const roll = s.noise(4.3);
  s.filter(roll, 'lowpass', 160, 0.7);
  s.env(roll, 0.15, 1.3);
  s.mul(roll, s.wobble(4.3, 3, 0.8));
  s.mix(x, roll, 0.05, 0.8);
  s.burst(x, s.rand(0.45, 0.6), 'lowpass', 300, 0.7, 0.3, 0.01, 0.15);
  s.burst(x, s.rand(1.1, 1.4), 'lowpass', 260, 0.7, 0.2, 0.01, 0.2);
  s.fadeOut(x, 0.8);
  return s.normalize(x, 0.9);
}

// ---- Ambience and space ------------------------------------------------------------

/**
 * Desert wind, `sec` long and looping seamlessly: a low rush that swells and fades, a thin
 * whistle in the gusts, and sand hissing when it blows hardest.
 */
function wind(s: Synth, sec: number): Mono {
  const fade = 1.5;
  const len = sec + fade;
  const x = s.buf(len);
  const layer = (f: number, q: number, type: FilterType, rate: number, depth: number, amp: number, square = false) => {
    const n = s.noise(len);
    s.filter(n, type, f, q);
    const w = s.wobble(len, rate, depth);
    if (square) for (let i = 0; i < w.length; i++) w[i] *= w[i];
    s.mul(n, w);
    s.mix(x, n, 0, amp);
  };
  layer(350, 0.5, 'bandpass', 0.6, 0.85, 0.6);
  layer(1200, 2.5, 'bandpass', 0.4, 1, 0.18);
  layer(3500, 0.7, 'highpass', 0.8, 1, 0.06, true);
  // The end crossfaded into the start, so the loop has no seam
  const n = Math.round(sec * s.sr), f = Math.round(fade * s.sr);
  for (let i = 0; i < f; i++) x[i] = x[i] * (i / f) + x[n + i] * (1 - i / f);
  return s.normalize(x.slice(0, n), 0.8);
}

/**
 * The space every sound echoes in: an open desert compound. Early reflections off the walls and
 * crates nearby, then a short diffuse tail that darkens as it dies. One channel each side, made
 * differently, so the echoes are wide.
 */
function reverbIR(s: Synth): [Mono, Mono] {
  const side = () => {
    const x = s.buf(1.6);
    for (let i = 0; i < 9; i++) {
      const at = s.rand(0.008, 0.09);
      s.burst(x, at, 'lowpass', s.rand(2500, 6000), 0.7, s.rand(0.2, 0.6) * (1 - at / 0.12), 0.0003, 0.004);
    }
    const tail = s.noise(1.6);
    s.filter(tail, 'lowpass', [7000, 1200], 0.7);
    s.env(tail, 0.02, 0.32, 0.015);
    s.mix(x, tail, 0, 0.35);
    return s.fadeOut(x, 0.3);
  };
  return [side(), side()];
}

// ---- The bank ------------------------------------------------------------------------

/** Every sound, as raw samples: a few variants of each. */
export interface SoundSamples {
  gunshotOwn: Record<WeaponId, Mono[]>; // your own, heard from behind the gun
  gunshot: Record<WeaponId, Mono[]>; // another soldier's, close
  gunshotMid: Record<WeaponId, Mono[]>;
  gunshotFar: Record<WeaponId, Mono[]>;
  distantBurst: Mono[];
  action: Record<Gun, Mono[]>;
  crack: Mono[];
  ricochet: Mono[];
  impact: Record<Surface, Mono[]>;
  bodyHit: Mono[];
  headHit: Mono[];
  hurt: Mono[];
  bodyFall: Mono[];
  botDeath: Mono[];
  footstep: Record<Surface, Mono[]>;
  runStep: Record<Surface, Mono[]>;
  landing: Record<Surface, Mono[]>;
  gear: Mono[];
  reload: Record<ReloadPart, Mono[]>;
  switchGun: Mono[];
  switchGrenade: Mono[];
  casing: Record<Gun, Mono[]>;
  casingSand: Mono[];
  hull: Mono[];
  magDrop: Record<Surface, Mono[]>;
  hitTick: Mono[];
  headTick: Mono[];
  killTick: Mono[];
  pinPull: Mono[];
  spoon: Mono[];
  swishFar: Mono[];
  swishNear: Mono[];
  bounce: Record<Surface, Mono[]>;
  explosion: Mono[];
  explosionFar: Mono[];
  wind: Mono;
  reverb: [Mono, Mono];
}

const SURFACES: Surface[] = ['metal', 'stone', 'masonry', 'wood', 'sand'];

/** Builds every sound at sample rate `sr` (about a tenth of a second of work). */
export function synthesize(sr: number): SoundSamples {
  const s = new Synth(sr);
  let seed = 1000;
  const variants = (n: number, make: () => Mono) =>
    Array.from({ length: n }, () => {
      s.seed(seed++);
      return make();
    });
  const per = <K extends string>(keys: readonly K[], n: number, make: (k: K) => Mono) =>
    Object.fromEntries(keys.map((k) => [k, variants(n, () => make(k))])) as Record<K, Mono[]>;
  const guns = ['rifle', 'pistol'] as const;
  const weapons = [...guns, 'sniper', 'shotgun', 'mp5'] as const;
  const additions = {
    gunshotOwn: per(weapons, 4, (g) => gunshot(s, g)),
    gunshot: per(weapons, 4, (g) => gunshot(s, g)),
    gunshotMid: per(weapons, 2, (g) => gunshotFar(s, g)),
    gunshotFar: per(weapons, 2, (g) => gunshotFar(s, g)),
    distantBurst: variants(3, () => distantBurst(s)),
    botDeath: variants(4, () => botDeath(s)),
    runStep: per(SURFACES, 3, (k) => footstep(s, k, 'run')),
    landing: per(SURFACES, 2, (k) => footstep(s, k, 'land')),
    hull: variants(3, () => casing(s, 'hull')),
    magDrop: per(SURFACES, 2, (k) => magDrop(s, k)),
  };
  seed = 25; // Keep the other sounds' original seeds as the weapon list grows.
  s.seed(9001);
  const reverb = reverbIR(s);
  s.seed(9002);
  const first = {
    ...additions,
    action: per(guns, 3, (g) => action(s, g)),
    crack: variants(3, () => crack(s)),
    ricochet: variants(4, () => ricochet(s)),
    impact: per(SURFACES, 3, (k) => impact(s, k)),
    bodyHit: variants(3, () => bodyHit(s, false)),
    headHit: variants(2, () => bodyHit(s, true)),
    hurt: variants(2, () => hurt(s)),
    bodyFall: variants(2, () => bodyFall(s)),
    footstep: per(SURFACES, 5, (k) => footstep(s, k)),
    gear: variants(3, () => gear(s)),
    reload: per(RELOAD_PARTS, 2, (p) => reloadPart(s, p)) as Record<ReloadPart, Mono[]>, // LATER_PARTS: below
    switchGun: variants(2, () => weaponSwitch(s, false)),
    switchGrenade: variants(2, () => weaponSwitch(s, true)),
    casing: per(guns, 3, (g) => casing(s, g)),
    casingSand: variants(3, () => casing(s, 'sand')),
  };
  seed += 2; // The original two magazine drops. Preserve the HUD, grenade and wind seeds.
  const bank: SoundSamples = {
    ...first,
    hitTick: variants(1, () => hitTick(s, false)),
    headTick: variants(1, () => hitTick(s, true)),
    killTick: variants(1, () => killTick(s)),
    pinPull: variants(2, () => pinPull(s)),
    spoon: variants(2, () => spoon(s)),
    swishFar: variants(2, () => swish(s, true)),
    swishNear: variants(2, () => swish(s, false)),
    bounce: per(SURFACES, 3, (k) => bounce(s, k)),
    explosion: variants(2, () => explosion(s)),
    explosionFar: variants(2, () => explosionFar(s)),
    wind: wind(s, 12),
    reverb,
  };
  Object.assign(bank.reload, per(LATER_PARTS, 2, (p) => reloadPart(s, p)));
  return bank;
}
