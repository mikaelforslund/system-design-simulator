// Every component can be switched off: it passes traffic through unchanged; an endpoint switched off
// counts what would have arrived as unserved (DESIGN §4, acceptance criterion 3).
import { describe, expect, it } from 'vitest';
import { computeStaticLoads } from '../../src/calc/loads';
import { COMPONENT_IDS, ENDPOINTS } from '../../src/model/ids';
import { busyUrl, rel, run } from './helpers';

describe('pass-through', () => {
  for (const off of COMPONENT_IDS) {
    if (off === 'clients') continue;
    it(`${off} off`, () => {
      const s = busyUrl();
      s.components[off].enabled = false;
      const e = run(s, 15);
      const snap = e.snapshot();
      const l = computeStaticLoads(s);
      const card = snap.components[off];
      expect(card.health).toBe('off');
      if (ENDPOINTS.includes(off) || off === 'observability') {
        expect(rel(card.rejectedByReason.unserved, card.inRps), 'unserved = would have arrived').toBeLessThan(1e-9);
        expect(card.passThroughRps).toBe(0);
      } else {
        expect(rel(card.passThroughRps, card.inRps)).toBeLessThan(1e-9);
        expect(card.droppedRps).toBe(0);
      }
      // downstream cards see what the static plan says they see (full load, unchanged)
      for (const id of COMPONENT_IDS) {
        if (snap.components[id].enabled && snap.components[id].droppedRps === 0) {
          expect(rel(snap.components[id].inRps, l.components[id].offered), `${id} downstream of ${off}`).toBeLessThan(1e-6);
        }
      }
    });
  }

  it('analytics and observability unserved never lower the success rate (R7); audit unserved does', () => {
    const s = busyUrl();
    s.components.edgeNetwork.settings.wafBlockRate = 0;
    s.components.analytics.enabled = false;
    s.components.observability.enabled = false;
    expect(run(s, 10).snapshot().headlineLive.successRate).toBe(1);
    s.components.auditLog.enabled = false;
    expect(run(s, 10).snapshot().headlineLive.successRate).toBeLessThan(1);
  });
});
