import { describe, expect, it } from 'vitest';
import { cacheSizing } from '../../src/calc/cache';
import { computeStaticLoads } from '../../src/calc/loads';
import { recommendNode } from '../../src/calc/nodes';
import { storageTotalB } from '../../src/calc/storage';
import { throughput } from '../../src/calc/throughput';
import { egressMbps } from '../../src/calc/bandwidth';
import { COMPONENT_IDS, type ComponentId } from '../../src/model/ids';
import { validateScenario } from '../../src/model/schema';
import { blankPreset } from '../../src/presets/blank';
import { ratePreset } from '../../src/presets/rate';
import { urlPreset } from '../../src/presets/url';
import { expectWithinPct } from './helpers';

const enabledSet = (s: ReturnType<typeof urlPreset>): ComponentId[] =>
  COMPONENT_IDS.filter((id) => s.components[id].enabled);

describe('preset: URL shortener reproduces Scenario B within 1%', () => {
  const s = urlPreset();
  const t = throughput(s.inputs);
  it('writes 40 avg, 120 peak; reads 12,000 peak', () => {
    expectWithinPct(t.writesAvg, 40, 0.01);
    expectWithinPct(t.writesPeak, 120, 0.01);
    expectWithinPct(t.readsPeak, 12000, 0.01);
  });
  it('storage ~9 TB one copy; egress 96 Mbps', () => {
    expectWithinPct(storageTotalB(s.inputs) / 1e12, 9, 0.01);
    expectWithinPct(egressMbps(s.inputs), 96, 0.01);
  });
  it('enabled matrix (spec): clients, CDN, gateway, app, cache, primary, replicas, analytics, observability', () => {
    expect(enabledSet(s).sort()).toEqual(
      ['clients', 'cdn', 'gateway', 'app', 'cache', 'primaryDb', 'replicas', 'analytics', 'observability'].sort(),
    );
  });
  it('CDN origin is an enabled endpoint path (B1: app)', () => {
    expect(s.components.cdn.settings.origin).toBe('app');
  });
  it('only the weak spot would be red: everything else below 90% at peak', () => {
    const l = computeStaticLoads(s);
    for (const id of enabledSet(s)) {
      const u = l.components[id].demandUtil;
      if (u !== null) expect(u, id).toBeLessThan(0.9);
    }
  });
  it('carries the calibration note (R3)', () => {
    expect(s.components.clients.note).toContain('calibrated to reproduce cheat-sheet Scenario B');
  });
  it('daily presets start at 19:30 (R13)', () => {
    expect(s.traffic.shape).toBe('daily');
    expect(s.traffic.startTimeS).toBe(19.5 * 3600);
  });
});

describe('preset: rate limiter reproduces Scenario C within 1%', () => {
  const s = ratePreset();
  it('1e6 req/s', () => {
    expectWithinPct(throughput(s.inputs).peak, 1e6, 0.01);
  });
  it('~17 cache nodes, ~1 GB counters, ~170 gateway nodes', () => {
    expect(recommendNode(s, 'cache').needed).toBe(17);
    expectWithinPct(cacheSizing(s).dataB / 1e9, 1, 0.01);
    expect(recommendNode(s, 'gateway').needed).toBe(170);
  });
  it('weak spot: cache at 125% with 8 nodes (R5); gateway and app below 60%', () => {
    const l = computeStaticLoads(s);
    expect(l.components.cache.demandUtil).toBeCloseTo(1.25, 9);
    expect(l.components.gateway.demandUtil!).toBeLessThan(0.6);
    expect(l.components.app.demandUtil!).toBeLessThan(0.6);
  });
  it('enabled matrix (spec): clients, gateway, app, cache, observability', () => {
    expect(enabledSet(s).sort()).toEqual(['clients', 'gateway', 'app', 'cache', 'observability'].sort());
  });
  it('carries the calibration note (R3); app capacity linked to cpu ms', () => {
    expect(s.components.gateway.note).toContain('calibrated to reproduce cheat-sheet Scenario C');
    expect(1000 / s.components.app.settings.cpuMsPerRequest).toBe(s.components.app.capacityPerNode);
  });
  it('store-mode memFit = 1', () => {
    expect(cacheSizing(s).memFit).toBe(1);
  });
});

describe('preset: blank', () => {
  it('Scenario A with clients, gateway (1), app (4), primary (1)', () => {
    const s = blankPreset();
    expect(enabledSet(s).sort()).toEqual(['clients', 'gateway', 'app', 'primaryDb'].sort());
    expect(s.components.gateway.nodes).toBe(1);
    expect(s.components.app.nodes).toBe(4);
    expect(s.components.primaryDb.nodes).toBe(1);
    expect(throughput(s.inputs).peak).toBe(3000);
  });
});

describe('presets validate against the schema', () => {
  for (const make of [blankPreset, urlPreset, ratePreset]) {
    it(make.name, () => {
      const r = validateScenario(make());
      expect(r.ok, r.ok ? '' : r.errors.join('\n')).toBe(true);
    });
  }
});
