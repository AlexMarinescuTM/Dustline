import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Particles } from '../src/game/Effects';

// The effects' GPU particles (Effects.ts Particles): stepped and sent to the GPU only while some are
// alive, and only the slots in use; nothing drawn when none are.

const FRAME = 1 / 60;
const versions = (p: Particles) => {
  const a = p.points.geometry.attributes as Record<string, THREE.BufferAttribute>;
  return { position: a.position.version, color: a.color.version, alpha: a.alpha.version, size: a.size.version };
};
const emitOne = (p: Particles, life = 0.1) => p.emit(new THREE.Vector3(1, 2, 3), new THREE.Vector3(0, 1, 0), new THREE.Color(1, 0.5, 0.25), life, 0.2, 1, 0);

describe('Particles', () => {
  it('does nothing, and draws nothing, before the first one', () => {
    const p = new Particles(50, false);
    const before = versions(p);
    p.update(FRAME);
    expect(versions(p)).toEqual(before);
    expect(p.points.geometry.drawRange.count).toBe(0);
  });

  it('steps and sends only the slots in use, and the colours only after an emit', () => {
    const p = new Particles(50, false);
    emitOne(p);
    emitOne(p);
    const v0 = versions(p);
    p.update(FRAME);
    const g = p.points.geometry;
    expect(g.drawRange.count).toBe(2);
    const v1 = versions(p);
    expect(v1.color).toBe(v0.color + 1);
    expect(v1.alpha).toBe(v0.alpha + 1);
    expect((g.attributes.alpha as THREE.BufferAttribute).updateRanges).toEqual([{ start: 0, count: 2 }]);
    expect((g.attributes.position as THREE.BufferAttribute).updateRanges).toEqual([{ start: 0, count: 6 }]);
    expect(g.attributes.alpha.array[0]).toBeGreaterThan(0);
    p.update(FRAME);
    const v2 = versions(p);
    expect(v2.color).toBe(v1.color); // no new particle: the colours are as they were
    expect(v2.position).toBe(v1.position + 1);
  });

  it('once all are gone, sends their zeros once, then stops and draws nothing until the next', () => {
    const p = new Particles(50, true);
    emitOne(p, 0.05);
    for (let i = 0; i < 4; i++) p.update(FRAME); // 0.067 s: gone on the 3rd frame
    const g = p.points.geometry;
    expect(g.attributes.alpha.array[0]).toBe(0);
    expect(g.drawRange.count).toBe(0);
    const idle = versions(p);
    p.update(FRAME);
    expect(versions(p)).toEqual(idle);
    emitOne(p);
    p.update(FRAME);
    expect(g.drawRange.count).toBe(1); // with none alive the ring started over: only the front slot is drawn
    expect(g.attributes.alpha.array[0]).toBeGreaterThan(0);
  });

  it('steps and draws only up to the last live particle', () => {
    const p = new Particles(50, true);
    for (let i = 0; i < 10; i++) emitOne(p, i < 9 ? 0.05 : 1); // nine short-lived, then one long-lived at slot 9
    for (let i = 0; i < 4; i++) p.update(FRAME);
    expect(p.points.geometry.drawRange.count).toBe(10); // slot 9 still alive: up to it
    emitOne(p, 1); // slot 10
    for (let i = 0; i < 2; i++) p.update(FRAME);
    expect(p.points.geometry.drawRange.count).toBe(11);
  });

  it('moves and fades a particle the same as before (one frame of a known particle)', () => {
    const p = new Particles(10, false);
    p.emit(new THREE.Vector3(1, 2, 3), new THREE.Vector3(2, 1, -1), new THREE.Color(1, 1, 1), 0.5, 0.2, 1, 9.8, 0.8);
    p.update(0.1);
    const a = p.points.geometry.attributes;
    const damp = Math.exp(-0.2);
    const vy = 1 - 9.8 * 0.1;
    expect(Array.from(a.position.array.slice(0, 3))).toEqual([1 + 2 * damp * 0.1, 2 + vy * 0.1, 3 - damp * 0.1].map((x) => expect.closeTo(x, 5)));
    expect(a.alpha.array[0]).toBeCloseTo((1 - 0.2) * 0.8, 5); // a fifth of its life gone
    expect(a.size.array[0]).toBeCloseTo(0.2 * 1.2, 5);
  });
});

describe('smoke motion', () => {
  beforeEach(() => {
    // Only texture painting is stubbed; particle integration and GPU buffers are real.
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
    }) }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  const sample = (frames: number[], gravity: number) => {
    const p = new Particles(1, false, 0, 'puff');
    p.emit(new THREE.Vector3(1, 2, 3), new THREE.Vector3(2, 1, -1), new THREE.Color(1, 1, 1), 2, 0.2, 1, gravity, 0.8);
    for (const dt of frames) p.update(dt);
    const a = p.points.geometry.attributes;
    const result = [...a.position.array.slice(0, 3), a.alpha.array[0], a.size.array[0]];
    p.points.geometry.dispose();
    p.material.dispose();
    return result;
  };

  it('drifts, rises, grows and fades consistently at different frame rates and through a hitch', () => {
    for (const gravity of [-0.5, 9.8]) {
      const reference = sample(Array(120).fill(1 / 240), gravity);
      const schedules = [30, 60, 144].map((fps) => Array(fps / 2).fill(1 / fps));
      schedules.push([0.1, ...Array(24).fill(1 / 60)]); // same half-second with one slow frame
      for (const frames of schedules) {
        sample(frames, gravity).forEach((value, i) => expect(value).toBeCloseTo(reference[i], 4));
      }
      expect(reference[0]).toBeGreaterThan(1);
      expect(reference[0]).toBeLessThan(2); // horizontal drag slows the initial 2 m/s
      expect(reference[2]).toBeLessThan(3);
      expect(reference[1]).toBeCloseTo(2 + 0.5 - gravity * 0.5 ** 2 / 2, 4);
      expect(reference[3]).toBeGreaterThan(0);
    }
  });

  it('fades in smoothly and removes an expired puff from the draw', () => {
    const p = new Particles(1, false, 0, 'puff');
    emitOne(p, 1);
    const alpha = () => p.points.geometry.attributes.alpha.array[0];
    p.update(0);
    expect(alpha()).toBe(0);
    p.update(0.01);
    const early = alpha();
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(0.1);
    p.update(0.03);
    expect(alpha()).toBeGreaterThan(early);
    p.update(1);
    expect(alpha()).toBe(0);
    expect(p.points.geometry.drawRange.count).toBe(0);
    p.points.geometry.dispose();
    p.material.dispose();
  });
});
