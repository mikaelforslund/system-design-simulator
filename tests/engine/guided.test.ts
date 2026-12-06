// Guided challenge evaluator on the payout proof (DESIGN §8.7).
import { describe, expect, it } from 'vitest';
import { challengeScenario, evaluateGuided, GUIDED, GUIDED_BY_ID } from '../../src/edu/guided';
import { PRESETS } from '../../src/presets';
import type { PresetId } from '../../src/model/ids';

describe('guided challenges', { timeout: 30_000 }, () => {
  const g = GUIDED_BY_ID.get('payout-1')!;

  it('payout "open the gates" fails with the waiting room off', () => {
    const r = evaluateGuided(g, challengeScenario(g));
    expect(r.pass).toBe(false);
    expect(r.results.find((x) => x.label.startsWith('Zero'))!.pass).toBe(false);
  });

  it('passes with the waiting room on', () => {
    const s = challengeScenario(g);
    s.components.waitingRoom.enabled = true;
    const r = evaluateGuided(g, s);
    expect(r.results.map((x) => x.pass)).toEqual([true, true]);
    expect(r.pass).toBe(true);
  });

  it('three challenges per preset, node limits become conditions', () => {
    for (const id of Object.keys(PRESETS) as PresetId[]) expect(GUIDED.filter((x) => x.presetId === id)).toHaveLength(3);
    const p2 = GUIDED_BY_ID.get('payout-2')!;
    const s = challengeScenario(p2);
    s.components.workers.nodes = 20;
    const r = evaluateGuided({ ...p2, window: { fromS: 0, toS: 30 } }, s);
    const lim = r.results.find((x) => x.label.includes('at most 8 nodes'))!;
    expect(lim.pass).toBe(false);
    expect(lim.observed).toBe('20 nodes');
  });
});
