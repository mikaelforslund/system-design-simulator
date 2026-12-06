// Every preset and demo validates and round-trips through export → import unchanged.
import { describe, expect, it } from 'vitest';
import { PRESET_IDS } from '../../src/model/ids';
import { exportScenarioJson, importScenarioJson } from '../../src/model/migrate';
import { validateScenario } from '../../src/model/schema';
import { appCapacityPerNode, workersCapacityPerNode } from '../../src/model/defaults';
import { PRESETS } from '../../src/presets';
import { breakerDemo, flappingDemo, rateLimitDemo, retryBackoffDemo, retryStormDemo } from '../../src/presets/demos';

const all = [
  ...PRESET_IDS.map((id) => [id, PRESETS[id]] as const),
  ['demo retryStorm', retryStormDemo] as const,
  ['demo retryBackoff', retryBackoffDemo] as const,
  ['demo breaker', breakerDemo] as const,
  ['demo flapping', () => flappingDemo(false)] as const,
  ['demo flapping dampened', () => flappingDemo(true)] as const,
  ['demo rateLimit off', () => rateLimitDemo(false)] as const,
];

describe('presets and demos', () => {
  for (const [name, make] of all) {
    it(`${name}: valid, round-trips, linked capacity in sync`, () => {
      const s = make();
      expect(validateScenario(s).ok).toBe(true);
      const r = importScenarioJson(exportScenarioJson(s));
      if (!r.ok) throw new Error(r.errors.join('; '));
      expect(r.scenario).toEqual(s);
      const c = s.components;
      expect(c.app.capacityPerNode).toBeCloseTo(appCapacityPerNode(c.app.settings.cpuMsPerRequest), 9);
      expect(c.workers.capacityPerNode).toBeCloseTo(
        workersCapacityPerNode(c.workers.settings.processingMs, c.workers.settings.batchSize),
        9,
      );
    });
  }

  it('12 presets registered', () => {
    expect(Object.keys(PRESETS)).toHaveLength(12);
  });
});
