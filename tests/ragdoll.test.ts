import { describe, expect, it } from 'vitest';
import { Group, Object3D, Vector3 } from 'three';
import { J, Ragdoll } from '../src/game/ragdoll';

function fallingBody() {
  // A bent-limb humanoid and a separate rifle, away from map boxes and above the ground.
  const points = [
    [0, 1.65, 0], [-0.2, 1.4, 0], [0.2, 1.4, 0],
    [-0.3, 1.12, -0.08], [0.3, 1.12, -0.08], [-0.22, 1, -0.3], [0.22, 1, -0.3],
    [-0.13, 0.9, 0], [0.13, 0.9, 0], [-0.13, 0.5, -0.06], [0.13, 0.5, -0.06],
    [-0.13, 0.1, 0], [0.13, 0.1, 0], [-0.13, 0.04, -0.15], [0.13, 0.04, -0.15],
    [0, 1.2, 0.18], [0, 1.2, -0.15], [0.4, 1.2, -0.1], [0.4, 1.2, -0.8], [0.4, 1, -0.2],
  ].map(([x, y, z]) => new Vector3(x + 1000, y + 3, z));
  const body = new Ragdoll(points, points.map(() => new Vector3(1, -1, 0)));
  const root = new Group();
  const head = new Object3D();
  head.position.copy(points[J.HEAD]);
  root.add(head);
  body.bind([{ obj: head, anchor: J.HEAD, axis: [[J.SH_L, J.SH_R], J.HEAD], side: [J.SH_L, J.SH_R] }]);
  const step = (dt: number) => {
    body.update(dt);
    body.apply(root);
    return head.position.clone();
  };
  return { body, root, head, step };
}

describe('ragdoll rendering between physics steps', () => {
  it('moves on the intervening 240 FPS frames instead of holding a 120 Hz pose', () => {
    const { step } = fallingBody();
    const frames = Array.from({ length: 10 }, () => step(1 / 240));
    // After the initial interpolation delay, odd frames lie midway between solver poses.
    for (let i = 2; i < frames.length - 1; i += 2) {
      expect(frames[i].distanceTo(frames[i - 1])).toBeGreaterThan(1e-4);
      const midpoint = frames[i - 1].clone().lerp(frames[i + 1], 0.5);
      expect(frames[i].distanceTo(midpoint)).toBeLessThan(1e-8);
    }
  });

  it('draws the same falling pose at equal elapsed time across frame rates', () => {
    const simulate = (fps: number) => {
      const { step, head } = fallingBody();
      for (let i = 0; i < fps / 2; i++) step(1 / fps);
      return { position: head.position.clone(), rotation: head.quaternion.clone() };
    };
    const reference = simulate(240);
    for (const fps of [30, 60, 144]) {
      const actual = simulate(fps);
      expect(actual.position.distanceTo(reference.position)).toBeLessThan(1e-7);
      expect(actual.rotation.angleTo(reference.rotation)).toBeLessThan(1e-7);
    }
  });

  it('shows the settled pose immediately without interpolating back to the death pose', () => {
    const { body, root, head, step } = fallingBody();
    const start = head.position.clone();
    body.settle(0.2);
    body.apply(root);
    const settled = head.position.clone();
    expect(settled.distanceTo(start)).toBeGreaterThan(0.1);
    expect(step(0).distanceTo(settled)).toBeLessThan(1e-8);
    expect(step(1 / 240).distanceTo(settled)).toBeLessThan(1e-8);
  });
});
