// Writes via the queue: a share of the app's writes goes app → queue → workers → primary (acknowledged
// at enqueue), the rest app → primary directly. Both edges carry their own rate.
import { describe, expect, it } from 'vitest';
import { computeStaticLoads } from '../../src/calc/loads';
import { defaultScenario } from '../../src/model/defaults';
import { migrate } from '../../src/model/migrate';
import { holdAt, run } from './helpers';

const W = 3000 / 101; // Scenario A writes at peak

function scenario(share: number) {
  const s = holdAt(defaultScenario());
  s.components.app.nodes = 10;
  s.components.queue.enabled = true;
  s.components.workers.enabled = true;
  s.components.app.settings.writesViaQueueShare = share;
  return s;
}

describe('writes via the queue', () => {
  for (const share of [0, 0.5, 1]) {
    it(`${share * 100}%: queue in = share × writes, primary = direct + worker-drained`, () => {
      const snap = run(scenario(share), 120).snapshot();
      expect(snap.edges['app-primary']!.rate).toBeCloseTo((1 - share) * W, 6);
      expect(snap.components.queue.inRps).toBeCloseTo(share * W, 6);
      expect(snap.edges['app-queue']!.rate).toBeCloseTo(share * W, 6);
      expect(snap.components.primaryDb.writeRps).toBeCloseTo(W, 4);
    });
  }

  it('the write path pays the enqueue latency for the queued share only', () => {
    const p = (share: number) => run(scenario(share), 60).snapshot().headlineLive.p50;
    const [a, b, c] = [p(0), p(0.5), p(1)];
    expect(c).toBeLessThan(a);
    expect(b).toBeCloseTo((a + c) / 2, 6);
  });

  it('migrates queue.carriesWrites (schema v1) to the share', () => {
    const v1 = (carries: boolean) => ({ schemaVersion: 1, scenario: { schemaVersion: 1, components: { queue: { settings: { carriesWrites: carries } } } } });
    const on = migrate(v1(true));
    const off = migrate(v1(false));
    expect(on.ok && on.scenario.components.app.settings.writesViaQueueShare).toBe(1);
    expect(off.ok && off.scenario.components.app.settings.writesViaQueueShare).toBe(0);
    expect(on.ok && 'carriesWrites' in on.scenario.components.queue.settings).toBe(false);
  });
});

describe('reads served by the primary (read-your-writes)', () => {
  const misses = (3000 * 100) / 101; // Scenario A reads at peak, cache off
  for (const share of [0, 0.5, 1]) {
    it(`${share * 100}%: that share of the DB-tier reads goes to the primary, the rest to replicas`, () => {
      const s = holdAt(defaultScenario());
      s.components.app.nodes = 10;
      s.components.replicas.enabled = true;
      s.components.replicas.nodes = 2;
      s.components.primaryDb.nodes = 2;
      s.components.primaryDb.settings.primaryReadShare = share;
      const plan = computeStaticLoads(s);
      expect(plan.primaryReads).toBeCloseTo(share * misses, 6);
      expect(plan.components.replicas.offered).toBeCloseTo((1 - share) * misses, 6);
      const snap = run(s, 60).snapshot();
      expect(snap.edges['app-primary']!.rate).toBeCloseTo(W + share * misses, 4); // writes + reads
      expect(snap.edges['app-replicas']!.rate).toBeCloseTo((1 - share) * misses, 4);
      expect(snap.components.primaryDb.demandUtil).toBeCloseTo(plan.components.primaryDb.demandUtil!, 6);
    });
  }

  it('replicas off: every read reaches the primary whatever the share', () => {
    const s = holdAt(defaultScenario());
    s.components.primaryDb.settings.primaryReadShare = 0.3;
    expect(computeStaticLoads(s).primaryReads).toBeCloseTo(misses, 6);
  });
});

describe('messages that write to the primary (workers)', () => {
  for (const share of [0, 0.5, 1]) {
    it(`${share * 100}%: workers write that share of queued writes; jobs add primaryWritesPerJob`, () => {
      const s = scenario(1);
      s.components.workers.settings.primaryWriteShare = share;
      s.components.app.settings.jobsPerRequest = 0.01; // 30 jobs/s
      s.components.workers.settings.primaryWritesPerJob = 2;
      const jobs = 3000 * 0.01;
      const plan = computeStaticLoads(s);
      expect(plan.primaryWrites).toBeCloseTo(share * W + 2 * jobs, 6);
      const snap = run(s, 120).snapshot();
      expect(snap.edges['workers-primary']!.rate).toBeCloseTo(share * W + 2 * jobs, 4);
      expect(snap.components.primaryDb.writeRps).toBeCloseTo(share * W + 2 * jobs, 4);
      expect(snap.headlineLive.successRate).toBeCloseTo(1, 6); // writes not written to the primary still complete
    });
  }
});
