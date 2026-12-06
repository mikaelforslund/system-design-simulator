// Tests added for the milestone 1 review items.
import { describe, expect, it } from 'vitest';
import { checkEstimates } from '../../src/calc/challenge';
import { evaluateFormula } from '../../src/calc/formulas';
import { computeStaticLoads } from '../../src/calc/loads';
import { primaryStorageB, recommendNode } from '../../src/calc/nodes';
import { capacityPerNode } from '../../src/calc/capacity';
import { storeAtB, storeBytesPerSecAvg, storeTotalB } from '../../src/calc/stores';
import { storageTotalB } from '../../src/calc/storage';
import {
  AUTOSCALABLE_IDS,
  defaultEdges,
  defaultScenario,
  quotaRaised,
  setLinkedCapacity,
} from '../../src/model/defaults';
import { migrate } from '../../src/model/migrate';
import { formatNumber } from '../../src/model/units';
import { urlPreset } from '../../src/presets/url';

describe('B1: numeric challenge estimates use the same units as typed ones', () => {
  it('{storageTotal: 18} is 18 TB → ✓', () => {
    const [r] = checkEstimates(defaultScenario(), { storageTotal: 18 });
    expect(r!.mark).toBe('✓');
    expect(r!.estimate).toBe(18e12);
  });
});

describe('B2: nodes formula text matches the computed drivers', () => {
  it('primary with replicas off and hotRowFactor ≠ 1 shows the read-capacity term and storage', () => {
    const s = defaultScenario();
    s.components.primaryDb.settings.hotRowFactor = 4;
    const f = evaluateFormula('nodes.primaryDb', s);
    // W = 29.7, hot 4, cap 3000; Rp = 2970.3 ÷ readCap 5000; u = 0.6
    expect(f.substituted).toContain('29.7 × 4 ÷ 3,000 + 2,970.3 ÷ 5,000');
    expect(f.substituted).toContain('÷ 10 TB');
    const rec = recommendNode(s, 'primaryDb');
    expect(f.value).toBe(rec.needed);
    expect(rec.exprByDriver.storage).toContain('18.069 TB');
  });
  it('bandwidth and memory drivers are substituted too', () => {
    const s = defaultScenario();
    s.components.cache.enabled = true;
    s.components.cache.settings.nodeMemGB = 16;
    s.components.cache.settings.items = (1000 * 100) / 101 * 1e5;
    expect(evaluateFormula('nodes.cache', s).substituted).toContain('memory ceil(297.03 GB ÷ 12 GB) = 25');
    expect(evaluateFormula('nodes.gateway', s).substituted).toMatch(/bandwidth ceil\([\d,.]+ Mbps ÷ \(10,000 Mbps × 0.6\)\) = 1/);
  });
});

describe('B3: app and workers capacity is derived from their settings', () => {
  it('processingMs 50, 996 msgs/s → 83 workers', () => {
    const s = urlPreset();
    s.components.workers.enabled = true;
    s.components.queue.enabled = true;
    s.components.workers.settings.processingMs = 50;
    s.components.workers.capacityPerNode = 9999; // stale stored value is ignored
    s.components.app.settings.jobsPerRequest = 996 / 9960;
    const l = computeStaticLoads(s);
    expect(l.queueIn).toBeCloseTo(996, 6);
    expect(capacityPerNode(s, 'workers')).toBe(20);
    expect(recommendNode(s, 'workers', l).needed).toBe(83);
  });
  it('editing capacity writes back cpu ms / processing ms', () => {
    const s = defaultScenario();
    setLinkedCapacity(s.components, 'app', 1000);
    expect(s.components.app.settings.cpuMsPerRequest).toBe(1);
    expect(s.components.app.capacityPerNode).toBe(1000);
    setLinkedCapacity(s.components, 'workers', 100);
    expect(s.components.workers.settings.processingMs).toBe(10);
  });
});

describe('formatting', () => {
  it('rounds, then picks the bracket: 99.96 → "100", 9.996 → "10.0", 0.9996 → "1.00"', () => {
    expect(formatNumber(99.96)).toBe('100');
    expect(formatNumber(9.996)).toBe('10.0');
    expect(formatNumber(0.9996)).toBe('1.00');
    expect(formatNumber(99.94)).toBe('99.9');
  });
});

