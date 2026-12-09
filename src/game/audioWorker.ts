// Builds the game's sounds (audioSynth.ts) off the main thread, so the game doesn't stall while
// they are made (about half a second). Asked with the sample rate; answers with the samples,
// handing their memory over rather than copying it.
import { synthesize } from './audioSynth';

self.onmessage = (e: MessageEvent<{ sr: number }>) => {
  const samples = synthesize(e.data.sr);
  const transfer: ArrayBuffer[] = [];
  const collect = (v: unknown) => {
    if (v instanceof Float32Array) transfer.push(v.buffer as ArrayBuffer);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') Object.values(v).forEach(collect);
  };
  collect(samples);
  self.postMessage(samples, { transfer });
};
