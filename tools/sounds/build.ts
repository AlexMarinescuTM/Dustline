// Builds the game's recorded sounds from the downloaded recordings, as tools/sounds/recipe.json
// says: each take cut from its source file, mixed to mono, cleaned (a high-pass under the rumble,
// fades so nothing starts or ends on a click), levelled, and encoded small (AAC, .m4a) into
// public/sounds/. Then it writes src/game/soundFiles.ts (which sounds have recordings, and how
// many) and public/sounds/CREDITS.md (where each came from, and its license).
//
//   npx tsx tools/sounds/build.ts <folder with the downloads>
//   npx tsx tools/sounds/build.ts <folder> --scan    lists every audio file there, with its takes
//
// Needs ffmpeg. Only recordings whose license allows them in a public repository (CC0 and the like)
// belong in the recipe.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { synthesize } from '../../src/game/audioSynth';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'public/sounds');
const SR = 48000;

interface Source {
  title: string;
  url: string;
  author: string;
  license: string;
}
interface Take {
  src: string; // a key of `sources`
  file: string; // its path inside the downloads folder
  start?: number; // where the take starts (s); default: its first onset, less 5 ms
  dur: number; // how long (s)
  gain?: number; // dB after levelling
  peak?: number; // the level its loudest sample is set to (default 0.9, as the synthesized sounds)
  highpass?: number; // Hz (default 30)
  lowpass?: number; // Hz (none by default)
  fadeIn?: number; // s (default 0.002)
  fadeOut?: number; // s (default a fifth of the take, at most 0.15)
  channel?: 'mix' | 'left' | 'right'; // default: the two mixed
  limit?: number; // dB the limiter takes off this take's peak (default: its slot's, `limits`)
  layer?: number; // amount of the matching synthesized effect to mix into the recording
  note?: string;
}
interface Recipe {
  sources: Record<string, Source>;
  slots: Record<string, Take[]>;
  /** Where the moment a sound is timed by falls in each of the slot's takes (s): their starts are chosen to put it there. */
  leads?: Record<string, number>;
  /** How much the limiter takes off each of the slot's takes' peaks (dB), before levelling. */
  limits?: Record<string, number>;
  /** How much louder than its levelled files the game plays a slot (dB): applied when they are decoded, so peaks can pass full scale. */
  trims?: Record<string, number>;
}

/**
 * A look-ahead peak limiter, in place: takes `db` off the loudest peak and holds everything else
 * under that line, easing back over `release` s. A recorded gunshot is a needle-sharp spike with
 * far less behind it than its peak suggests; shaving the spike lets the body come up when levelled,
 * as game weapon sounds are mastered. The gain never steps (it ramps over the look-ahead).
 */
function limit(x: Float32Array, db: number, release = 0.005, look = 0.0005) {
  if (db <= 0) return;
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  const thr = peak * Math.pow(10, -db / 20);
  const n = x.length, L = Math.max(1, Math.round(look * SR));
  const need = new Float32Array(n);
  for (let i = 0; i < n; i++) need[i] = Math.min(1, thr / Math.max(Math.abs(x[i]), 1e-12));
  // The lowest gain needed within L samples either side (a sliding minimum, so a peak is met early)
  const lo = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 1;
    for (let j = Math.max(0, i - L); j <= Math.min(n - 1, i + L); j++) m = Math.min(m, need[j]);
    lo[i] = m;
  }
  // Averaged over L (no steps; still under what each sample needs, as every window holds it)
  const g = new Float32Array(n);
  let sum = 0;
  const h = L >> 1;
  for (let i = 0; i < n + h; i++) {
    if (i < n) sum += lo[i];
    if (i - L >= 0) sum -= lo[i - L];
    const c = i - h;
    if (c >= 0 && c < n) g[c] = sum / Math.min(L, i + 1);
  }
  // Easing back up slowly, down at once
  const k = 1 - Math.exp(-1 / (release * SR));
  let cur = 1;
  for (let i = 0; i < n; i++) {
    cur = g[i] < cur ? g[i] : cur + (g[i] - cur) * k;
    x[i] *= cur;
  }
}

