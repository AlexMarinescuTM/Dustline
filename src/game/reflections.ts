// Echoes off the level: where a loud sound (a gunshot, a blast) bounces off the walls, containers
// and crates between where it was made and where you hear it. Each echo is played from its point on
// the wall, late by the extra length of its path, so a shot next to a container has a hard slap
// right after it, and a shot in the open has none. Shooters that sound real do this (Modern Warfare
// 2019 traces rays into the level and plays reflections where they land); here the level is a few
// dozen boxes, so the first-order reflections can be found exactly.
//
// The image-source method: a flat face reflects the sound as if it came from the source's mirror
// image behind the face. The line from the listener to that image crosses the face's plane at the
// reflection point, and the echo is heard if that point is on the face and nothing blocks either
// leg of its path.
import type { Box, BoxKind } from '../../shared/map';
import { lineOfSight } from '../../shared/physics';
import type { Vec3 } from '../../shared/math';

/** One echo: where it is heard from, how far it travelled, and how much of the sound it carries. */
export interface Reflection {
  at: Vec3; // the point on the face
  path: number; // source → face → listener (m)
  extra: number; // how much longer than the direct path (m)
  level: number; // the share of the sound the face sends back (0–1), before distance
  cutoff: number; // its low-pass (Hz): soft faces send back less of the highs
}

/** How much each kind of box sends back, and how bright the echo is. */
const FACE: Record<BoxKind, { level: number; cutoff: number }> = {
  wall: { level: 0.75, cutoff: 7000 }, // rendered block walls
  concrete: { level: 0.8, cutoff: 8000 },
  barrier: { level: 0.7, cutoff: 7000 },
  container: { level: 0.85, cutoff: 9000 }, // corrugated steel: bright and hard
  crate: { level: 0.45, cutoff: 4000 }, // plywood, small: a dull knock back
  sandbag: { level: 0.2, cutoff: 1800 }, // sand soaks most of it up
};

const MIN_EXTRA = 1.5; // closer than this, an echo merges with the sound itself (m)
const LIFT = 0.05; // how far off the face the visibility checks start (m)
const AXES = [0, 2] as const;
const SIDES = [-1, 1] as const;

/** A face that could reflect, before its visibility checks. */
interface Candidate extends Reflection {
  score: number; // what the echoes are ranked by: level over path
  a: 0 | 2; // the axis the face is across
  side: -1 | 1; // which way it faces along it
}

/**
 * The first-order echoes of a sound made at `src` heard at `ears`, strongest first, at most `max`,
 * none with a path over `maxPath` metres. Only the boxes' upright faces reflect here (the ground's
 * reflection arrives with the sound itself).
 */
export function reflections(src: Vec3, ears: Vec3, boxes: Box[], max = 6, maxPath = 140): Reflection[] {
  const direct = Math.hypot(ears[0] - src[0], ears[1] - src[1], ears[2] - src[2]);
  // Every face that could reflect, scored first: the two visibility checks are what cost, so they run
  // strongest first and stop once `max` echoes are found (the same echoes, in the same order, as
  // checking them all and keeping the best).
  const found: Candidate[] = [];
  for (const box of boxes) {
    const face = FACE[box.kind];
    for (const a of AXES) {
      const b = 2 - a; // the face's other horizontal axis
      for (const side of SIDES) {
        const c = side > 0 ? box.max[a] : box.min[a];
        // Both must be in front of the face
        if ((src[a] - c) * side <= 0 || (ears[a] - c) * side <= 0) continue;
        const image: Vec3 = [src[0], src[1], src[2]];
        image[a] = 2 * c - src[a];
        const u = (c - ears[a]) / (image[a] - ears[a]);
        const at: Vec3 = [ears[0] + u * (image[0] - ears[0]), ears[1] + u * (image[1] - ears[1]), ears[2] + u * (image[2] - ears[2])];
        at[a] = c;
        if (at[b] < box.min[b] || at[b] > box.max[b] || at[1] < box.min[1] || at[1] > box.max[1]) continue;
        const path = Math.hypot(image[0] - ears[0], image[1] - ears[1], image[2] - ears[2]);
        const extra = path - direct;
        if (path > maxPath || extra < MIN_EXTRA) continue;
        // A small face sends back less, the lows most of all: scale by its size against ~3 m
        const size = Math.min(1, Math.sqrt((box.max[b] - box.min[b]) * (box.max[1] - box.min[1])) / 3);
        const level = face.level * (0.35 + 0.65 * size);
        found.push({ at, path, extra, level, cutoff: face.cutoff * (0.7 + 0.3 * size), score: level / Math.max(1, path), a, side });
      }
    }
  }
  found.sort((p, q) => q.score - p.score); // stable, so ties keep the boxes' order
  const out: Reflection[] = [];
  const off: Vec3 = [0, 0, 0];
  for (const r of found) {
    if (out.length >= max) break;
    off[0] = r.at[0];
    off[1] = r.at[1];
    off[2] = r.at[2];
    off[r.a] += r.side * LIFT;
    if (!lineOfSight(src, off, boxes) || !lineOfSight(off, ears, boxes)) continue;
    out.push({ at: r.at, path: r.path, extra: r.extra, level: r.level, cutoff: r.cutoff });
  }
  return out;
}
