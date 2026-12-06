// Same scenario + seed → identical results, also after a JSON round-trip (36K ticks = 1 simulated hour).
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { exportScenarioJson, importScenarioJson } from '../../src/model/migrate';
import { payoutPreset } from '../../src/presets/payout';
import { retryBackoffDemo } from '../../src/presets/demos';

function fingerprint(e: Engine): string {
  const s = e.snapshot();
  return JSON.stringify({ c: s.components, r: s.rejectedTotals, u: s.units, t: s.t });
}

describe('determinism', () => {
  for (const [name, make] of [['payout', payoutPreset], ['retry with jitter', retryBackoffDemo]] as const) {
    it(`${name}: identical after 36K ticks, also after export → import`, () => {
      const a = new Engine(make());
      a.step(36_000);
      const r = importScenarioJson(exportScenarioJson(make()));
      if (!r.ok) throw new Error(r.errors.join('; '));
      const b = new Engine(r.scenario);
      b.step(36_000);
      expect(fingerprint(b)).toBe(fingerprint(a));
    });
  }
});

describe('determinism with manual injection', () => {
  it('a manual injection replays identically from the exported scenario', () => {
    const a = new Engine(payoutPreset());
    a.step(3000);
    a.inject({ componentId: 'app', kind: 'killNode', durationS: 120 });
    a.step(6000);
    const r = importScenarioJson(exportScenarioJson(a.scenario()));
    if (!r.ok) throw new Error(r.errors.join('; '));
    const b = new Engine(r.scenario);
    b.step(9000);
    expect(fingerprint(b)).toBe(fingerprint(a));
  });

  it('a hot update without the manual injection keeps it (R9)', () => {
    const e = new Engine(payoutPreset());
    e.step(100);
    const f = e.inject({ componentId: 'app', kind: 'killNode', durationS: null });
    const ui = payoutPreset(); // the UI's copy does not know about the injection yet
    ui.components.cache.nodes = 2;
    e.updateScenario(ui);
    expect(e.scenario().failures.some((x) => x.id === f.id)).toBe(true);
    e.step(2);
    expect(e.snapshot().components.app.nodes).toBe(9);
  });
});
