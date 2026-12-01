import { describe, expect, it } from 'vitest';
import { confidenceLabel, countBy, logit, shrink, sigmoid, topN, wilson } from '../src/core/stats.ts';

describe('stats', () => {
  it('wilson interval matches the textbook value', () => {
    const r = wilson(7, 10);
    expect(r.rate).toBeCloseTo(0.7);
    expect(r.lo).toBeCloseTo(0.3968, 3);
    expect(r.hi).toBeCloseTo(0.8922, 3);
    expect(wilson(0, 0)).toMatchObject({ lo: 0, hi: 1 });
  });
  it('shrink pulls small samples toward the prior', () => {
    expect(shrink(3, 3, 0.5, 4)).toBeCloseTo(5 / 7);
    expect(shrink(0, 0, 0.5, 4)).toBe(0.5);
  });
  it('logit and sigmoid are inverses', () => {
    expect(sigmoid(logit(0.73))).toBeCloseTo(0.73);
  });
  it('labels sample sizes and counts', () => {
    expect([confidenceLabel(3), confidenceLabel(8), confidenceLabel(20)]).toEqual(['thin', 'moderate', 'solid']);
    expect(topN(countBy(['a', 'b', 'a', 'c', 'a', 'b'], (x) => x), 2)).toEqual([['a', 3], ['b', 2]]);
  });
});
