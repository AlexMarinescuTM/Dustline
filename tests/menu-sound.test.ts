import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class Param {
  value = 0;
  cancelAndHoldAtTime() {}
  linearRampToValueAtTime(value: number) { this.value = value; }
}
class Node {
  gain = new Param();
  loop = false;
  buffer: unknown;
  start = vi.fn();
  stop = vi.fn();
  disconnect = vi.fn();
  connect() { return this; }
}
class Context {
  static instances: Context[] = [];
  state = 'suspended';
  sampleRate = 48000;
  currentTime = 0;
  destination = new Node();
  sources: Node[] = [];
  gains: Node[] = [];
  constructor() { Context.instances.push(this); }
  createBuffer() { return { getChannelData: () => new Float32Array(24) }; }
  createGain() { const n = new Node(); this.gains.push(n); return n; }
  createBufferSource() { const n = new Node(); this.sources.push(n); return n; }
  decodeAudioData = vi.fn(async () => ({ duration: 116.36 }));
  resume = vi.fn(async () => { this.state = 'running'; });
  suspend = vi.fn(async () => { this.state = 'suspended'; });
}
let doc: EventTarget & { hidden: boolean };
let clean: (() => void) | undefined;
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const gesture = async () => { doc.dispatchEvent(new Event('pointerdown')); await settle(); };
const context = () => Context.instances[0];

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  Context.instances = [];
  doc = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { userActivation: { hasBeenActive: false } });
  vi.stubGlobal('window', { AudioContext: Context, setTimeout });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
});
afterEach(() => {
  clean?.();
  clean = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('menu soundtrack lifetime', () => {
  it('waits for interaction and starts one loop even after many gestures', async () => {
    const menu = await import('../src/game/menuSound');
    clean = menu.mountMenuSound();
    expect(Context.instances).toHaveLength(0);
    await gesture();
    await gesture();
    doc.dispatchEvent(new Event('keydown'));
    await settle();
    expect(Context.instances).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(context().sources).toHaveLength(1);
    expect(context().sources[0].loop).toBe(true);
    expect(context().sources[0].start).toHaveBeenCalledTimes(1);
  });

  it('applies master and music volume independently, including mute', async () => {
    const menu = await import('../src/game/menuSound');
    menu.setMenuVolume(.8, .25);
    clean = menu.mountMenuSound();
    await gesture();
    expect(context().gains[0].gain.value).toBeCloseTo(.8*.25*.65);
    menu.setMenuVolume(.8, 0);
    expect(context().gains[0].gain.value).toBe(0);
    menu.setMenuVolume(0, .8);
    expect(context().gains[0].gain.value).toBe(0);
    menu.setMenuVolume(.4, .5);
    expect(context().gains[0].gain.value).toBeCloseTo(.4*.5*.65);
  });

  it('does not fetch music when muted and loads when the setting is raised', async () => {
    const menu = await import('../src/game/menuSound');
    menu.setMenuVolume(.7, 0);
    clean = menu.mountMenuSound();
    await gesture();
    expect(fetch).not.toHaveBeenCalled();
    menu.setMenuVolume(.7, .5);
    await settle();
    expect(context().sources).toHaveLength(1);
  });

  it('fades and suspends on deployment, then resumes when the menu returns', async () => {
    const menu = await import('../src/game/menuSound');
    clean = menu.mountMenuSound();
    await gesture();
    context().currentTime = 8;
    clean();
    expect(context().gains[0].gain.value).toBe(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(context().sources[0].stop).toHaveBeenCalledTimes(1);
    expect(context().state).toBe('suspended');
    await gesture();
    expect(context().sources).toHaveLength(1);
    clean = menu.mountMenuSound();
    await settle();
    expect(context().sources[1].start).toHaveBeenCalledWith(0, 8);
    expect(context().state).toBe('running');
  });

  it('cannot start late when the download finishes after leaving the menu', async () => {
    let finish!: (value: unknown) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => { finish = resolve; })));
    const menu = await import('../src/game/menuSound');
    clean = menu.mountMenuSound();
    await gesture();
    clean();
    finish({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
    await settle();
    expect(context().sources).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(context().state).toBe('suspended');
  });

  it('pauses in a hidden tab and survives quick remounts without duplicate loops', async () => {
    const menu = await import('../src/game/menuSound');
    clean = menu.mountMenuSound();
    await gesture();
    clean();
    clean = menu.mountMenuSound();
    await vi.advanceTimersByTimeAsync(400);
    expect(context().sources).toHaveLength(1);
    expect(context().state).toBe('running');
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(400);
    expect(context().state).toBe('suspended');
    doc.hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(context().state).toBe('running');
    expect(context().sources).toHaveLength(2);
  });
});
