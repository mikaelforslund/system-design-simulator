import { describe, expect, it } from 'vitest';
import { storageAtB, storagePerDayB, storageTotalB } from '../../src/calc/storage';
import { defaultScenario } from '../../src/model/defaults';
import type { GlobalInputs } from '../../src/model/types';
import { ratePreset } from '../../src/presets/rate';
import { urlPreset } from '../../src/presets/url';
import { expectWithinPct } from './helpers';

const A = (): GlobalInputs => defaultScenario().inputs;

describe('storage', () => {
  it('Scenario A: 9.90 GB per day', () => {
    expect(storagePerDayB(A()) / 1e9).toBeCloseTo(9.901, 3);
  });

  it('Scenario A: 18.07 TB one copy, within 1% of the napkin 18.25 TB', () => {
    const tb = storageTotalB(A()) / 1e12;
    expect(tb).toBeCloseTo(18.07, 2);
    expectWithinPct(tb, 18.25, 0.01);
  });

  it('Scenario A: 54.2 TB with 3 copies', () => {
    expect(storageTotalB(A(), 3) / 1e12).toBeCloseTo(54.21, 2);
  });

  it('Scenario B: 9.0009 TB one copy, within 1% of 9 TB', () => {
    const tb = storageTotalB(urlPreset().inputs) / 1e12;
    expect(tb).toBeCloseTo(9.0009, 4);
    expectWithinPct(tb, 9, 0.01);
  });

  it('Scenario C: retention 0 stores nothing', () => {
    const i = ratePreset().inputs;
    expect(storageTotalB(i)).toBe(0);
    expect(storageAtB(i, 100)).toBe(0);
  });

  it('storageAt grows linearly, then flattens at retention', () => {
    const i = A();
    const perDay = storagePerDayB(i) * i.copies;
    expect(storageAtB(i, 0)).toBe(0);
    expect(storageAtB(i, 10)).toBeCloseTo(10 * perDay, 0);
    const atRetention = storageAtB(i, 365 * 5);
    expect(atRetention).toBeCloseTo(storageTotalB(i, i.copies), 0);
    expect(storageAtB(i, 365 * 6)).toBe(atRetention);
    expect(storageAtB(i, 365 * 20)).toBe(atRetention);
  });

  it('retention units: days and hours (B5)', () => {
    const i = A();
    const perDay = storagePerDayB(i);
    expect(storageTotalB(i, 1, { value: 1, unit: 'days' })).toBeCloseTo(perDay, 3);
    expect(storageTotalB(i, 1, { value: 12, unit: 'hours' })).toBeCloseTo(perDay / 2, 3);
    expect(storageAtB(i, 5, 1, { value: 1, unit: 'days' })).toBeCloseTo(perDay, 3);
    expect(storageAtB(i, 0.25, 1, { value: 1, unit: 'days' })).toBeCloseTo(perDay / 4, 3);
  });

  it('exact mode (86,400 s/day) scales storage per day', () => {
    const i = { ...A(), secondsPerDay: 86400 as const };
    // writes avg = 1e8/86400/101 per second × 86400 s = 1e8/101 writes/day
    expect(storagePerDayB(i)).toBeCloseTo((1e8 / 101) * 10 * 1000, 0);
  });
});
