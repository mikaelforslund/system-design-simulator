// Circuit breaker (DESIGN §7 demo 2): opens ~10 s after the slow dependency, fails fast with no load
// on the dependency, probes half-open, and every transition is logged.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { Breaker } from '../../src/engine/resilience/breaker';
import { defaultBreaker } from '../../src/model/defaults';
import { breakerDemo, retryStormDemo } from '../../src/presets/demos';

describe('circuit breaker', () => {
  it('opens after the slow dependency, sheds load, probes, and beats the storm', () => {
    const e = new Engine(breakerDemo());
    e.runUntil(59);
    expect(e.snapshot().edges['app-profileApi']!.breaker).toBe('closed');
    const events: string[] = [];
    let openedAt = -1;
    while (e.t < 120) {
      e.step();
      for (const ev of e.drainEvents()) {
        events.push(ev.message);
        if (ev.kind === 'breaker' && ev.message.endsWith(': open') && openedAt < 0) openedAt = ev.t;
      }
    }
    expect(openedAt).toBeGreaterThan(60);
    expect(openedAt).toBeLessThan(75);
    expect(events.some((m) => m.endsWith('half-open'))).toBe(true);
    // while open: no load on the dependency, only the 15% that need it fail fast
    const e2 = new Engine(breakerDemo());
    e2.runUntil(openedAt + 1);
    const snap = e2.snapshot();
    expect(snap.edges['app-profileApi']!.breaker).toBe('open');
    expect(snap.components.profileApi.inRps).toBe(0);
    expect(snap.components.app.rejectedByReason.circuitOpen).toBeCloseTo(150, 6);
    expect(snap.headlineLive.successRate).toBeCloseTo(0.85, 6);
    const storm = new Engine(retryStormDemo());
    storm.runUntil(openedAt + 1);
    expect(storm.snapshot().headlineLive.successRate).toBeLessThan(snap.headlineLive.successRate);
  });

  it('state machine: closed → open → halfOpen → closed on healthy probes', () => {
    const b = new Breaker();
    const cfg = { ...defaultBreaker(), enabled: true };
    const log: string[] = [];
    const on = (s: string) => log.push(s);
    b.record(0, 30, 20, cfg, on);
    expect(b.state).toBe('open');
    expect(b.gate(10, cfg, on)).toBe(0);
    expect(b.gate(30, cfg, on)).toBe(cfg.probeShare);
    b.record(35, 5, 0, cfg, on);
    expect(b.state).toBe('closed');
    expect(log).toEqual(['open', 'halfOpen', 'closed']);
  });

  it('below minCalls the breaker stays closed', () => {
    const b = new Breaker();
    const cfg = { ...defaultBreaker(), enabled: true };
    b.record(0, 10, 10, cfg, () => {});
    expect(b.state).toBe('closed');
  });
});
