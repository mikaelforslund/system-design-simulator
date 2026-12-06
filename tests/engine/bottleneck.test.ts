// The bottleneck is the most limiting card on the routes in use, with what saturates it and two fixes.
import { describe, expect, it } from 'vitest';
import { defaultScenario } from '../../src/model/defaults';
import { payoutPreset } from '../../src/presets/payout';
import { holdAt, run } from './helpers';

describe('bottleneck', () => {
  it('Blank at peak: the app, by throughput, with two fixes', () => {
    const b = run(holdAt(defaultScenario()), 10).snapshot().bottleneck;
    expect(b?.id).toBe('app');
    expect(b?.saturatedBy).toBe('throughput');
    expect(b?.demandUtil).toBeCloseTo(1.5, 6);
    expect(b?.fixes[0].length).toBeGreaterThan(5);
    expect(b?.fixes[1].length).toBeGreaterThan(5);
  });

  it('nothing above the target: no bottleneck', () => {
    expect(run(defaultScenario(), 10).snapshot().bottleneck).toBeNull();
  });

  it('payout without the waiting room: identity, by the external limit', () => {
    const b = run(payoutPreset(), 660).snapshot().bottleneck;
    expect(b?.id).toBe('identity');
    expect(b?.saturatedBy).toBe('externalLimit');
  });
});
