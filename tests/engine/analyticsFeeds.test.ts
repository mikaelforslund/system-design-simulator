// Analytics, search feeds: events per request, sync index updates per write (app → analytics) and
// async index updates per drained message (workers → analytics).
import { describe, expect, it } from 'vitest';
import { computeStaticLoads } from '../../src/calc/loads';
import { defaultScenario } from '../../src/model/defaults';
import { holdAt, run } from './helpers';

const W = 3000 / 101;

function base() {
  const s = holdAt(defaultScenario());
  s.components.app.nodes = 10;
  s.components.analytics.enabled = true;
  return s;
}

describe('analytics, search feeds', () => {
  for (const share of [0, 0.5, 1]) {
    it(`index updates per write ${share * 100}%: app → analytics carries share × writes`, () => {
      const s = base();
      s.components.app.settings.indexWriteShare = share;
      expect(computeStaticLoads(s).components.analytics.offered).toBeCloseTo(share * W, 6);
      const snap = run(s, 20).snapshot();
      expect(snap.edges['app-analytics']!.rate).toBeCloseTo(share * W, 6);
      expect(snap.components.analytics.inRps).toBeCloseTo(share * W, 6);
      expect(snap.components.analytics.analyticsBySource!.indexWrites).toBeCloseTo(share * W, 6);
    });
  }

  for (const per of [0, 1]) {
    it(`index updates per message ${per}: workers → analytics carries drained × ${per}`, () => {
      const s = base();
      s.components.queue.enabled = true;
      s.components.workers.enabled = true;
      s.components.workers.nodes = 4;
      s.components.app.settings.jobsPerRequest = 0.1; // 300 msgs/s
      s.components.workers.settings.indexUpdatesPerMsg = per;
      expect(computeStaticLoads(s).components.analytics.offered).toBeCloseTo(300 * per, 6);
      const snap = run(s, 30).snapshot();
      expect(snap.edges['workers-analytics']!.rate).toBeCloseTo(300 * per, 4);
      expect(snap.components.analytics.inRps).toBeCloseTo(300 * per, 4);
    });
  }

  it('workers off: index updates pass through at the arrival rate', () => {
    const s = base();
    s.components.app.settings.jobsPerRequest = 0.1;
    s.components.workers.settings.indexUpdatesPerMsg = 2;
    expect(computeStaticLoads(s).components.analytics.offered).toBeCloseTo(600, 6);
    expect(run(s, 10).snapshot().components.analytics.inRps).toBeCloseTo(600, 6);
  });

  it('analytics off: index updates are unserved on the analytics card only (R7)', () => {
    const s = base();
    s.components.analytics.enabled = false;
    s.components.app.settings.indexWriteShare = 1;
    const snap = run(s, 10).snapshot();
    expect(snap.components.analytics.rejectedByReason.unserved).toBeCloseTo(W, 6);
    expect(snap.headlineLive.successRate).toBeGreaterThan(0.6); // unchanged by the unserved events
  });
});
