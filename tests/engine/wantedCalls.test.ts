// Edges capped by a downstream limit or a pull-based drain carry the calls WANTED as well as made.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { PEAK_AT_S } from '../../src/presets';
import { payoutPreset } from '../../src/presets/payout';
import { labelText } from '../../src/ui/canvas/Canvas';

describe('wanted vs served calls', () => {
  it('payout, workers call the LLM on every job: edge served 22.2/s of jobs × 1 wanted', () => {
    const s = payoutPreset();
    s.components.llm.enabled = true;
    s.components.workers.settings.callsPerJob = { ...s.components.workers.settings.callsPerJob, llm: 1 };
    const e = new Engine(s);
    e.runUntil(PEAK_AT_S.payout);
    const snap = e.snapshot();
    const edge = snap.edges['workers-llm']!;
    const limit = s.components.llm.settings.tokensPerMinute / 60 / s.components.llm.settings.tokensPerCall;
    expect(edge.rate).toBeLessThanOrEqual(limit * 1.0001);
    expect(edge.rate).toBeCloseTo(limit, 0);
    expect(edge.wanted!).toBeGreaterThan(edge.rate * 2);
    // wanted = jobs arriving × 1 call each; the LLM's demand uses it
    const llm = snap.components.llm;
    expect(llm.wantedRps!).toBeCloseTo(edge.wanted!, 6);
    expect(llm.demandUtil).toBeCloseTo(edge.wanted! / limit, 6);
    expect(labelText(edge)).toMatch(/ of .*\/s/);
  });

  it('unlimited edges show just the rate', () => {
    expect(labelText({ rate: 100, wanted: 100, attempts: 100, amplification: 1, timedOutRps: 0 })).toBe('100');
  });
});