describe('pass-through: downstream cards see the full load', () => {
  const base = () => {
    const s = urlPreset();
    s.components.queue.enabled = true;
    s.components.workers.enabled = true;
    s.components.push.enabled = true;
    s.components.app.settings.jobsPerRequest = 0.1;
    s.components.workers.settings.callsPerJob = { push: 1 };
    return s;
  };
  it('queue off → workers get the arrival rate', () => {
    const s = base();
    s.components.queue.enabled = false;
    const l = computeStaticLoads(s);
    expect(l.components.queue.passThrough).toBeCloseTo(996, 6);
    expect(l.components.workers.offered).toBeCloseTo(996, 6);
    expect(l.components.workers.demandUtil).toBeCloseTo(996 / 200, 6);
  });
  it('workers off → external calls still reach their targets', () => {
    const s = base();
    s.components.workers.enabled = false;
    const l = computeStaticLoads(s);
    expect(l.components.workers.passThrough).toBeCloseTo(996, 6);
    expect(l.components.push.offered).toBeCloseTo(996, 6);
    expect(l.components.push.demandUtil).toBeCloseTo(0.996, 6);
  });
  it('rtEdge off → realtime messages still reach the queue; handshakes still end at the gateway', () => {
    const s = base();
    s.inputs.connsPerUser = 1;
    s.components.rtEdge.enabled = true;
    const on = computeStaticLoads(s);
    s.components.rtEdge.enabled = false;
    const off = computeStaticLoads(s);
    expect(off.components.rtEdge.passThrough).toBeCloseTo(on.components.rtEdge.offered, 6);
    expect(off.queueIn).toBeCloseTo(on.queueIn, 6);
    expect(off.components.gateway.offered).toBeCloseTo(on.components.gateway.offered, 6);
    expect(off.components.app.offered).toBeCloseTo(on.components.app.offered, 6); // app never sees handshakes
  });
  it('gateway off → handshakes terminate there, the app sees reads and writes only', () => {
    const s = base();
    s.inputs.connsPerUser = 1;
    const on = computeStaticLoads(s);
    s.components.gateway.enabled = false;
    const off = computeStaticLoads(s);
    expect(off.components.gateway.passThrough).toBeCloseTo(on.components.gateway.offered, 6);
    expect(off.components.app.offered).toBeCloseTo(on.components.gateway.offered - on.demand.H, 6);
  });
  it('edgeNetwork off → nothing is blocked; on with a WAF block rate → downstream shrinks', () => {
    const s = base();
    s.components.edgeNetwork.settings.wafBlockRate = 0.1;
    const off = computeStaticLoads(s);
    expect(off.components.edgeNetwork.passThrough).toBeCloseTo(12120, 6);
    expect(off.components.gateway.offered).toBeCloseTo(9960, 6);
    s.components.edgeNetwork.enabled = true;
    expect(computeStaticLoads(s).components.gateway.offered).toBeCloseTo(9960 * 0.9, 6);
  });
});

describe('per-store storage helpers (avg basis)', () => {
  it('primary equals the headline storage when every write lands there', () => {
    const s = defaultScenario();
    expect(storeTotalB(s, 'primaryDb', { copies: 1 })).toBeCloseTo(storageTotalB(s.inputs), 0);
    expect(storeAtB(s, 'primaryDb', 10)).toBeCloseTo(storeBytesPerSecAvg(s, 'primaryDb') * 1e5 * 10 * 3, 0);
  });
  it('primary respects holdConfirmShare, store-mode absorption and blob routing to an enabled object store', () => {
    const s = urlPreset();
    const full = primaryStorageB(s);
    s.components.app.settings.slotHoldsInCache = true;
    expect(primaryStorageB(s)).toBeCloseTo(full * 0.3, 0);
    s.components.app.settings.slotHoldsInCache = false;
    s.components.app.settings.blobShare = 1;
    expect(primaryStorageB(s)).toBeCloseTo(full, 0); // object store off: blobs stay on the primary
    s.components.objectStore.enabled = true;
    expect(primaryStorageB(s)).toBeCloseTo((full * 1) / 1.233, 0); // metadata 1 KB per write
    expect(storeBytesPerSecAvg(s, 'objectStore')).toBeCloseTo(40 * 1.233 * 1000, 3);
  });
  it('audit and analytics use their own retention', () => {
    const s = urlPreset();
    s.components.auditLog.enabled = true;
    s.components.app.settings.auditPerWrite = 1;
    const perDay = 40 * 1 * 1000 * 1e5;
    expect(storeAtB(s, 'auditLog', 365 * 10)).toBeCloseTo(perDay * 365 * 7, 0);
    expect(storeAtB(s, 'analytics', 400)).toBeCloseTo(storeBytesPerSecAvg(s, 'analytics') * 1e5 * 365, 0);
  });
});

describe('data model additions', () => {
  it('every scalable card has a disabled autoscale object', () => {
    const s = defaultScenario();
    for (const id of AUTOSCALABLE_IDS) {
      expect(s.components[id].autoscale?.enabled, id).toBe(false);
    }
  });
  it('externals carry a baseline limit; raising above it is a quota raise', () => {
    const s = defaultScenario();
    expect(s.components.push.settings.baselineLimitPerSec).toBe(1000);
    expect(quotaRaised(s.components, 'push')).toBe(false);
    s.components.push.settings.limitPerSec = 5000;
    expect(quotaRaised(s.components, 'push')).toBe(true);
  });
  it('edges carry request classes, and the new edges exist', () => {
    const ids = defaultEdges().map((e) => e.id);
    for (const id of ['clients-gw', 'edge-cdn', 'edge-wr', 'edge-rt', 'edge-gw', 'workers-delivered']) {
      expect(ids).toContain(id);
    }
    const gwApp = defaultEdges().find((e) => e.id === 'gw-app')!;
    expect(gwApp.kind).toBe('rw');
    expect(gwApp.classes).toEqual(['staticRead', 'dynamicRead', 'write']);
  });
  it('migrate fills per-edge resilience and classes by edge id', () => {
    const s = defaultScenario() as unknown as { edges: Array<Record<string, unknown>> };
    const raw = structuredClone(s);
    const e = raw.edges.find((x) => x.id === 'gw-identity')!;
    delete e.resilience;
    delete e.classes;
    const r = migrate(raw);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const out = r.scenario.edges.find((x) => x.id === 'gw-identity')!;
    expect(out.resilience?.timeoutMs).toBe(2000);
    expect(out.classes).toEqual(['login']);
  });
  it('CDN is single-zone (R12)', () => {
    expect(defaultScenario().components.cdn.zones).toBe(1);
  });
});
