import { describe, expect, it } from 'vitest';
import { ARENA } from '../shared/map';
import { POWER_LINES, ruinLayout } from '../src/game/clutter';
import { LANDMARKS, ruinSites, TOWN, townLayout, type Building } from '../src/game/skyline';

const town = () => townLayout(ruinSites(ruinLayout()), POWER_LINES);
const EYE = 1.6;
const WALL = 5; // the perimeter walls' height (shared/map.ts)

/** The furthest a building reaches from its centre, on the ground. */
const reach = (b: Building) => Math.hypot(b.w, b.d) / 2;

describe('the town round the arena', () => {
  it('is the same every time (every player sees the same skyline)', () => {
    expect(town()).toEqual(town());
    expect(ruinLayout()).toEqual(ruinLayout());
  });

  it('is a town: well over a hundred buildings, some of them tower blocks', () => {
    const t = town();
    expect(t.length).toBeGreaterThan(150);
    expect(t.filter((b) => b.kind === 'tower').length).toBeGreaterThan(5);
  });

  it('stands well outside the arena, clear of the broken buildings, the power lines and the landmarks', () => {
    const sites = ruinSites(ruinLayout());
    for (const b of town()) {
      expect(Math.max(Math.abs(b.x), Math.abs(b.z)) - reach(b)).toBeGreaterThan(ARENA + 15);
      for (const s of sites) expect(Math.hypot(b.x - s.x, b.z - s.z)).toBeGreaterThan(s.r);
      for (const l of LANDMARKS) expect(Math.hypot(b.x - l.x, b.z - l.z)).toBeGreaterThan(reach(b));
      for (const [[ax, az], [bx, bz]] of POWER_LINES) {
        const dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((b.x - ax) * dx + (b.z - az) * dz) / (dx * dx + dz * dz)));
        expect(Math.hypot(b.x - ax - t * dx, b.z - az - t * dz)).toBeGreaterThan(TOWN.plot * 0.6 - 4);
      }
    }
  });

  it('shows over the walls from the middle of the arena', () => {
    // The sight line from eye height at the centre over the top of the nearest wall
    const over = (b: Building) => {
      const dist = Math.max(Math.abs(b.x), Math.abs(b.z));
      return b.floors * TOWN.storey > EYE + ((WALL - EYE) * dist) / ARENA;
    };
    const seen = town().filter(over);
    expect(seen.length).toBeGreaterThan(40);
    // ... on every side
    for (const side of [(b: Building) => b.z < -ARENA, (b: Building) => b.z > ARENA, (b: Building) => b.x < -ARENA, (b: Building) => b.x > ARENA])
      expect(seen.filter(side).length).toBeGreaterThan(8);
  });
});
