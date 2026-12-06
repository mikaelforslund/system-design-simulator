// B4: at its peak, each preset's red cards are within the allowed set (normally just its weak spot).
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { COMPONENT_IDS, PRESET_IDS } from '../../src/model/ids';
import { ALLOWED_RED, PEAK_AT_S, PRESETS, WEAK_SPOT } from '../../src/presets';

describe('preset weak spots', () => {
  for (const id of PRESET_IDS) {
    it(id, () => {
      const e = new Engine(PRESETS[id]());
      e.runUntil(PEAK_AT_S[id]);
      const snap = e.snapshot();
      const red = COMPONENT_IDS.filter((c) => snap.components[c].health === 'red');
      for (const r of red) expect(ALLOWED_RED[id], `${id}: ${r} is red`).toContain(r);
      const weak = WEAK_SPOT[id];
      // a queue weak spot shows as red (full) or as the bottleneck's growing backlog (workers pull, stay amber)
      if (weak === 'queue' && snap.components.queue.health !== 'red') expect(snap.bottleneck?.id, `${id}: queue backlog`).toBe('queue');
      else if (weak) expect(snap.components[weak].health, `${id}: designated weak spot ${weak}`).toBe('red');
      else expect(red.length).toBe(0);
    });
  }
});
