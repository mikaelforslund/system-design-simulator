import { describe, expect, it } from 'vitest';
import { checkEstimates, markFor } from '../../src/calc/challenge';
import { defaultScenario } from '../../src/model/defaults';
import { ratePreset } from '../../src/presets/rate';

describe('checkEstimates', () => {
  it('marks Scenario A napkin answers ✓ within 10%', () => {
    const res = checkEstimates(defaultScenario(), {
      avgRps: '1000',
      peakRps: '3k',
      writesPeak: '30',
      readsPeak: '3,000 req/s',
      egress: '240 Mbps',
      storageTotal: '18.25 TB',
      storageTotalCopies: '55,000 GB',
      'nodes.app': '10',
    });
    for (const r of res) expect(r.mark, `${r.key}: ${r.input}`).toBe('✓');
    const storage = res.find((r) => r.key === 'storageTotal')!;
    expect(storage.errorPct!).toBeCloseTo((18.25 - 18.07) / 18.07, 2);
    expect(storage.formula).toContain('= 18.1 TB');
    expect(storage.note).toContain('Napkin');
  });

  it('signed error and ✓ / ~ / ✗ by tolerance', () => {
    const [r] = checkEstimates(defaultScenario(), { peakRps: '3600' }, 0.1);
    expect(r!.errorPct).toBeCloseTo(0.2, 9);
    expect(r!.mark).toBe('~');
    const [low] = checkEstimates(defaultScenario(), { peakRps: '1500' }, 0.1);
    expect(low!.errorPct).toBeCloseTo(-0.5, 9);
    expect(low!.mark).toBe('✗');
    const [strict] = checkEstimates(defaultScenario(), { peakRps: 3200 }, 0.05);
    expect(strict!.mark).toBe('~');
    const [loose] = checkEstimates(defaultScenario(), { peakRps: 3600 }, 0.25);
    expect(loose!.mark).toBe('✓');
  });

  it('bare storage numbers are read in TB; unit mismatch and junk are ✗ with a parse error', () => {
    const [bare] = checkEstimates(defaultScenario(), { storageTotal: '18' });
    expect(bare!.mark).toBe('✓');
    const [bad] = checkEstimates(defaultScenario(), { storageTotal: '18 Mbps' });
    expect(bad!.mark).toBe('✗');
    expect(bad!.estimate).toBeNull();
    expect(bad!.parseError).toBeDefined();
    const [junk] = checkEstimates(defaultScenario(), { egress: 'lots' });
    expect(junk!.mark).toBe('✗');
  });

  it('node estimates for Scenario C', () => {
    const res = checkEstimates(ratePreset(), { 'nodes.cache': '17', 'nodes.gateway': '170', 'nodes.app': '100' });
    expect(res.map((r) => r.mark)).toEqual(['✓', '✓', '✗']);
    expect(res[0]!.formula).toContain('= 17 nodes');
  });

  it('markFor boundaries', () => {
    expect(markFor(0.1, 0.1)).toBe('✓');
    expect(markFor(-0.2, 0.1)).toBe('~');
    expect(markFor(0.2001, 0.1)).toBe('✗');
  });
});