/** Decodes any audio file to mono-or-stereo float samples at SR. */
function decode(file: string): { ch: Float32Array[]; sr: number } {
  const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', file]).toString().trim();
  const channels = Math.max(1, Math.min(2, parseInt(info, 10) || 1));
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', String(channels), '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const n = all.length / channels;
  const ch = Array.from({ length: channels }, (_, c) => {
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = all[i * channels + c];
    return x;
  });
  return { ch, sr: SR };
}

/** Second-order filter in place (as Web Audio's biquad). */
function biquad(x: Float32Array, type: 'highpass' | 'lowpass', f: number, q = 0.707) {
  const w = (2 * Math.PI * f) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b0 = (type === 'lowpass' ? (1 - c) / 2 : (1 + c) / 2) / a0;
  const b1 = (type === 'lowpass' ? 1 - c : -(1 + c)) / a0;
  const b2 = b0, a1 = (-2 * c) / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
  }
}

/** Where sounds start in `x`: each point the level jumps well over what came before (s). */
function onsets(x: Float32Array, minGap = 0.25): number[] {
  const hop = Math.round(SR * 0.002);
  const env: number[] = [];
  for (let i = 0; i < x.length; i += hop) {
    let m = 0;
    for (let j = i; j < Math.min(x.length, i + hop); j++) m = Math.max(m, Math.abs(x[j]));
    env.push(m);
  }
  const peak = Math.max(...env, 1e-9);
  const out: number[] = [];
  let floor = 0;
  for (let k = 0; k < env.length; k++) {
    const t = (k * hop) / SR;
    if (env[k] > 0.25 * peak && env[k] > 6 * floor && (out.length === 0 || t - out[out.length - 1] > minGap)) out.push(t);
    floor = 0.97 * floor + 0.03 * env[k]; // the level just before (about the last 70 ms)
  }
  return out;
}

const stats = (x: Float32Array) => {
  let p = 0, s = 0, clip = 0;
  for (const v of x) {
    const a = Math.abs(v);
    p = Math.max(p, a);
    s += v * v;
    if (a > 0.999) clip++;
  }
  return { peak: p, rms: Math.sqrt(s / Math.max(1, x.length)), clip };
};

function scan(dir: string) {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(wav|flac|mp3|ogg|aiff?|m4a|opus)$/i.test(e.name)) files.push(p);
    }
  };
  walk(dir);
  for (const f of files.sort()) {
    try {
      const { ch } = decode(f);
      const mono = ch.length === 1 ? ch[0] : ch[0].map((v, i) => (v + ch[1][i]) / 2);
      const st = stats(mono);
      const on = onsets(mono);
      console.log(
        `${path.relative(dir, f)}\t${(mono.length / SR).toFixed(2)} s\t${ch.length} ch\tpeak ${(20 * Math.log10(st.peak || 1e-9)).toFixed(1)} dB\trms ${(20 * Math.log10(st.rms || 1e-9)).toFixed(1)} dB\tclipped ${st.clip}\tonsets ${on.length}: ${on.slice(0, 12).map((t) => t.toFixed(2)).join(' ')}${on.length > 12 ? ' …' : ''}`,
      );
    } catch (e) {
      console.log(`${path.relative(dir, f)}\tcan't decode: ${(e as Error).message.split('\n')[0]}`);
    }
  }
}

