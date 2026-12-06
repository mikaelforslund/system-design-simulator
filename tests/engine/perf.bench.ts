// Performance budget (DESIGN §5): tick p99 < 1 ms; a simulated day (864K ticks) < 30 s.
// Plain timed tests (Vitest 5 has no bench API); run with `pnpm bench`.
import { describe, expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import { Engine } from '../../src/engine';
import { feedPreset } from '../../src/presets/feed';
import { payoutPreset } from '../../src/presets/payout';

describe('engine performance', () => {
  it('single tick p99 < 1 ms (feed, the largest preset)', () => {
    const e = new Engine(feedPreset());
    e.step(2000); // warm up the JIT
    const samples: number[] = [];
    for (let k = 0; k < 20_000; k++) {
      const t0 = performance.now();
      e.step(1);
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    const p50 = samples[Math.floor(samples.length * 0.5)]!;
    const p99 = samples[Math.floor(samples.length * 0.99)]!;
    console.log(`tick p50 ${(p50 * 1000).toFixed(1)} µs, p99 ${(p99 * 1000).toFixed(1)} µs`);
    expect(p99).toBeLessThan(1);
  });

  it('simulated day: 864K ticks (payout) < 30 s', () => {
    const e = new Engine(payoutPreset());
    const t0 = performance.now();
    e.step(864_000);
    const ms = performance.now() - t0;
    console.log(`864K ticks in ${(ms / 1000).toFixed(2)} s`);
    expect(e.t).toBeCloseTo(86_400, 3);
    expect(ms).toBeLessThan(30_000);
  });
});
