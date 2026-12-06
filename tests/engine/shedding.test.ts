// Load shedding: above the threshold the lowest priority is rejected first; high priority is protected.
import { describe, expect, it } from 'vitest';
import { shed } from '../../src/engine/resilience/shedding';
import { defaultScenario } from '../../src/model/defaults';
import { holdAt, run } from './helpers';

describe('load shedding', () => {
  it('gateway sheds reads first and protects writes', () => {
    const s = holdAt(defaultScenario(), 12); // 12,000 req/s vs gateway 10,000
    s.components.app.nodes = 20;
    s.components.cache.enabled = true;
    s.components.replicas.enabled = true;
    s.components.replicas.nodes = 2;
    s.components.gateway.settings.shedding.enabled = true;
    const snap = run(s, 5).snapshot();
    const writes = 12000 / 101;
    const g = snap.components.gateway;
    expect(g.badges).toContain('shedding');
    // what the priority bars show: served of offered per class
    expect(g.servedByPriority!.high).toBeCloseTo(writes, 6);
    expect(g.offeredByPriority!.high).toBeCloseTo(writes, 6);
    expect(g.servedByPriority!.low).toBeCloseTo(8500 - writes, 6);
    expect(g.offeredByPriority!.low).toBeCloseTo(12000 - writes, 6);
    expect(g.servedByPriority!.low / g.offeredByPriority!.low).toBeCloseTo((8500 - writes) / (12000 - writes), 6);
    expect(g.highSuccess).toBe(1);
    expect(g.rejectedByReason.overloaded).toBeCloseTo(3500, 6);
    expect(snap.components.app.writeRps).toBeCloseTo(writes, 6);
  });

  it('without shedding the overload hits every class proportionally', () => {
    const s = holdAt(defaultScenario(), 12);
    s.components.app.nodes = 20;
    const snap = run(s, 5).snapshot();
    expect(snap.components.app.writeRps).toBeCloseTo((12000 / 101) * (10000 / 12000), 6);
  });

  it('formula: low gets max(0, T·cap − high), high gets min(high, cap)', () => {
    const out = { high: 0, low: 0, shed: 0 };
    shed(100, 1000, 1000, 0.85, out);
    expect(out).toEqual({ high: 100, low: 750, shed: 250 });
  });
});
