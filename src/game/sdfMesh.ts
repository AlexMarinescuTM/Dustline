// Organic shapes (hands, boots) as signed distance functions turned into smooth meshes.
//
// A signed distance function (SDF) gives, for any point, its distance to a shape's surface:
// negative inside, positive outside. Shapes built that way blend into each other smoothly (a
// finger flows into the palm, with webbing between the fingers), which joined capsules can't do.
// meshSdf samples the function on a grid and builds the surface with "surface nets": one vertex
// in each grid cell the surface passes through, moved onto the surface, and a quad across each
// grid edge the surface crosses. Normals come from the function's gradient, so the mesh shades
// smoothly at a modest triangle count. Grid blocks far from the surface are skipped, and each
// shape is only asked about the blocks it can reach (SdfScene), which keeps building quick.
import * as THREE from 'three';

export type V3 = [number, number, number];

/** A distance function: negative inside, positive outside, and changing no faster than the distance itself. */
export type Sdf = (x: number, y: number, z: number) => number;

// ---- Building blocks -------------------------------------------------------------------

/** Polynomial smooth minimum: the union of two shapes, blended over about `k` metres. */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Smooth maximum: the intersection of two shapes, with a fillet of about `k` metres. */
export function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

/**
 * A capsule whose radius changes from `ra` at `a` to `rb` at `b` (a "round cone"), optionally
 * flattened across its length: `flat` scales its thickness along `across` (a unit vector at right
 * angles to a→b), so 0.85 gives a finger's slightly oval section. Exact for flat = 1.
 */
export class RoundCone {
  private ax: number; private ay: number; private az: number;
  private dx: number; private dy: number; private dz: number;
  private len: number;
  private ux = 0; private uy = 0; private uz = 0; // `across`, when flattened
  private squash: number;
  readonly centre: V3;
  readonly reach: number;

  constructor(a: V3, b: V3, readonly ra: number, readonly rb: number, flat = 1, across?: V3) {
    this.ax = a[0]; this.ay = a[1]; this.az = a[2];
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    this.len = Math.hypot(dx, dy, dz) || 1e-9;
    this.dx = dx / this.len; this.dy = dy / this.len; this.dz = dz / this.len;
    this.squash = flat;
    if (flat !== 1 && across) [this.ux, this.uy, this.uz] = across;
    this.centre = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    this.reach = this.len / 2 + Math.max(ra, rb);
  }

  d(x: number, y: number, z: number): number {
    let px = x - this.ax, py = y - this.ay, pz = z - this.az;
    if (this.squash !== 1) {
      // Stretch space across the flattened direction: the shape gets thinner that way
      const s = (px * this.ux + py * this.uy + pz * this.uz) * (1 / this.squash - 1);
      px += this.ux * s; py += this.uy * s; pz += this.uz * s;
    }
    // Inigo Quilez's round cone: along the axis (t) and away from it (q)
    const t = px * this.dx + py * this.dy + pz * this.dz;
    const qx = px - this.dx * t, qy = py - this.dy * t, qz = pz - this.dz * t;
    const q = Math.sqrt(qx * qx + qy * qy + qz * qz);
    const l = this.len, r1 = this.ra, r2 = this.rb;
    const b = (r1 - r2) / l;
    const a = Math.sqrt(Math.max(0, 1 - b * b));
    const k = t * a - q * b; // which part of the shape is nearest: the first cap, the side or the second
    let dist: number;
    if (k < 0) dist = Math.sqrt(q * q + t * t) - r1;
    else if (k > a * l) dist = Math.sqrt(q * q + (t - l) * (t - l)) - r2;
    else dist = q * a + t * b - r1;
    return this.squash < 1 ? dist * this.squash : dist; // keep it from overstating the distance
  }
}

/** An ellipsoid with semi-axes `r` along the unit vectors `axes` (approximate distance, never too large). */
export class Ellipsoid {
  readonly reach: number;
  constructor(readonly centre: V3, private axes: [V3, V3, V3], private r: V3) {
    this.reach = Math.max(r[0], r[1], r[2]);
  }
  d(x: number, y: number, z: number): number {
    const px = x - this.centre[0], py = y - this.centre[1], pz = z - this.centre[2];
    const [a, b, c] = this.axes;
    const u = (px * a[0] + py * a[1] + pz * a[2]) / this.r[0];
    const v = (px * b[0] + py * b[1] + pz * b[2]) / this.r[1];
    const w = (px * c[0] + py * c[1] + pz * c[2]) / this.r[2];
    const k0 = Math.sqrt(u * u + v * v + w * w);
    if (k0 < 1e-12) return -Math.min(this.r[0], this.r[1], this.r[2]);
    const uu = u / this.r[0], vv = v / this.r[1], ww = w / this.r[2];
    const k1 = Math.sqrt(uu * uu + vv * vv + ww * ww);
    return (k0 * (k0 - 1)) / k1;
  }
}

