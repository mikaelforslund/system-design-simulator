// The design's proof scenario (DESIGN §7): grant payout.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { COMPONENT_IDS } from '../../src/model/ids';
import { payoutPreset } from '../../src/presets/payout';

describe('payout proof', () => {
  it('without the waiting room: identity saturated with 429s at 09:01', () => {
    const e = new Engine(payoutPreset()); // starts 08:50
    e.runUntil(660); // 09:01
    const id = e.snapshot().components.identity;
    expect(id.health).toBe('red');
    expect(id.saturatedBy).toBe('externalLimit');
    expect(id.demandUtil).toBeGreaterThan(1.5);
    expect(id.rejectedByReason.rateLimited).toBeGreaterThan(200);
    expect(e.snapshot().bottleneck?.id).toBeDefined();
  });

  it('without the waiting room: queued writes do not add the queue backlog to the headline p99 (09:02, 09:10)', () => {
    const e = new Engine(payoutPreset());
    e.runUntil(720); // 09:02
    expect(e.snapshot().headlineLive.p99).toBeLessThan(1000);
    e.runUntil(1200); // 09:10
    expect(e.snapshot().headlineLive.p99).toBeLessThan(1000);
  });

  it('with the waiting room on: zero drops from 08:50 to 10:30', () => {
    const s = payoutPreset();
    s.components.waitingRoom.enabled = true;
    const e = new Engine(s);
    let maxDrops = 0;
    let maxQueue = 0;
    while (e.t < 6000) {
      e.step();
      let d = 0;
      for (const v of e.st.rej) d += v;
      maxDrops = Math.max(maxDrops, d);
      maxQueue = Math.max(maxQueue, e.st.wr.depth);
    }
    expect(maxDrops).toBe(0);
    expect(maxQueue).toBeGreaterThan(10_000); // users really did wait
    const snap = e.snapshot();
    expect(snap.headlineLive.successRateCum).toBe(1);
    for (const id of COMPONENT_IDS) expect(snap.components[id].droppedRps, id).toBe(0);
  });
});
