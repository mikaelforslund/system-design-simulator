import { describe, expect, it } from 'vitest';
import { egressMbps, ingressMbps, mbps } from '../../src/calc/bandwidth';
import { defaultScenario } from '../../src/model/defaults';
import { urlPreset } from '../../src/presets/url';
import { expectWithinPct } from './helpers';

describe('bandwidth', () => {
  it('Scenario A: egress 237.6 Mbps (within 1% of 240), ingress 2.38 Mbps', () => {
    const i = defaultScenario().inputs;
    expect(egressMbps(i)).toBeCloseTo(237.62, 2);
    expectWithinPct(egressMbps(i), 240, 0.01);
    expect(ingressMbps(i)).toBeCloseTo(2.376, 3);
  });

  it('Scenario B: egress 96 Mbps', () => {
    expect(egressMbps(urlPreset().inputs)).toBeCloseTo(96, 6);
  });

  it('mbps = rate × KB × 8 ÷ 1000', () => {
    expect(mbps(1000, 1)).toBe(8);
  });
});
