// Retries (DESIGN §4): without backoff, attempts multiply in the same tick (×N label, storm warning
// above ×2); with backoff and jitter the retries are spread over the following ticks.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { RetryRing, sameTickAmplification } from '../../src/engine/resilience/retry';
import { defaultRetry } from '../../src/model/defaults';
import { retryBackoffDemo, retryStormDemo } from '../../src/presets/demos';

describe('retries', () => {
  it('no backoff: amplification climbs above ×2 and the held threads exhaust the app pool', () => {
    const e = new Engine(retryStormDemo());
    e.runUntil(59);
    expect(e.snapshot().edges['app-profileApi']!.amplification).toBeLessThan(1.05);
    expect(e.snapshot().headlineLive.successRate).toBe(1);
    let peak = 0;
    while (e.t < 120) {
      e.step();
      peak = Math.max(peak, e.snapshot('running', 0, false).edges['app-profileApi']!.amplification);
    }
    expect(peak).toBeGreaterThan(2);
    expect(peak).toBeLessThanOrEqual(4);
    const snap = e.snapshot();
    expect(snap.components.app.saturatedBy).toBe('pool');
    expect(snap.headlineLive.successRate).toBeLessThan(0.75);
  });

  it('with backoff: the retry budget keeps amplification below ×1.5 and success clearly above the storm', () => {
    const b = new Engine(retryBackoffDemo());
    const st = new Engine(retryStormDemo());
    let peak = 0;
    let minB = 1;
    let minS = 1;
    while (b.t < 360) {
      b.step();
      st.step();
      if (b.t > 60) {
        const es = b.st.edge('app-profileApi');
        if (es.pass > 0) peak = Math.max(peak, es.attempts / es.pass);
        minB = Math.min(minB, b.st.successRate);
        minS = Math.min(minS, st.st.successRate);
      }
    }
    expect(peak).toBeLessThan(1.5);
    expect(minB).toBeGreaterThan(minS + 0.15);
    expect(b.snapshot().components.app.saturatedBy).not.toBe('pool'); // R2: backoff releases the thread
  });

  it('toggling backoff on mid-storm brings amplification down', () => {
    const e = new Engine(retryStormDemo());
    e.runUntil(120);
    expect(e.snapshot().edges['app-profileApi']!.amplification).toBeGreaterThan(1.5);
    e.updateScenario(retryBackoffDemo());
    e.runUntil(150);
    expect(e.snapshot().edges['app-profileApi']!.amplification).toBeLessThan(1.5);
  });

  it('same-tick amplification = Σ f^k', () => {
    expect(sameTickAmplification(0.5, 3)).toBeCloseTo(1.875, 12);
    expect(sameTickAmplification(0.9, 0)).toBe(1);
  });

  it('ring: delay min(base·mult^(k−1), max), jitter over [0.5d, 1.5d]', () => {
    const r = new RetryRing();
    const p = { ...defaultRetry(), max: 3, backoff: true, jitter: false, baseMs: 200 };
    r.schedule(1, 10, p, 0.1); // 200 ms → 2 ticks
    r.advance();
    expect(r.dueTotal).toBe(0);
    r.advance();
    expect(r.dueTotal).toBe(10);
    const j = new RetryRing();
    j.schedule(1, 9, { ...p, jitter: true, baseMs: 200 }, 0.1); // spread over ticks 1..3
    let got = 0;
    for (let k = 0; k < 3; k++) {
      j.advance();
      got += j.dueTotal;
      expect(j.dueTotal).toBeCloseTo(3, 9);
    }
    expect(got).toBeCloseTo(9, 9);
  });
});
