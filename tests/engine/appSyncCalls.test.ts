// App services can call every callable external synchronously (identity, profile, partner gateway,
// push, SMS/email, payments, LLM), each with its own edge, resilience and bulkhead pool.
import { describe, expect, it } from 'vitest';
import { computeStaticLoads } from '../../src/calc/loads';
import { defaultScenario } from '../../src/model/defaults';
import { holdAt, run } from './helpers';

function scenario(limit: number) {
  const s = holdAt(defaultScenario());
  s.components.app.nodes = 10;
  s.components.payments.enabled = true;
  s.components.payments.settings.limitPerSec = limit;
  s.components.payments.settings.baselineLimitPerSec = limit;
  s.components.app.settings.syncCalls = { payments: 0.5 };
  return s;
}

describe('app → any external, synchronously', () => {
  it('payments at 50%: payments in = app served × 0.5; engine = plan', () => {
    const s = scenario(1e6);
    const snap = run(s, 10).snapshot();
    const served = snap.components.app.servedRps;
    expect(snap.components.payments.inRps).toBeCloseTo(served * 0.5, 6);
    expect(snap.edges['app-payments']!.rate).toBeCloseTo(served * 0.5, 6);
    expect(computeStaticLoads(s).components.payments.offered).toBeCloseTo(served * 0.5, 6);
  });

  it('a limit below demand: payments serves its limit, wanted = demand, demand ÷ limit drives health', () => {
    const s = scenario(100);
    const snap = run(s, 20).snapshot();
    const edge = snap.edges['app-payments']!;
    const pay = snap.components.payments;
    expect(pay.servedRps).toBeLessThanOrEqual(100 * 1.0001 + 1e-6);
    expect(edge.wanted!).toBeGreaterThanOrEqual(edge.rate - 1e-6);
    expect(pay.wantedRps!).toBeGreaterThan(1000);
    expect(pay.demandUtil).toBeCloseTo(pay.wantedRps! / 100, 6);
    expect(pay.health).toBe('red');
  });

  it('each new edge has resilience settings; missing syncCalls keys mean 0', () => {
    const s = defaultScenario();
    for (const t of ['identity', 'push', 'smsEmail', 'payments']) {
      const e = s.edges.find((x) => x.id === `app-${t}`);
      expect(e?.resilience, t).toBeTruthy();
    }
    s.components.push.enabled = true;
    expect(run(holdAt(s), 5).snapshot().edges['app-push']?.rate ?? 0).toBe(0);
  });
});