/** A box with rounded edges (radius `round`), half-sizes `half` along the unit vectors `axes`. */
export class RoundBox {
  readonly reach: number;
  constructor(readonly centre: V3, private axes: [V3, V3, V3], private half: V3, private round: number) {
    this.reach = Math.hypot(half[0], half[1], half[2]);
  }
  d(x: number, y: number, z: number): number {
    const px = x - this.centre[0], py = y - this.centre[1], pz = z - this.centre[2];
    const [a, b, c] = this.axes;
    const r = this.round;
    const qx = Math.abs(px * a[0] + py * a[1] + pz * a[2]) - this.half[0] + r;
    const qy = Math.abs(px * b[0] + py * b[1] + pz * b[2]) - this.half[1] + r;
    const qz = Math.abs(px * c[0] + py * c[1] + pz * c[2]) - this.half[2] + r;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - r;
  }
}

/**
 * A side profile (points as [z, y], the way the gun parts are drawn: see gunParts' `side`)
 * extruded `halfWidth` either side of x = `x0`. Exact, with sharp edges. Used as the shape a hand grips.
 */
export function profileX(points: readonly (readonly number[])[], halfWidth: number, x0 = 0): Sdf {
  const pz = points.map((p) => p[0]), py = points.map((p) => p[1]);
  const n = points.length;
  return (x, y, z) => {
    // Distance to the outline in the (z, y) plane, negative inside (Inigo Quilez's polygon)
    let d = (z - pz[0]) ** 2 + (y - py[0]) ** 2;
    let s = 1;
    for (let i = 0, j = n - 1; i < n; j = i, i++) {
      const ez = pz[j] - pz[i], ey = py[j] - py[i];
      const wz = z - pz[i], wy = y - py[i];
      const t = Math.min(1, Math.max(0, (wz * ez + wy * ey) / (ez * ez + ey * ey)));
      const bz = wz - ez * t, by = wy - ey * t;
      d = Math.min(d, bz * bz + by * by);
      const c1 = y >= py[i], c2 = y < py[j], c3 = ez * wy > ey * wz;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    const d2 = s * Math.sqrt(d);
    const dx = Math.abs(x - x0) - halfWidth;
    return Math.min(Math.max(d2, dx), 0) + Math.hypot(Math.max(d2, 0), Math.max(dx, 0));
  };
}

/** A rounded box (sizes `w` × `h` × `d`, corner radius `r`) at `c`, turned `rx` radians about x. */
export function boxX(c: V3, w: number, h: number, d: number, r: number, rx = 0): Sdf {
  const cs = Math.cos(rx), sn = Math.sin(rx);
  const b = new RoundBox([0, 0, 0], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [w / 2, h / 2, d / 2], r);
  return (x, y, z) => {
    const px = x - c[0], py = y - c[1], pz = z - c[2];
    return b.d(px, py * cs + pz * sn, -py * sn + pz * cs);
  };
}

/** The union of several distance functions. */
export const union = (...fs: Sdf[]): Sdf => (x, y, z) => {
  let d = Infinity;
  for (const f of fs) d = Math.min(d, f(x, y, z));
  return d;
};

/** Anything with a distance and a bounding sphere (where its surface can be). */
export interface Shape {
  readonly centre: V3;
  readonly reach: number;
  d(x: number, y: number, z: number): number;
}

/**
 * A union of shapes in groups: the shapes of a group blend into each other (`blend` metres), and
 * each group blends into the `base` group (a finger into the palm) but not into the other groups
 * (fingers lying side by side stay apart). With no base, the groups simply join.
 */
export class SdfScene {
  constructor(
    readonly base: { shapes: Shape[]; blend: number } | null,
    readonly groups: { shapes: Shape[]; blend: number; join: number }[],
  ) {}

  /** The scene's distance, using only the shapes in `keep` (all when null). */
  d(x: number, y: number, z: number, keep: Uint8Array | null = null): number {
    let i = 0;
    let base = Infinity;
    if (this.base) {
      for (const s of this.base.shapes) {
        if (!keep || keep[i]) base = smin(base, s.d(x, y, z), this.base.blend);
        i++;
      }
    }
    let best = base;
    for (const g of this.groups) {
      let gd = Infinity;
      for (const s of g.shapes) {
        if (!keep || keep[i]) gd = gd === Infinity ? s.d(x, y, z) : smin(gd, s.d(x, y, z), g.blend);
        i++;
      }
      if (gd !== Infinity) best = Math.min(best, base === Infinity ? gd : smin(base, gd, g.join));
    }
    return best;
  }

  /** Every shape, in the order `keep` refers to them. */
  shapes(): Shape[] {
    return [...(this.base?.shapes ?? []), ...this.groups.flatMap((g) => g.shapes)];
  }

  /** The largest blend anywhere: how far a shape's influence reaches past its own surface. */
  maxBlend(): number {
    return Math.max(this.base?.blend ?? 0, ...this.groups.map((g) => Math.max(g.blend, g.join)));
  }

  /** The box that holds every shape. */
  bounds(): { min: V3; max: V3 } {
    const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
    for (const s of this.shapes()) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], s.centre[k] - s.reach);
        max[k] = Math.max(max[k], s.centre[k] + s.reach);
      }
    }
    return { min, max };
  }
}

