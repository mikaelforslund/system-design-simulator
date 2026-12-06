import { describe, expect, it } from 'vitest';
import { computePlan } from '../../src/calc';
import { defaultScenario } from '../../src/model/defaults';
import { formatQuantity } from '../../src/model/units';
import { ratePreset } from '../../src/presets/rate';
import { urlPreset } from '../../src/presets/url';

describe('headline strip', () => {
  it('Scenario A shows 1,000 / 3,000 / 29.7 / 238 Mbps / 18.1 TB', () => {
    const h = computePlan(defaultScenario()).headline;
    expect(formatQuantity(h.avgRps)).toBe('1,000 req/s');
    expect(formatQuantity(h.peakRps)).toBe('3,000 req/s');
    expect(formatQuantity(h.writesPeak)).toBe('29.7 req/s');
    expect(formatQuantity(h.egress)).toBe('238 Mbps');
    expect(formatQuantity(h.ingress)).toBe('2.38 Mbps');
    expect(formatQuantity(h.storagePerDay)).toBe('9.90 GB');
    expect(formatQuantity(h.storageTotal)).toBe('18.1 TB');
    expect(formatQuantity(h.storageTotalCopies)).toBe('54.2 TB');
    expect(h.avgRps.basis).toBe('avg');
    expect(h.peakRps.basis).toBe('peak');
    expect(h.storageTotal.basis).toBe('total');
  });

  it('Blank plan: app needs 10, has 4; planned success ≈ 66.7% (app at 150%)', () => {
    const h = computePlan(defaultScenario()).headline;
    const app = h.nodes.find((n) => n.id === 'app')!;
    expect([app.needed, app.has]).toEqual([10, 4]);
    expect(h.plannedSuccessApprox.value).toBeCloseTo(66.67, 1);
  });

  it('URL plan is 100% planned success; rate limiter 80% (cache 125%)', () => {
    expect(computePlan(urlPreset()).headline.plannedSuccessApprox.value).toBeCloseTo(100, 9);
    expect(computePlan(ratePreset()).headline.plannedSuccessApprox.value).toBeCloseTo(80, 6);
  });

  it('unserved endpoints lower planned success, analytics does not (R7)', () => {
    const s = urlPreset();
    s.components.app.settings.eventsPerRequest = 1;
    s.components.analytics.enabled = false;
    expect(computePlan(s).headline.plannedSuccessApprox.value).toBeCloseTo(100, 9);
    s.components.primaryDb.enabled = false;
    expect(computePlan(s).headline.plannedSuccessApprox.value).toBeLessThan(100);
  });
});
