// Storage grows until the retention period, then stays flat (B5: retention 1 h, run 2 h headless).
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { defaultScenario } from '../../src/model/defaults';
import { StoreAccumulator } from '../../src/engine/storage';

describe('storage with retention', () => {
  it('retention 1 h: grows, then flat within ±1% for the second hour', () => {
    const s = defaultScenario();
    s.components.primaryDb.settings.retention = { value: 1, unit: 'hours' };
    const e = new Engine(s);
    const samples: Array<[number, number]> = [];
    for (let k = 1; k <= 24; k++) {
      e.runUntil(k * 300);
      samples.push([e.t, e.snapshot().components.primaryDb.storageGB]);
    }
    // expected steady state: 9.901 writes/s × 10 KB × 3 copies × 3,600 s
    const steady = ((1000 / 101) * 10_000 * 3 * 3600) / 1e9;
    for (const [t, gb] of samples) {
      if (t < 3600 - 1) expect(gb).toBeLessThan(steady);
      else expect(Math.abs(gb - steady) / steady, `t=${t}`).toBeLessThan(0.01);
    }
    expect(samples[5]![1]).toBeCloseTo(steady / 2, 2);
    expect(samples[0]![1]).toBeLessThan(samples[1]![1]);
  });

  it('retention 0 stores nothing; long retention keeps growing', () => {
    const a = new StoreAccumulator(0);
    a.add(0, 1, 100);
    expect(a.stored(1)).toBe(0);
    const b = new StoreAccumulator(5 * 365 * 86400);
    for (let t = 0; t < 1000; t++) b.add(t, t + 1, 10);
    expect(b.stored(1000)).toBeCloseTo(10_000, 6);
  });

  it('object store, audit and analytics each use their own retention', () => {
    const s = defaultScenario();
    s.components.objectStore.enabled = true;
    s.components.auditLog.enabled = true;
    s.components.analytics.enabled = true;
    s.components.app.settings.blobShare = 1;
    s.components.app.settings.auditPerWrite = 1;
    s.components.app.settings.eventsPerRequest = 1;
    s.components.analytics.settings.retention = { value: 1, unit: 'hours' };
    const e = new Engine(s);
    e.runUntil(7200);
    const snap = e.snapshot();
    expect(snap.components.objectStore.storageGB).toBeCloseTo(((1000 / 101) * 10_000 * 7200) / 1e9, 3);
    expect(snap.components.auditLog.storageGB).toBeCloseTo(((1000 / 101) * 1000 * 7200) / 1e9, 3);
    expect(snap.components.analytics.storageGB).toBeCloseTo((1000 * 500 * 3600) / 1e9, 2);
  });
});
