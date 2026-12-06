import { describe, expect, it } from 'vitest';
import { cacheItems, cacheSizing } from '../../src/calc/cache';
import { computeStaticLoads } from '../../src/calc/loads';
import { defaultScenario } from '../../src/model/defaults';
import { ratePreset } from '../../src/presets/rate';
import { urlPreset } from '../../src/presets/url';

describe('cache', () => {
  it('Scenario C: counters = 1e8 × 0.2 × 50 B = 1.00 GB (1.5 GB memory)', () => {
    const c = cacheSizing(ratePreset());
    expect(c.dataB).toBeCloseTo(1e9, 0);
    expect(c.memNeededB).toBeCloseTo(1.5e9, 0);
    expect(c.memFit).toBe(1);
    expect(c.hitRate).toBe(1);
  });

  it('items default to one object per daily active user; item size to read KB; 64 GB nodes', () => {
    const s = defaultScenario();
    expect(cacheItems(s)).toBe(s.inputs.dau);
    expect(cacheSizing(s).itemKB).toBe(10);
    expect(s.components.cache.settings.nodeMemGB).toBe(64);
    // Blank: 10M × 0.2 × 10 KB × 1.5 = 30 GB of 48 GB usable: the cache fits when turned on
    expect(cacheSizing(s).memFit).toBe(1);
  });

  /** The user's report: 297 GB of hot set on one 16 GB node. */
  function oversized() {
    const s = defaultScenario();
    s.components.cache.enabled = true;
    s.components.cache.settings.nodeMemGB = 16;
    s.components.cache.settings.items = (1000 * 100) / 101 * 1e5;
    return s;
  }

  it('cacheAside: the hit rate falls with memFit (297 GB vs 12 GB → 80% × 0.04)', () => {
    const c = cacheSizing(oversized());
    expect(c.memNeededB / 1e9).toBeCloseTo(297, 0);
    expect(c.usableB / 1e9).toBeCloseTo(12, 9);
    expect(c.nodesByMem).toBe(25);
    expect(c.memFit).toBeCloseTo(12 / 297.03, 3);
    expect(c.hitRate).toBeCloseTo(0.8 * c.memFit, 9);
    const l = computeStaticLoads(oversized()).components.cache;
    expect(l.saturatedBy).toBe('memory');
    expect(l.demandUtil!).toBeCloseTo(297.03 / 12, 2);
  });

  for (const fit of [1, 0.5, 0.04]) {
    it(`memFit ${fit}: hits = 80% × ${fit}`, () => {
      const s = defaultScenario();
      s.components.cache.enabled = true;
      s.components.cache.settings.nodeMemGB = 64;
      // need = items × 0.2 × 10 KB × 1.5 = 48 GB / fit
      s.components.cache.settings.items = 48e9 / fit / (0.2 * 10e3 * 1.5);
      const c = cacheSizing(s);
      expect(c.memFit).toBeCloseTo(fit, 9);
      expect(c.hitRate).toBeCloseTo(0.8 * fit, 9);
    });
  }

  it('store mode: memFit = usable ÷ needed reduces hits (Distributed cache: 15 GB vs 12 GB)', () => {
    const s = defaultScenario();
    const c = s.components.cache;
    c.enabled = true;
    c.settings.mode = 'store';
    c.settings.items = 5e7;
    c.settings.itemKB = 1;
    c.settings.nodeMemGB = 16;
    c.nodes = 1;
    const sz = cacheSizing(s);
    expect(sz.memNeededB / 1e9).toBeCloseTo(15, 9);
    expect(sz.memFit).toBeCloseTo(0.8, 9);
    expect(sz.hitRate).toBeCloseTo(0.8, 9);
    expect(computeStaticLoads(s).components.cache.saturatedBy).toBe('memory');
  });

  it('memFit = 1 for the URL and rate limiter presets', () => {
    expect(cacheSizing(urlPreset()).hitRate).toBe(0.8);
    expect(cacheSizing(ratePreset()).memFit).toBe(1);
  });
});
