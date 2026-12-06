// Failure injection: kill node, kill zone, slow dependency, cache flush, retry storm; restore.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { SLOW_ERROR_RATE, ZONE_SHARE } from '../../src/engine/failures';
import { defaultScenario } from '../../src/model/defaults';
import { holdAt } from './helpers';

function base() {
  const s = defaultScenario();
  s.components.cache.enabled = true;
  s.components.replicas.enabled = true;
  return s;
}

describe('failures', () => {
  it('kill node: one app node fewer, and it comes back on restore', () => {
    const e = new Engine(base());
    e.step(10);
    e.inject({ componentId: 'app', kind: 'killNode', durationS: null });
    e.step(1);
    expect(e.snapshot().components.app.nodes).toBe(3);
    expect(e.snapshot().components.app.badges).toContain('killed');
    expect(e.snapshot().components.app.demandUtil).toBeCloseTo(1000 / 1500, 6);
    e.restore('app');
    e.step(1);
    expect(e.snapshot().components.app.nodes).toBe(4);
  });

  it('kill zone removes a third of the nodes (rounded up)', () => {
    const s = base();
    s.components.app.nodes = 9;
    const e = new Engine(s);
    e.step(5);
    e.inject({ componentId: 'app', kind: 'killZone', durationS: 60 });
    e.step(1);
    expect(e.snapshot().components.app.nodes).toBe(9 - Math.ceil(9 * ZONE_SHARE));
    e.runUntil(e.t + 61);
    expect(e.snapshot().components.app.nodes).toBe(9);
  });

  it('kill the primary: writes fail during failover, then a replica is promoted', () => {
    const s = base();
    s.components.replicas.nodes = 2; // the promoted replica leaves the pool, so keep one for reads
    const e = new Engine(s);
    e.step(10);
    e.inject({ componentId: 'primaryDb', kind: 'killNode', durationS: null });
    e.step(5);
    const during = e.snapshot();
    expect(during.components.primaryDb.badges).toContain('failover');
    expect(during.headlineLive.successRate).toBeLessThan(1);
    e.runUntil(e.t + 120);
    const after = e.snapshot();
    expect(after.components.primaryDb.badges).not.toContain('failover');
    expect(after.headlineLive.successRate).toBe(1);
    expect(after.components.replicas.nodes).toBe(1);
  });

  it('slow dependency: latency ×10 and an error rate on the external', () => {
    const s = base();
    s.components.profileApi.enabled = true;
    s.components.app.settings.syncCalls = { profileApi: 0.05 };
    const e = new Engine(s);
    e.step(10);
    const p50 = e.snapshot().components.profileApi.p50;
    e.inject({ componentId: 'profileApi', kind: 'slowDependency', durationS: 30 });
    e.step(2);
    const slow = e.snapshot().components.profileApi;
    expect(slow.p50).toBeGreaterThan(5 * p50);
    expect(slow.badges).toContain('slow');
    expect(slow.rejectedByReason.dependencyError).toBeGreaterThan(0.5 * SLOW_ERROR_RATE * 50);
    e.runUntil(e.t + 40);
    expect(e.snapshot().components.profileApi.badges).not.toContain('slow');
  });

  it('cache flush: misses go to the database, then the hit rate recovers', () => {
    const e = new Engine(holdAt(base(), 1));
    e.step(20);
    const before = e.snapshot().components.replicas.inRps;
    e.inject({ componentId: 'cache', kind: 'cacheFlush', durationS: null });
    e.step(1);
    const flushed = e.snapshot().components.replicas.inRps;
    expect(flushed).toBeGreaterThan(3 * before);
    e.runUntil(e.t + 3600);
    expect(e.snapshot().components.replicas.inRps).toBeCloseTo(before, 3);
  });

  it('scheduled failures in the scenario fire at their time and are logged', () => {
    const s = base();
    s.failures = [{ id: 'f1', atS: 30, componentId: 'app', kind: 'killNode', durationS: 10 }];
    const e = new Engine(s);
    e.runUntil(29);
    expect(e.snapshot().components.app.nodes).toBe(4);
    e.runUntil(31);
    expect(e.snapshot().components.app.nodes).toBe(3);
    expect(e.drainEvents().some((ev) => ev.kind === 'failure')).toBe(true);
    e.runUntil(45);
    expect(e.snapshot().components.app.nodes).toBe(4);
  });
});
