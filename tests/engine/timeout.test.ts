// Timeouts: S(timeout) from the survival curve, counted as 504 against the caller.
import { describe, expect, it } from 'vitest';
import { survival } from '../../src/engine/latency';
import { payoutPreset } from '../../src/presets/payout';
import { retryStormDemo } from '../../src/presets/demos';
import { defaultEdges, externalTimeoutMs } from '../../src/model/defaults';
import { Engine } from '../../src/engine';
import { run } from './helpers';

describe('timeouts', () => {
  it('survival: 0.5 at p50, 0.01 at p99, 0 at 2·p99', () => {
    expect(survival(100, 100, 300)).toBeCloseTo(0.5, 12);
    expect(survival(300, 100, 300)).toBeCloseTo(0.01, 12);
    expect(survival(600, 100, 300)).toBe(0);
    expect(survival(0, 100, 300)).toBe(1);
  });

  it('a token-bucket external does not slow down at its quota: excess is 429, not 504', () => {
    const snap = run(payoutPreset(), 640).snapshot(); // identity at ~200% of its limit
    expect(snap.components.identity.p50).toBeCloseTo(100, 6);
    expect(snap.components.identity.rejectedByReason.rateLimited).toBeGreaterThan(200);
    expect(snap.rejectedTotals.timedOut).toBe(0);
  });

  it('a slow dependency times out against the caller, which turns amber, not red', () => {
    const e = new Engine(retryStormDemo());
    e.s.edges.find((x) => x.id === 'app-profileApi')!.resilience!.retry.max = 0;
    e.updateScenario(e.scenario());
    e.runUntil(70);
    const snap = e.snapshot();
    expect(snap.edges['app-profileApi']!.timedOutRps).toBeGreaterThan(0);
    expect(snap.components.app.rejectedByReason.timedOut).toBeGreaterThan(0);
    expect(snap.components.app.health).toBe('amber');
  });

  it('default timeout into an external is max(2 s, 6 × base latency)', () => {
    expect(externalTimeoutMs(80)).toBe(2000);
    expect(defaultEdges().find((x) => x.id === 'workers-llm')!.resilience!.timeoutMs).toBe(7200);
  });

  it('B2: payout with the waiting room on has zero 504s', () => {
    const s = payoutPreset();
    s.components.waitingRoom.enabled = true;
    const e = run(s, 6000);
    expect(e.snapshot().rejectedTotals.timedOut).toBe(0);
    expect(e.snapshot().components.identity.p50).toBeLessThan(500); // admitted at the limit, far below the timeout
  });
});
