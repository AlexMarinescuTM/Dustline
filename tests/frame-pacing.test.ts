import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { FrameStats } from '../src/game/graphics';
import { clearOffscreenMarks, markLayer, markUntoned, setOffscreenMarks } from '../src/game/postFx';
import { releaseScene } from '../src/game/sceneResources';
import { SoldierDetail } from '../src/game/soldierDetail';

describe('rolling frame diagnostics', () => {
  it('distinguishes the nearest-rank P99 from the mean of the slowest 1%', () => {
    const stats = new FrameStats();
    for (let i = 0; i <= 198; i++) stats.frame(i * 0.002);
    stats.frame(0.436);
    stats.frame(0.516);
    expect(stats.report?.p99Ms).toBeCloseTo(2);
    expect(stats.report?.lowFps).toBeCloseTo(1000 / 60);
    expect(stats.report?.maxMs).toBeCloseTo(80);
    expect(stats.report?.over33).toBe(2);
    expect(stats.report?.over50).toBe(1);
  });

  it('retains a visible freeze across reports, ages it out, and skips hidden time', () => {
    const stats = new FrameStats();
    stats.frame(0);
    stats.frame(1);
    for (let i = 1; i <= 50; i++) stats.frame(1 + i * 0.01);
    expect(stats.report?.maxMs).toBe(1000);
    for (let i = 51; i <= 700; i++) stats.frame(1 + i * 0.01);
    expect(stats.report?.maxMs).toBeCloseTo(10);
    expect(stats.report?.lowFps).toBeCloseTo(100);
    stats.reset();
    stats.frame(500);
    expect(stats.report).toBeNull();
    stats.frame(500.5);
    expect(stats.report?.maxMs).toBe(500);
  });
});

describe('match lifetime', () => {
  it('detaches materials once, including hidden meshes, preserving shared texture data', () => {
    const scene = new THREE.Scene();
    const texture = new THREE.Texture();
    const mat = new THREE.MeshBasicMaterial({ map: texture });
    const shape = new THREE.BoxGeometry();
    const first = new THREE.Mesh(shape, mat);
    first.visible = false;
    const second = new THREE.Mesh(shape, [mat, mat]);
    scene.add(first, second);
    const disposed = vi.spyOn(mat, 'dispose');
    const released = vi.spyOn(shape, 'dispose');
    const textureRelease = vi.spyOn(texture, 'dispose');
    releaseScene(scene);
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(released).toHaveBeenCalledTimes(1);
    expect(textureRelease).not.toHaveBeenCalled();
    expect(scene.children).toHaveLength(0);
  });

  it('does not retune marks from a previous match', () => {
    const glass = markLayer(new THREE.MeshBasicMaterial({ opacity: 0.1 }), 0.03);
    const dot = markUntoned(new THREE.MeshBasicMaterial());
    setOffscreenMarks(true);
    clearOffscreenMarks();
    setOffscreenMarks(true);
    expect(glass.opacity).toBe(0.1);
    expect(dot.opacity).toBe(1);
    clearOffscreenMarks();
  });
});

it('reduces distant geometry and shadows with hysteresis and restores detail under magnification', async () => {
  await MeshoptSimplifier.ready;
  const detail = new SoldierDetail();
  const near = new THREE.SphereGeometry(0.1, 48, 32);
  const mesh = new THREE.Mesh(near, new THREE.MeshStandardMaterial());
  const group = new THREE.Group();
  group.add(mesh);
  mesh.castShadow = true;
  detail.weapon(mesh);
  detail.nearShadow(group, mesh.material);
  detail.update(16 ** 2, 1);
  expect(mesh.geometry.index!.count).toBeLessThan(near.index!.count);
  expect(mesh.geometry.attributes.uv).toBe(near.attributes.uv);
  expect(mesh.castShadow).toBe(false);
  detail.update(14 ** 2, 1);
  expect(mesh.geometry).not.toBe(near);
  detail.update(30 ** 2, 4);
  expect(mesh.geometry).toBe(near);
  expect(mesh.castShadow).toBe(true);
});

it('shares the menu hand job with deploy and waits for the final boot message', async () => {
  const { prewarmHands, handPartCount } = await import('../src/game/handPoses');
  const stop = vi.fn();
  const post = vi.fn();
  let send!: () => void;
  class WorkerStub {
    postMessage = post;
    terminate = stop;
    onmessage?: (message: unknown) => void;
    constructor() {
      const part = { position: new Float32Array(3), normal: new Float32Array(3), index: new Uint32Array(3) };
      send = () => this.onmessage?.({ data: { boot: { upper: part, sole: part, laces: part } } });
    }
  }
  vi.stubGlobal('Worker', WorkerStub);
  try {
    const menu = prewarmHands();
    const progress = vi.fn();
    const deploy = prewarmHands(progress);
    expect(menu).toBe(deploy);
    expect(post).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    send();
    await deploy;
    expect(progress).toHaveBeenLastCalledWith(handPartCount);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(prewarmHands()).toBe(menu);
  } finally {
    vi.unstubAllGlobals();
  }
});
