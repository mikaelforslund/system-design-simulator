import { describe, expect, it } from 'vitest';
import { FORMULA_IDS, FORMULAS, evaluateFormula } from '../../src/calc/formulas';
import { headline } from '../../src/calc/headline';
import { defaultScenario } from '../../src/model/defaults';
import { formatQuantity } from '../../src/model/units';
import { ratePreset } from '../../src/presets/rate';
import { urlPreset } from '../../src/presets/url';

describe('formula descriptors', () => {
  for (const make of [defaultScenario, urlPreset, ratePreset]) {
    const s = make();
    it(`substituted text ends with the formatted value (${s.name})`, () => {
      for (const id of FORMULA_IDS) {
        const r = evaluateFormula(id, s);
        expect(Number.isFinite(r.value), id).toBe(true);
        expect(r.substituted.endsWith(`= ${formatQuantity(r.quantity)}`), `${id}: ${r.substituted}`).toBe(true);
        expect(FORMULAS[id].template.length).toBeGreaterThan(0);
      }
    });
  }

  it('formula values equal the headline values', () => {
    const s = defaultScenario();
    const h = headline(s);
    expect(evaluateFormula('avgRps', s).value).toBe(h.avgRps.value);
    expect(evaluateFormula('peakRps', s).value).toBe(h.peakRps.value);
    expect(evaluateFormula('writesPeak', s).value).toBe(h.writesPeak.value);
    expect(evaluateFormula('readsPeak', s).value).toBe(h.readsPeak.value);
    expect(evaluateFormula('egress', s).value).toBe(h.egress.value);
    expect(evaluateFormula('ingress', s).value).toBe(h.ingress.value);
    expect(evaluateFormula('storageTotal', s).value).toBe(h.storageTotal.value);
    expect(evaluateFormula('storageTotalCopies', s).value).toBe(h.storageTotalCopies.value);
  });

  it('Scenario A substituted text', () => {
    const s = defaultScenario();
    expect(evaluateFormula('avgRps', s).substituted).toBe('10,000,000 × 10 ÷ 100,000 = 1,000 req/s');
    expect(evaluateFormula('peakRps', s).substituted).toBe('1,000 × 3 × 1 = 3,000 req/s');
    expect(evaluateFormula('writesPeak', s).substituted).toBe('3,000 ÷ (100 + 1) = 29.7 req/s');
    expect(evaluateFormula('egress', s).substituted).toBe('2,970.297 × 10 × 8 ÷ 1000 = 238 Mbps');
    expect(evaluateFormula('storageTotal', s).substituted).toBe('9.901 × 100,000 × 365 × 5 × 10 KB = 18.1 TB');
  });

  it('storage popover shows the napkin 18.25 TB working (R1)', () => {
    const note = evaluateFormula('storageTotal', defaultScenario()).note ?? '';
    expect(note).toContain('18.3 TB'); // 18.25 TB at 3 significant digits
    expect(note).toContain('1,000 ÷ 100 = 10/s');
  });

  it('nodes formula shows the driver', () => {
    const r = evaluateFormula('nodes.cache', ratePreset());
    expect(r.value).toBe(17);
    expect(r.substituted).toContain('ceil(1,000,000 ÷ (100,000 × 0.6))');
    expect(r.note).toContain('driver: throughput');
    expect(evaluateFormula('nodes.gateway', ratePreset()).value).toBe(170);
  });

  it('cache memory note explains the hit-rate drop when the hot set does not fit', () => {
    const s = defaultScenario();
    s.components.cache.settings.nodeMemGB = 16;
    s.components.cache.settings.items = (1000 * 100) / 101 * 1e5;
    expect(evaluateFormula('cacheMemory', s).note).toContain('needs 25 (memory)');
    expect(evaluateFormula('cacheMemory', s).note).toContain('hit rate falls');
    expect(evaluateFormula('cacheMemory', defaultScenario()).note).toContain('fits');
  });
});
