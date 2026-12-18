import type { Quaternion } from 'three';

/**
 * A cubic through timed wrist rotations. Choose equivalent signs on the same
 * hemisphere before blending, so a change of quaternion sign can't flip the hand.
 * Adjacent segments share a tangent except at a held pose, where both stop.
 */
export function rotationAt(keys: readonly { t: number }[], poses: readonly Quaternion[], i: number, u: number, out: Quaternion) {
  const a = poses[i], b = poses[i + 1];
  const prev = poses[i - 1] ?? a, next = poses[i + 2] ?? b;
  const ab = a.dot(b), pa = prev.dot(a), bn = b.dot(next);
  const sign = ab < 0 ? -1 : 1;
  const dt = keys[i + 1].t - keys[i].t;
  const held = 1 - 1e-8;
  const left = i === 0 || Math.max(Math.abs(pa), Math.abs(ab)) >= held ? 0 : dt / (keys[i + 1].t - keys[i - 1].t);
  const right = i + 2 >= keys.length || Math.max(Math.abs(ab), Math.abs(bn)) >= held ? 0 : dt / (keys[i + 2].t - keys[i].t);
  const k = u * u * (3 - 2 * u);
  const m = left * u * (1 - u) ** 2;
  const n = -right * u * u * (1 - u);
  const component = (axis: 'x' | 'y' | 'z' | 'w') =>
    (1 - k - n) * a[axis] + (k + m) * sign * b[axis]
    - m * (pa < 0 ? -1 : 1) * prev[axis] + n * sign * (bn < 0 ? -1 : 1) * next[axis];
  return out.set(component('x'), component('y'), component('z'), component('w')).normalize();
}
