// Grid navigation for bots: a 1 m grid over the arena + A* path finding.
import { ARENA, MAP_BOXES } from '../shared/map';
import { PLAYER_RADIUS } from '../shared/constants';
import type { Vec3 } from '../shared/math';

const CELL = 1;
const N = Math.round((ARENA * 2) / CELL);
const CLEARANCE = PLAYER_RADIUS + 0.15;
const groundBoxes = MAP_BOXES.filter((b) => b.min[1] < 1.0);

const blocked = new Uint8Array(N * N);

function pointBlocked(x: number, z: number, clearance: number): boolean {
  if (Math.abs(x) > ARENA - clearance || Math.abs(z) > ARENA - clearance) return true;
  for (const b of groundBoxes) {
    if (x > b.min[0] - clearance && x < b.max[0] + clearance && z > b.min[2] - clearance && z < b.max[2] + clearance) {
      return true;
    }
  }
  return false;
}

const cellX = (i: number) => -ARENA + (i + 0.5) * CELL;
const toCell = (v: number) => Math.min(N - 1, Math.max(0, Math.floor((v + ARENA) / CELL)));

for (let j = 0; j < N; j++) {
  for (let i = 0; i < N; i++) {
    blocked[j * N + i] = pointBlocked(cellX(i), cellX(j), CLEARANCE) ? 1 : 0;
  }
}

const freeCells: number[] = [];
for (let k = 0; k < N * N; k++) if (!blocked[k]) freeCells.push(k);

export function randomFreePoint(): Vec3 {
  const k = freeCells[Math.floor(Math.random() * freeCells.length)];
  return [cellX(k % N), 0, cellX(Math.floor(k / N))];
}

function nearestFree(i: number, j: number): number {
  if (!blocked[j * N + i]) return j * N + i;
  for (let r = 1; r < 6; r++) {
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        if (!blocked[nj * N + ni]) return nj * N + ni;
      }
    }
  }
  return -1;
}

/** True if a bot can walk in a straight line from a to b. */
export function segmentClear(a: Vec3, b: Vec3): boolean {
  const dx = b[0] - a[0], dz = b[2] - a[2];
  const len = Math.hypot(dx, dz);
  const steps = Math.ceil(len / 0.3);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    if (pointBlocked(a[0] + dx * t, a[2] + dz * t, PLAYER_RADIUS + 0.05)) return false;
  }
  return true;
}

// --- A* -------------------------------------------------------------------
const gScore = new Float32Array(N * N);
const came = new Int32Array(N * N);
const closed = new Uint8Array(N * N);
const SQRT2 = Math.SQRT2;

class MinHeap {
  private items: number[] = [];
  private prio: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, p: number) {
    const a = this.items, q = this.prio;
    a.push(item); q.push(p);
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (q[parent] <= q[i]) break;
      [a[parent], a[i]] = [a[i], a[parent]];
      [q[parent], q[i]] = [q[i], q[parent]];
      i = parent;
    }
  }
  pop(): number {
    const a = this.items, q = this.prio;
    const top = a[0];
    const lastI = a.pop()!, lastP = q.pop()!;
    if (a.length > 0) {
      a[0] = lastI; q[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && q[l] < q[m]) m = l;
        if (r < a.length && q[r] < q[m]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        [q[m], q[i]] = [q[i], q[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Returns a list of waypoints from `from` to `to`, or null if unreachable. */
export function findPath(from: Vec3, to: Vec3): Vec3[] | null {
  const start = nearestFree(toCell(from[0]), toCell(from[2]));
  const goal = nearestFree(toCell(to[0]), toCell(to[2]));
  if (start < 0 || goal < 0) return null;
  const gi = goal % N, gj = Math.floor(goal / N);
  const h = (k: number) => {
    const dx = Math.abs((k % N) - gi), dz = Math.abs(Math.floor(k / N) - gj);
    return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
  };

  gScore.fill(Infinity);
  closed.fill(0);
  came.fill(-1);
  gScore[start] = 0;
  const open = new MinHeap();
  open.push(start, h(start));

  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const ci = cur % N, cj = Math.floor(cur / N);
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const nk = nj * N + ni;
        if (blocked[nk] || closed[nk]) continue;
        // No cutting corners
        if (di && dj && (blocked[cj * N + ni] || blocked[nj * N + ci])) continue;
        const g = gScore[cur] + (di && dj ? SQRT2 : 1);
        if (g < gScore[nk]) {
          gScore[nk] = g;
          came[nk] = cur;
          open.push(nk, g + h(nk));
        }
      }
    }
  }
  if (start !== goal && came[goal] < 0) return null;

  const path: Vec3[] = [];
  for (let k = goal; k !== start && k >= 0; k = came[k]) path.push([cellX(k % N), 0, cellX(Math.floor(k / N))]);
  path.reverse();
  if (path.length === 0) path.push([cellX(goal % N), 0, cellX(Math.floor(goal / N))]);
  return path;
}
