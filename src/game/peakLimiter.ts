// The master output's limiter: it keeps the loudest moments (many guns at once, a blast close by)
// under full scale without touching anything quieter. It looks a few milliseconds ahead, so it can
// turn the gain down before a peak arrives instead of after: a gunshot's bang comes through whole.
// (The browser's DynamicsCompressorNode reacts to a gunshot's first millisecond by pulling the next
// fifth of a second down by 10 dB or more, which flattens the bang and lifts its ring in comparison:
// it made the recordings sound squashed.) Runs on the audio thread as an AudioWorklet
// (LIMITER_WORKLET); the class is plain so the tests can run it.

/** Gain that never lets a sample out above `ceiling`: drops at once (ahead of the peak), recovers over `release`. */
export class PeakLimiter {
  n: number;
  ceiling: number;
  recover: number;
  gain: number;
  delay: Float32Array[];
  pos: number;
  t: number;
  dqGain: Float64Array;
  dqAt: Float64Array;
  head: number;
  size: number;

  constructor(sampleRate: number, channels = 2, ceiling = 0.89, lookahead = 0.003, release = 0.12) {
    this.n = Math.max(1, Math.round(sampleRate * lookahead));
    this.ceiling = ceiling;
    this.recover = Math.exp(-1 / (release * sampleRate));
    this.gain = 1;
    this.delay = Array.from({ length: channels }, () => new Float32Array(this.n));
    this.pos = 0;
    this.t = 0;
    // The gains the last n+1 samples need, as a queue kept rising from front to back: its front is
    // the least of them (a sliding minimum, constant work per sample)
    this.dqGain = new Float64Array(this.n + 2);
    this.dqAt = new Float64Array(this.n + 2);
    this.head = 0;
    this.size = 0;
  }

  /** Limits the channels in place (each `this.delay.length` channels, the same length), `n` samples late. */
  process(chans: Float32Array[]) {
    const { n, ceiling, delay } = this;
    const cap = n + 2;
    const len = chans[0].length;
    for (let i = 0; i < len; i++) {
      let peak = 0;
      for (let c = 0; c < chans.length; c++) peak = Math.max(peak, Math.abs(chans[c][i]));
      const need = peak > ceiling ? ceiling / peak : 1;
      // Queue it, dropping from the back every gain it is lower than (they can no longer be the least)
      while (this.size > 0 && this.dqGain[(this.head + this.size - 1) % cap] >= need) this.size--;
      const back = (this.head + this.size) % cap;
      this.dqGain[back] = need;
      this.dqAt[back] = this.t;
      this.size++;
      // ...and from the front, whatever has left the window (the sample going out and the n after it)
      while (this.dqAt[this.head] < this.t - n) {
        this.head = (this.head + 1) % cap;
        this.size--;
      }
      const target = this.dqGain[this.head];
      this.gain = target < this.gain ? target : target + (this.gain - target) * this.recover;
      for (let c = 0; c < chans.length; c++) {
        const out = delay[c][this.pos] * this.gain;
        delay[c][this.pos] = chans[c][i];
        chans[c][i] = out;
      }
      this.pos = (this.pos + 1) % n;
      this.t++;
    }
  }
}

/** The AudioWorklet module: registers 'peak-limiter', stereo in and out. */
export const LIMITER_WORKLET = `const Limiter = (${PeakLimiter.toString()});
registerProcessor('peak-limiter', class extends AudioWorkletProcessor {
  constructor() { super(); this.limiter = new Limiter(sampleRate, 2); }
  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    for (let c = 0; c < output.length; c++) {
      const from = input[c] || input[0];
      if (from) output[c].set(from); else output[c].fill(0);
    }
    this.limiter.process(output);
    return true;
  }
});
`;
