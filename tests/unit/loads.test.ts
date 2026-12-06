import { describe, expect, it } from 'vitest';
import { computeStaticLoads, externalLimit } from '../../src/calc/loads';
import { COMPONENT_IDS, ENDPOINTS } from '../../src/model/ids';
import { defaultScenario } from '../../src/model/defaults';
import type { Scenario } from '../../src/model/types';
import { urlPreset } from '../../src/presets/url';

function allOn(): Scenario {
  const s = urlPreset();
  for (const id of COMPONENT_IDS) s.components[id].enabled = true;
  return s;
}

describe('static loads at peak', () => {
  it('reduce to the spec table with loginShare = 0 (URL preset)', () => {
    const l = computeStaticLoads(urlPreset());
    const d = l.demand;
    expect(d.D).toBeCloseTo(12120, 6);
    expect(d.W).toBeCloseTo(120, 9);
    expect(d.S).toBeCloseTo(2400, 6); // CDN = reads × cacheable share
    expect(l.cdnHits).toBeCloseTo(2160, 6);
    expect(l.components.gateway.offered).toBeCloseTo(12120 - 2160, 6); // total − CDN hits
    expect(l.components.app.offered).toBeCloseTo(9960, 6);
    expect(l.components.cache.offered).toBeCloseTo(9840, 6); // dynamic reads + CDN misses (origin app)
    expect(l.components.replicas.offered).toBeCloseTo(9840 * 0.2, 6); // × (1 − hit)
    expect(l.components.primaryDb.offered).toBeCloseTo(120, 9); // writes only, replicas on
  });

  it('URL weak spot: replicas 39% with the cache, 197% without', () => {
    const s = urlPreset();
    expect(computeStaticLoads(s).components.replicas.demandUtil).toBeCloseTo(0.3936, 4);
    s.components.cache.enabled = false;
    const l = computeStaticLoads(s);
    expect(l.components.cache.passThrough).toBeCloseTo(9840, 6);
    expect(l.components.replicas.demandUtil).toBeCloseTo(1.968, 3);
  });

  it('CDN off: every read passes to the gateway', () => {
    const s = urlPreset();
    s.components.cdn.enabled = false;
    const l = computeStaticLoads(s);
    expect(l.components.cdn.passThrough).toBeCloseTo(2400, 6);
    expect(l.components.gateway.offered).toBeCloseTo(12120, 6);
  });

  it('gateway off passes everything to the app', () => {
    const s = urlPreset();
    s.components.gateway.enabled = false;
    const l = computeStaticLoads(s);
    expect(l.components.gateway.passThrough).toBeCloseTo(9960, 6);
    expect(l.components.gateway.demandUtil).toBeNull();
    expect(l.components.app.offered).toBeCloseTo(9960, 6);
  });

  it('replicas off: reads pass to the primary', () => {
    const s = urlPreset();
    s.components.replicas.enabled = false;
    const l = computeStaticLoads(s);
    expect(l.components.replicas.passThrough).toBeCloseTo(1968, 6);
    expect(l.components.primaryDb.offered).toBeCloseTo(120 + 1968, 6);
  });

  it('endpoints off count unserved: primary off', () => {
    const s = urlPreset();
    s.components.primaryDb.enabled = false;
    const l = computeStaticLoads(s);
    expect(l.components.primaryDb.unserved).toBeCloseTo(120, 9);
    expect(l.components.primaryDb.passThrough).toBe(0);
  });

  it('every component off: non-endpoints pass through, endpoints count unserved', () => {
    const s = allOn();
    s.components.app.settings.auditPerWrite = 1;
    s.components.app.settings.eventsPerRequest = 1;
    const on = computeStaticLoads(s);
    for (const id of COMPONENT_IDS) {
      if (id === 'clients') continue;
      const t = structuredClone(s);
      t.components[id].enabled = false;
      const l = computeStaticLoads(t).components[id];
      if (ENDPOINTS.includes(id) || id === 'observability') {
        expect(l.unserved, id).toBeCloseTo(l.offered, 9);
        expect(l.passThrough, id).toBe(0);
      } else {
        expect(l.passThrough, id).toBeCloseTo(l.offered, 9);
        expect(l.unserved, id).toBe(0);
      }
      expect(l.demandUtil, id).toBeNull();
    }
    expect(on.components.auditLog.offered).toBeCloseTo(on.demand.W, 9);
  });

  it('clients off means zero demand', () => {
    const s = urlPreset();
    s.components.clients.enabled = false;
    const l = computeStaticLoads(s);
    for (const id of COMPONENT_IDS) expect(l.components[id].offered, id).toBe(0);
  });

  it('Blank weak spot: app at 150%, primary takes reads', () => {
    const l = computeStaticLoads(defaultScenario());
    expect(l.components.app.demandUtil).toBeCloseTo(1.5, 9);
    expect(l.components.primaryDb.reads).toBeCloseTo(2970.297, 3);
    expect(l.components.primaryDb.demandUtil).toBeCloseTo(29.703 / 3000 + 2970.297 / 5000, 4);
  });

  it('write-through adds writes to the cache; store mode too', () => {
    const s = urlPreset();
    s.components.cache.settings.writeThrough = true;
    expect(computeStaticLoads(s).components.cache.offered).toBeCloseTo(9840 + 120, 6);
  });

  it('queue in = app × jobsPerRequest + W × jobsPerWrite + W × writesViaQueueShare + RT', () => {
    const s = urlPreset();
    s.components.queue.enabled = true;
    s.components.workers.enabled = true;
    s.components.app.settings.jobsPerRequest = 0.1;
    s.components.app.settings.jobsPerWrite = 2;
    s.components.app.settings.writesViaQueueShare = 1;
    const l = computeStaticLoads(s);
    expect(l.queueIn).toBeCloseTo(9960 * 0.1 + 120 * 2 + 120, 6);
    expect(l.components.workers.offered).toBeCloseTo(l.queueIn, 9);
    // app off: no jobs generated, writes still routed through the queue
    s.components.app.enabled = false;
    expect(computeStaticLoads(s).queueIn).toBeCloseTo(120, 9);
  });

  for (const share of [0, 0.5, 1]) {
    it(`writes via the queue at ${share * 100}%: queue in = share × W, primary = direct + drained`, () => {
      const s = urlPreset();
      s.components.queue.enabled = true;
      s.components.workers.enabled = true;
      s.components.app.settings.writesViaQueueShare = share;
      const l = computeStaticLoads(s);
      expect(l.queueIn).toBeCloseTo(share * 120, 9);
      expect(l.primaryWrites).toBeCloseTo(120, 9); // (1 − share)·W direct + share·W drained by workers
    });
  }

  it('news-feed fan-out: jobsPerWrite = avgFollowers + celebShare × celebFollowers unless hybrid', () => {
    const s = urlPreset();
    s.components.app.settings.fanout = { avgFollowers: 100, celebShare: 1e-4, celebFollowers: 2e7, hybrid: false };
    expect(computeStaticLoads(s).jobs).toBeCloseTo(120 * 2100, 3);
    s.components.app.settings.fanout.hybrid = true;
    expect(computeStaticLoads(s).jobs).toBeCloseTo(120 * 100, 3);
  });

  it('waiting room scales session traffic by admitted ÷ logins (payout proof: 1,600 req/s downstream)', () => {
    const s = defaultScenario();
    s.inputs = { ...s.inputs, dau: 3e6, reqPerUser: 8, readWriteRatio: 7, peakFactor: 10, burstFactor: 2 };
    s.components.clients.settings.loginShare = 0.125;
    s.components.waitingRoom.enabled = true;
    const l = computeStaticLoads(s);
    expect(l.demand.loginsArriving).toBeCloseTo(600, 9);
    expect(l.demand.admitShare).toBeCloseTo(1 / 3, 9);
    expect(l.demand.D).toBeCloseTo(1600, 9);
    expect(l.components.identity.offered).toBeCloseTo(200, 9);
    // WR off: identity sees 600/s against 300 → 200%
    s.components.waitingRoom.enabled = false;
    s.components.identity.enabled = true;
    const off = computeStaticLoads(s);
    expect(off.components.identity.offered).toBeCloseTo(600, 9);
    expect(off.components.identity.demandUtil).toBeCloseTo(2, 9);
  });

  it('waiting room with loginShare 0 passes traffic through (R12)', () => {
    const s = urlPreset();
    s.components.waitingRoom.enabled = true;
    expect(computeStaticLoads(s).demand.D).toBeCloseTo(12120, 6);
  });

  it('external limits: partnerApis = count × limit; LLM capped by tokens per minute', () => {
    const s = defaultScenario();
    expect(externalLimit(s, 'partnerApis')).toBe(300);
    expect(externalLimit(s, 'llm')).toBeCloseTo(2e6 / 60 / 1500, 9);
    expect(externalLimit(s, 'payments')).toBe(280);
  });

  it('gateway bandwidth counts toward utilisation (R6)', () => {
    const s = urlPreset();
    s.inputs.readKB = 2000;
    const g = computeStaticLoads(s).components.gateway;
    expect(g.saturatedBy).toBe('bandwidth');
    expect(g.demandUtil!).toBeGreaterThan(1);
  });

  it('booking holds: only holdConfirmShare of writes reach the primary, hot rows ignored', () => {
    const s = urlPreset();
    s.components.primaryDb.settings.hotRowFactor = 40;
    const before = computeStaticLoads(s).components.primaryDb.demandUtil!;
    expect(before).toBeCloseTo((120 * 40) / 3000, 9);
    s.components.app.settings.slotHoldsInCache = true;
    const l = computeStaticLoads(s);
    expect(l.primaryWrites).toBeCloseTo(36, 9);
    expect(l.components.primaryDb.demandUtil).toBeCloseTo(36 / 3000, 9);
    expect(l.components.cache.writes).toBeCloseTo(120, 9);
  });
});

describe('store-mode cache', () => {
  it('absorbs writes: nothing reaches the primary (rate limiter)', async () => {
    const { ratePreset } = await import('../../src/presets/rate');
    const l = computeStaticLoads(ratePreset());
    expect(l.primaryWrites).toBe(0);
    expect(l.components.primaryDb.unserved).toBe(0);
    expect(l.components.cache.offered).toBeCloseTo(1e6, 6);
  });
});