// ---- Meshing ---------------------------------------------------------------------------

export interface MeshOptions {
  /** Grid spacing (m): the mesh's level of detail. */
  cell: number;
  /** Where to mesh. Default: the scene's bounds. */
  min?: V3;
  max?: V3;
}

const BLOCK = 6; // cells per block side

/**
 * Meshes `f`: a plain distance function, or an SdfScene (much quicker: each block of the grid
 * only asks the shapes near it). Returns an indexed geometry with positions and normals, or null
 * when the surface doesn't pass through the box at all.
 */
export function meshSdf(f: Sdf | SdfScene, opts: MeshOptions): THREE.BufferGeometry | null {
  const h = opts.cell;
  const scene = f instanceof SdfScene ? f : null;
  const all = scene ? scene.shapes() : [];
  const sdf: Sdf = scene ? (x, y, z) => scene.d(x, y, z) : (f as Sdf);
  let min = opts.min, max = opts.max;
  if (!min || !max) {
    if (!scene) throw new Error('meshSdf: give the bounds of a plain distance function');
    const b = scene.bounds();
    min ??= b.min;
    max ??= b.max;
  }
  // Pad by two cells, and round up to whole blocks
  const ox = min[0] - 2 * h, oy = min[1] - 2 * h, oz = min[2] - 2 * h;
  const blocks = (lo: number, hi: number) => Math.max(1, Math.ceil((hi - lo + 4 * h) / (h * BLOCK)));
  const bx = blocks(min[0], max[0]), by = blocks(min[1], max[1]), bz = blocks(min[2], max[2]);
  const nx = bx * BLOCK + 1, ny = by * BLOCK + 1, nz = bz * BLOCK + 1; // grid points per axis
  const idx = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz);
  const state = new Uint8Array(nx * ny * nz); // 0 unset, 1 estimate (skipped block), 2 exact
  const live = new Uint8Array(bx * by * bz); // blocks the surface may pass through
  const keep = scene ? new Uint8Array(all.length) : null;
  const blend = scene ? scene.maxBlend() : 0;
  const half = (Math.sqrt(3) * BLOCK * h) / 2; // a block's centre to its corners

  for (let kb = 0; kb < bz; kb++) {
    for (let jb = 0; jb < by; jb++) {
      for (let ib = 0; ib < bx; ib++) {
        const cx = ox + (ib + 0.5) * BLOCK * h, cy = oy + (jb + 0.5) * BLOCK * h, cz = oz + (kb + 0.5) * BLOCK * h;
        let local: Uint8Array | null = null;
        let dc: number;
        if (scene && keep) {
          // The shapes that can matter here: any whose bounding sphere comes near the block
          let near = 0;
          for (let s = 0; s < all.length; s++) {
            const sh = all[s];
            const gap = Math.hypot(cx - sh.centre[0], cy - sh.centre[1], cz - sh.centre[2]) - sh.reach - half;
            keep[s] = gap < blend + h ? 1 : 0;
            near += keep[s];
          }
          dc = near ? scene.d(cx, cy, cz, keep) : Infinity;
          local = keep;
        } else dc = sdf(cx, cy, cz);
        const skip = !(Math.abs(dc) <= half + h);
        const i0 = ib * BLOCK, j0 = jb * BLOCK, k0 = kb * BLOCK;
        if (skip) {
          const fill = Number.isFinite(dc) ? dc : 1;
          for (let k = k0; k <= k0 + BLOCK; k++)
            for (let j = j0; j <= j0 + BLOCK; j++)
              for (let i = i0; i <= i0 + BLOCK; i++) {
                const n = idx(i, j, k);
                if (state[n] === 0) {
                  val[n] = fill;
                  state[n] = 1;
                }
              }
          continue;
        }
        live[ib + bx * (jb + by * kb)] = 1;
        for (let k = k0; k <= k0 + BLOCK; k++)
          for (let j = j0; j <= j0 + BLOCK; j++)
            for (let i = i0; i <= i0 + BLOCK; i++) {
              const n = idx(i, j, k);
              if (state[n] === 2) continue;
              val[n] = scene ? scene.d(ox + i * h, oy + j * h, oz + k * h, local) : sdf(ox + i * h, oy + j * h, oz + k * h);
              state[n] = 2;
            }
      }
    }
  }

  // One vertex per cell the surface crosses: the mean of the crossings on its 12 edges
  const cellVert = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cidx = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k);
  const pos: number[] = [];
  const corner = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ];
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const cv = new Float64Array(8);
  for (let kb = 0; kb < bz; kb++)
    for (let jb = 0; jb < by; jb++)
      for (let ib = 0; ib < bx; ib++) {
        if (!live[ib + bx * (jb + by * kb)]) continue;
        for (let k = kb * BLOCK; k < (kb + 1) * BLOCK; k++)
          for (let j = jb * BLOCK; j < (jb + 1) * BLOCK; j++)
            for (let i = ib * BLOCK; i < (ib + 1) * BLOCK; i++) {
              let mask = 0;
              for (let c = 0; c < 8; c++) {
                cv[c] = val[idx(i + corner[c][0], j + corner[c][1], k + corner[c][2])];
                if (cv[c] < 0) mask |= 1 << c;
              }
              if (mask === 0 || mask === 255) continue;
              let sx = 0, sy = 0, sz = 0, n = 0;
              for (const [a, b] of edges) {
                const va = cv[a], vb = cv[b];
                if (va < 0 === vb < 0) continue;
                const t = va / (va - vb);
                sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t;
                sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t;
                sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t;
                n++;
              }
              cellVert[cidx(i, j, k)] = pos.length / 3;
              pos.push(ox + (i + sx / n) * h, oy + (j + sy / n) * h, oz + (k + sz / n) * h);
            }
      }
  if (pos.length === 0) return null;

  // A quad across every grid edge the surface crosses, joining the four cells round that edge
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // Split along the shorter diagonal, so the surface doesn't crease
    const dist2 = (p: number, q: number) =>
      (pos[p * 3] - pos[q * 3]) ** 2 + (pos[p * 3 + 1] - pos[q * 3 + 1]) ** 2 + (pos[p * 3 + 2] - pos[q * 3 + 2]) ** 2;
    const tri = (x: number, y: number, z: number) => (flip ? index.push(x, z, y) : index.push(x, y, z));
    if (dist2(a, c) <= dist2(b, d)) {
      tri(a, b, c);
      tri(a, c, d);
    } else {
      tri(a, b, d);
      tri(b, c, d);
    }
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const v0 = val[idx(i, j, k)];
        const in0 = v0 < 0;
        // Edge along x to (i+1, j, k): the cells round it differ in j and k
        if (i < nx - 1 && in0 !== val[idx(i + 1, j, k)] < 0)
          quad(cellVert[cidx(i, j - 1, k - 1)], cellVert[cidx(i, j, k - 1)], cellVert[cidx(i, j, k)], cellVert[cidx(i, j - 1, k)], !in0);
        if (j < ny - 1 && in0 !== val[idx(i, j + 1, k)] < 0)
          quad(cellVert[cidx(i - 1, j, k - 1)], cellVert[cidx(i - 1, j, k)], cellVert[cidx(i, j, k)], cellVert[cidx(i, j, k - 1)], !in0);
        if (k < nz - 1 && in0 !== val[idx(i, j, k + 1)] < 0)
          quad(cellVert[cidx(i - 1, j - 1, k)], cellVert[cidx(i, j - 1, k)], cellVert[cidx(i, j, k)], cellVert[cidx(i - 1, j, k)], !in0);
      }

  // Move each vertex onto the surface (a few Newton steps, never more than a cell) and take its
  // normal from the gradient. Near a shape, only the shapes near it are asked.
  const e = h * 0.25;
  const normals = new Float32Array(pos.length);
  const out = new Float32Array(pos.length);
  /** The unit gradient at a point (tetrahedral differences: four samples), and the distance there (their mean). */
  const grad = (x: number, y: number, z: number, g: Sdf, n: number[]): number => {
    const a = g(x + e, y - e, z - e), b = g(x - e, y - e, z + e), c = g(x - e, y + e, z - e), d = g(x + e, y + e, z + e);
    n[0] = a - b - c + d;
    n[1] = -a - b + c + d;
    n[2] = -a + b - c + d;
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    return (a + b + c + d) / 4;
  };
  const n3 = [0, 0, 0];
  for (let v = 0; v < pos.length; v += 3) {
    let x = pos[v], y = pos[v + 1], z = pos[v + 2];
    let g = sdf;
    if (scene && keep) {
      for (let s = 0; s < all.length; s++) {
        const sh = all[s];
        keep[s] = Math.hypot(x - sh.centre[0], y - sh.centre[1], z - sh.centre[2]) - sh.reach < blend + 2 * h ? 1 : 0;
      }
      g = (px, py, pz) => scene.d(px, py, pz, keep);
    }
    // Each step's four samples give the gradient and the distance; the last step's gradient,
    // taken within a hair of where the vertex ends up, is its normal
    const x0 = x, y0 = y, z0 = z;
    for (let it = 0; it < 3; it++) {
      const d = grad(x, y, z, g, n3);
      if (Math.abs(d) < h * 0.01) break;
      x -= n3[0] * d;
      y -= n3[1] * d;
      z -= n3[2] * d;
    }
    const moved = Math.hypot(x - x0, y - y0, z - z0);
    if (moved > h) {
      const s = h / moved;
      x = x0 + (x - x0) * s; y = y0 + (y - y0) * s; z = z0 + (z - z0) * s;
    }
    out[v] = x; out[v + 1] = y; out[v + 2] = z;
    normals[v] = n3[0]; normals[v + 1] = n3[1]; normals[v + 2] = n3[2];
  }

  // In a tight crease, vertices either side can be pulled across each other, folding a triangle
  // over (it shows as a dark fleck). Put the vertices of any folded triangle back where the grid
  // found them; their neighbours stay on the surface, so the crease only softens a little.
  for (let pass = 0; pass < 3; pass++) {
    let folded = 0;
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
      const ux = out[b] - out[a], uy = out[b + 1] - out[a + 1], uz = out[b + 2] - out[a + 2];
      const vx = out[c] - out[a], vy = out[c + 1] - out[a + 1], vz = out[c + 2] - out[a + 2];
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      const facing =
        fx * (normals[a] + normals[b] + normals[c]) + fy * (normals[a + 1] + normals[b + 1] + normals[c + 1]) + fz * (normals[a + 2] + normals[b + 2] + normals[c + 2]);
      if (facing >= 0) continue;
      for (const p of [a, b, c]) {
        if (out[p] === pos[p] && out[p + 1] === pos[p + 1] && out[p + 2] === pos[p + 2]) continue;
        out[p] = pos[p]; out[p + 1] = pos[p + 1]; out[p + 2] = pos[p + 2];
        folded++;
      }
    }
    if (!folded) break;
  }
  // Where two surfaces just touch (fingers side by side) the gradient is no guide: give the
  // vertices of any triangle still facing against its normals the normal of the faces round them.
  const wrong = new Uint8Array(pos.length / 3);
  const faceN = new Float32Array(index.length);
  let anyWrong = false;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ux = out[b] - out[a], uy = out[b + 1] - out[a + 1], uz = out[b + 2] - out[a + 2];
    const vx = out[c] - out[a], vy = out[c + 1] - out[a + 1], vz = out[c + 2] - out[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    faceN[t] = fx; faceN[t + 1] = fy; faceN[t + 2] = fz;
    const facing =
      fx * (normals[a] + normals[b] + normals[c]) + fy * (normals[a + 1] + normals[b + 1] + normals[c + 1]) + fz * (normals[a + 2] + normals[b + 2] + normals[c + 2]);
    if (facing < 0) {
      wrong[index[t]] = wrong[index[t + 1]] = wrong[index[t + 2]] = 1;
      anyWrong = true;
    }
  }
  if (anyWrong) {
    const acc = new Float32Array(pos.length);
    for (let t = 0; t < index.length; t += 3)
      for (let s = 0; s < 3; s++) {
        const v = index[t + s];
        if (!wrong[v]) continue;
        acc[v * 3] += faceN[t]; acc[v * 3 + 1] += faceN[t + 1]; acc[v * 3 + 2] += faceN[t + 2];
      }
    for (let v = 0; v < wrong.length; v++) {
      if (!wrong[v]) continue;
      const l = Math.hypot(acc[v * 3], acc[v * 3 + 1], acc[v * 3 + 2]);
      if (l > 0) {
        normals[v * 3] = acc[v * 3] / l; normals[v * 3 + 1] = acc[v * 3 + 1] / l; normals[v * 3 + 2] = acc[v * 3 + 2] / l;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(index);
  return geo;
}