function build(dir: string) {
  const recipe: Recipe = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/sounds/recipe.json'), 'utf8'));
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.m4a')) fs.rmSync(path.join(OUT, f));
  const counts: Record<string, number> = {};
  const used = new Map<string, Set<string>>();
  const cache = new Map<string, Float32Array[]>();
  const bank = synthesize(SR);
  for (const [slot, takes] of Object.entries(recipe.slots)) {
    takes.forEach((t, i) => {
      if (!recipe.sources[t.src]) throw new Error(`${slot}[${i}]: unknown source ${t.src}`);
      const file = path.join(dir, t.file);
      if (!cache.has(file)) cache.set(file, decode(file).ch);
      const ch = cache.get(file)!;
      const pickCh = t.channel === 'left' ? ch[0] : t.channel === 'right' ? ch[ch.length - 1] : ch.length === 1 ? ch[0] : ch[0].map((v, k) => (v + ch[1][k]) / 2);
      const start = t.start ?? Math.max(0, (onsets(pickCh)[0] ?? 0) - 0.005);
      const i0 = Math.round(start * SR);
      const x = pickCh.slice(i0, i0 + Math.round(t.dur * SR));
      biquad(x, 'highpass', t.highpass ?? 30);
      if (t.lowpass) biquad(x, 'lowpass', t.lowpass);
      limit(x, t.limit ?? recipe.limits?.[slot] ?? 0);
      // Bake the initial crack, fragments or surface resonance into the take. Each impact
      // still needs only one source, filter and positional panner during play.
      const source = stats(x);
      if (t.layer) {
        let variants: unknown = bank;
        for (const key of slot.split('.')) variants = (variants as Record<string, unknown>)[key];
        if (!Array.isArray(variants) || !variants.length) throw new Error(`Missing layer for ${slot}`);
        const layer: Float32Array = variants[i % variants.length];
        const gain = t.layer * source.peak;
        for (let k = 0; k < Math.min(layer.length, x.length); k++) x[k] += gain * layer[k];
      }
      const fi = Math.round((t.fadeIn ?? 0.002) * SR);
      for (let k = 0; k < fi && k < x.length; k++) x[k] *= k / fi;
      const fo = Math.round(Math.min(t.fadeOut ?? Math.min(0.15, t.dur / 5), t.dur) * SR);
      for (let k = 0; k < fo; k++) x[x.length - 1 - k] *= k / fo;
      const st = stats(x);
      const g = ((t.peak ?? 0.9) / Math.max(st.peak, 1e-9)) * Math.pow(10, (t.gain ?? 0) / 20);
      for (let k = 0; k < x.length; k++) x[k] *= g;
      const name = `${slot}-${i}.m4a`;
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', path.join(OUT, name)], {
        input: Buffer.from(x.buffer, x.byteOffset, x.byteLength),
      });
      if (!used.has(t.src)) used.set(t.src, new Set());
      used.get(t.src)!.add(t.file);
      console.log(`${name}\t${t.dur.toFixed(2)} s from ${t.file} @ ${start.toFixed(3)} s\tclipped in source ${source.clip}`);
    });
    counts[slot] = takes.length;
  }
  const obj = (o: Record<string, number>) => JSON.stringify(o, null, 2).replace(/"([^"]+)":/g, "'$1':");
  const ts = fs
    .readFileSync(path.join(ROOT, 'src/game/soundFiles.ts'), 'utf8')
    .replace(/export const SOUND_LEADS[^;]*;/, `export const SOUND_LEADS: Record<string, number> = ${obj(recipe.leads ?? {})};`)
    .replace(/export const SOUND_GAINS[^;]*;/, `export const SOUND_GAINS: Record<string, number> = ${obj(recipe.trims ?? {})};`)
    .replace(/export const SOUND_FILES[^;]*;/, `export const SOUND_FILES: Record<string, number> = ${obj(counts)};`);
  fs.writeFileSync(path.join(ROOT, 'src/game/soundFiles.ts'), ts);
  const credits = [
    '# Recorded sounds',
    '',
    'The recordings in this folder were cut, cleaned and levelled from the sources below by `tools/sounds/build.ts` using `tools/sounds/recipe.json`. Takes marked `layer` include a synthesized effect from `src/game/audioSynth.ts`, which also provides the other sounds and playback fallbacks.',
    '',
    ...[...used.keys()].flatMap((k) => {
      const s = recipe.sources[k];
      return [`## ${s.title}`, '', `- By: ${s.author}`, `- From: ${s.url}`, `- License: ${s.license}`, `- Files used: ${[...used.get(k)!].map((f) => `\`${f}\``).join(', ')}`, ''];
    }),
  ].join('\n');
  fs.writeFileSync(path.join(OUT, 'CREDITS.md'), credits);
  const total = fs.readdirSync(OUT).filter((f) => f.endsWith('.m4a')).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
  console.log(`\n${Object.values(counts).reduce((a, b) => a + b, 0)} files, ${(total / 1024).toFixed(0)} KB`);
}

const [dir, flag] = process.argv.slice(2);
if (!dir) {
  console.error('usage: npx tsx tools/sounds/build.ts <downloads folder> [--scan]');
  process.exit(1);
}
if (flag === '--scan') scan(path.resolve(dir));
else build(path.resolve(dir));
