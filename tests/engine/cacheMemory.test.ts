// Cache memory is realistic: when the hot set doesn't fit, the hit rate falls (memFit) and misses
// go to the replicas / primary. Overrides amendment B3 ("memory is advisory in cache-aside").
import { describe, expect, it } from 'vitest';
import { cacheSizing } from '../../src/calc/cache';
import { computeStaticLoads } from '../../src/calc/loads';
import { defaultScenario } from '../../src/model/defaults';
import { PRESET_IDS } from '../../src/model/ids';
import { PRESETS } from '../../src/presets';
import { holdAt, run } from './helpers';

const reads = (3000 * 100) / 101;

function scenario(fit: number) {
  const s = holdAt(defaultScenario());
  s.components.app.nodes = 10;
  s.components.cache.enabled = true;
  s.components.replicas.enabled = true;
  s.components.replicas.nodes = 2;
  // 48 GB usable on one 64 GB node; fit 1 uses half of it (a full cache would be at 100% memory)
  const needB = fit === 1 ? 24e9 : 48e9 / fit;
  s.components.cache.settings.items = needB / (0.2 * 10e3 * 1.5);
  return s;
}

describe('cache memory fit', () => {
  for (const fit of [1, 0.5, 0.04]) {
    it(`memFit ${fit}: hit = 80% × ${fit}; misses reach the replicas; engine = plan`, () => {
      const s = scenario(fit);
      const snap = run(s, 10).snapshot();
      const m = snap.components.cache;
      expect(m.memFit).toBeCloseTo(fit, 9);
      expect(m.hitRate).toBeCloseTo(0.8 * fit, 9);
      expect(snap.components.replicas.inRps).toBeCloseTo(reads * (1 - 0.8 * fit), 6);
      const plan = computeStaticLoads(s);
      expect(plan.components.replicas.offered).toBeCloseTo(reads * (1 - 0.8 * fit), 6);
      expect(m.demandUtil).toBeCloseTo(plan.components.cache.demandUtil!, 6);
      if (fit === 1) expect(m.health).toBe('green');
      else {
        expect(m.health).toBe('red'); // memory demand = 1 / fit > 0.9
        expect(m.saturatedBy).toBe('memory');
        expect(m.demandUtil).toBeCloseTo(1 / fit, 6);
      }
    });
  }

  it('297 GB on a 16 GB node: red at ~2475%, the bottleneck names memory with node and hot-set fixes', () => {
    const s = holdAt(defaultScenario());
    s.components.app.nodes = 10;
    s.components.cache.enabled = true;
    s.components.cache.settings.nodeMemGB = 16;
    s.components.cache.settings.items = (1000 * 100) / 101 * 1e5;
    const snap = run(s, 10).snapshot();
    expect(snap.components.cache.health).toBe('red');
    expect(snap.components.cache.demandUtil).toBeCloseTo(297.03 / 12, 1);
    expect(snap.bottleneck?.id).toBe('cache');
    expect(snap.bottleneck?.saturatedBy).toBe('memory');
    expect(snap.bottleneck?.fixes[0]).toMatch(/add 24 cache nodes \(memory\)/);
    expect(snap.bottleneck?.fixes[1]).toMatch(/hot share or the item size/);
  });

  it('every preset cache fits (memFit = 1) except the Distributed cache weak spot', () => {
    for (const id of PRESET_IDS) {
      const s = PRESETS[id]();
      if (!s.components.cache.enabled) continue;
      const fit = cacheSizing(s).memFit;
      if (id === 'cache') expect(fit, id).toBeLessThan(1);
      else expect(fit, id).toBe(1);
    }
  });

  it('Blank: turning the cache on fits (10M users × 20% × 10 KB × 1.5 = 30 GB of 48 GB)', () => {
    const s = defaultScenario();
    s.components.cache.enabled = true;
    expect(cacheSizing(s).memFit).toBe(1);
  });
});
