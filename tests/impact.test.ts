import { describe, expect, it } from 'vitest';
import { IMPACT_LOOK } from '../src/game/Effects';

describe('bullet impacts by surface', () => {
  it('metal throws sparks, never dust or smoke', () => {
    expect(IMPACT_LOOK.metal.dust).toBe(0);
    expect(IMPACT_LOOK.metal.puff).toBe(0);
    for (const s of ['stone', 'masonry', 'wood', 'sand'] as const) expect(IMPACT_LOOK.metal.sparks).toBeGreaterThan(IMPACT_LOOK[s].sparks);
  });

  it('soft surfaces throw dust and no sparks', () => {
    for (const s of ['wood', 'sand'] as const) {
      expect(IMPACT_LOOK[s].sparks).toBe(0);
      expect(IMPACT_LOOK[s].dust).toBeGreaterThan(0);
    }
  });
});
