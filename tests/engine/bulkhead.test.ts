// Bulkheads: without them a slow dependency exhausts the shared pool; with them only its requests fail.
import { describe, expect, it } from 'vitest';
import { computePool, makePoolResult } from '../../src/engine/resilience/bulkhead';
import { retryStormDemo } from '../../src/presets/demos';
import { run } from './helpers';

describe('bulkheads', () => {
  it('off: pool exhausted, everything scales down; on: only the slow dependency fails', () => {
    const off = run(retryStormDemo(), 120).snapshot();
    expect(off.components.app.saturatedBy).toBe('pool');
    const s = retryStormDemo();
    s.components.app.settings.bulkheads.enabled = true;
    const on = run(s, 120).snapshot();
    expect(on.headlineLive.successRate).toBeGreaterThan(off.headlineLive.successRate);
    // with bulkheads only requests needing the profile (15%) can be lost to the pool
    expect(on.components.app.rejectedByReason.overloaded).toBeLessThanOrEqual(0.15 * 1000 + 1e-6);
    expect(on.components.app.poolFill!.profileApi).toBeGreaterThan(1);
  });

  it('pool maths', () => {
    const r = makePoolResult(2);
    computePool(50, Float64Array.from([500, 10]), 400, false, r);
    expect(r.coreScale).toBeCloseTo(400 / 560, 12);
    computePool(50, Float64Array.from([500, 10]), 300, true, r);
    expect(r.coreScale).toBe(1);
    expect(r.depScale[0]).toBeCloseTo(100 / 500, 12);
    expect(r.depScale[1]).toBe(1);
  });
});
