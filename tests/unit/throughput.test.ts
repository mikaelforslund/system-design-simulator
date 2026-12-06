import { describe, expect, it } from 'vitest';
import { avgRps, peakRps, splitRW, throughput } from '../../src/calc/throughput';
import { defaultScenario } from '../../src/model/defaults';
import { ratePreset } from '../../src/presets/rate';
import { urlPreset } from '../../src/presets/url';
import { expectWithinPct } from './helpers';

describe('throughput', () => {
  it('Scenario A: 1,000 avg / 3,000 peak', () => {
    const i = defaultScenario().inputs;
    expect(avgRps(i)).toBe(1000);
    expect(peakRps(i)).toBe(3000);
  });

  it('Scenario A: writes 9.901 avg / 29.70 peak, reads 2,970.3 peak', () => {
    const t = throughput(defaultScenario().inputs);
    expect(t.writesAvg).toBeCloseTo(9.901, 3);
    expect(t.writesPeak).toBeCloseTo(29.703, 3);
    expect(t.readsPeak).toBeCloseTo(2970.297, 3);
    expectWithinPct(t.writesPeak, 30, 0.01); // spec: about 30 writes/s at peak
  });

  it('splitRW: writes = total ÷ (R + 1), reads = the rest', () => {
    expect(splitRW(101, 100)).toEqual({ writes: 1, reads: 100 });
    expect(splitRW(10, 1)).toEqual({ writes: 5, reads: 5 });
  });

  it('burst multiplies the peak', () => {
    const i = { ...defaultScenario().inputs, burstFactor: 2 };
    expect(peakRps(i)).toBe(6000);
  });

  it('exact mode uses 86,400 s/day', () => {
    const i = { ...defaultScenario().inputs, secondsPerDay: 86400 as const };
    expect(avgRps(i)).toBeCloseTo(1e8 / 86400, 9);
  });

  it('Scenario B: avg 4,040, writes 40 avg / 120 peak, reads 12,000 peak', () => {
    const t = throughput(urlPreset().inputs);
    expect(t.avg).toBeCloseTo(4040, 6);
    expect(t.writesAvg).toBeCloseTo(40, 9);
    expect(t.writesPeak).toBeCloseTo(120, 9);
    expect(t.readsPeak).toBeCloseTo(12000, 6);
  });

  it('Scenario C: 1e6 req/s flat', () => {
    const t = throughput(ratePreset().inputs);
    expect(t.avg).toBe(1e6);
    expect(t.peak).toBe(1e6);
  });
});
