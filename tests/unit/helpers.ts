import { expect } from 'vitest';

/** |actual − expected| ≤ pct × |expected| */
export function expectWithinPct(actual: number, expected: number, pct: number): void {
  const err = Math.abs(actual - expected) / Math.abs(expected);
  expect(err, `${actual} vs ${expected} (error ${(err * 100).toFixed(3)}%)`).toBeLessThanOrEqual(pct);
}
