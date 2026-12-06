// Rejected requests appear in the sink split by reason, and the success rate drops accordingly.
import { describe, expect, it } from 'vitest';
import { REJECT_REASONS } from '../../src/model/ids';
import { defaultScenario } from '../../src/model/defaults';
import { holdAt, run, totalDrops } from './helpers';

describe('rejected sink and success rate', () => {
  it('reasons sum to the total; success = served ÷ (served + rejected)', () => {
    const s = holdAt(defaultScenario()); // 3,000 req/s vs app 2,000
    const e = run(s, 30);
    const snap = e.snapshot();
    const sumReasons = REJECT_REASONS.reduce((a, r) => a + snap.rejectedRps[r], 0);
    expect(sumReasons).toBeCloseTo(totalDrops(snap), 9);
    expect(snap.rejectedRps.overloaded).toBeCloseTo(1000, 6);
    expect(snap.rejectedEdges.app).toBeCloseTo(1000, 6);
    expect(snap.headlineLive.successRate).toBeCloseTo(2 / 3, 6);
    const u = snap.units;
    expect(snap.headlineLive.successRate).toBeCloseTo(u.servedRps / (u.servedRps + u.rejectedRps), 9);
    const totals = REJECT_REASONS.reduce((a, r) => a + snap.rejectedTotals[r], 0);
    expect(totals).toBeCloseTo(1000 * 30, -1);
    expect(snap.headlineLive.successRateCum).toBeCloseTo(2 / 3, 3);
  });

  it('zero drops is exact (tiny rejections clamp to 0)', () => {
    const e = run(defaultScenario(), 10);
    const snap = e.snapshot();
    expect(totalDrops(snap)).toBe(0);
    expect(snap.headlineLive.successRate).toBe(1);
  });
});
