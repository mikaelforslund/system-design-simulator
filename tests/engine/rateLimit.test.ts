// Rate limiting (B6): the gateway's explicit switch, per-user limits and the global token bucket.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { perUserRejected, TokenBucket } from '../../src/engine/resilience/rateLimit';
import { defaultScenario } from '../../src/model/defaults';
import { rateLimitDemo } from '../../src/presets/demos';
import { holdAt, run } from './helpers';

describe('rate limiting', () => {
  it('demo 4 on: ~1,500/s get 429 at the spike peak and the app holds', () => {
    const e = run(rateLimitDemo(true), 90); // peak 6,000 at 01:30; limit 4,500
    const snap = e.snapshot();
    expect(snap.components.gateway.rejectedByReason.rateLimited).toBeGreaterThan(1400);
    expect(snap.components.gateway.rejectedByReason.rateLimited).toBeLessThan(1600);
    expect(snap.components.app.health).not.toBe('red');
    expect(snap.components.app.droppedRps).toBe(0);
    expect(snap.components.gateway.bucketFill!).toBeLessThan(0.05);
  });

  it('bucketFill is only reported when a global limit is on', () => {
    const s = defaultScenario();
    expect(run(s, 2).snapshot().components.gateway.bucketFill).toBeUndefined();
  });

  it('demo 4 off: no 429s; the app returns 503s', () => {
    const snap = run(rateLimitDemo(false), 90).snapshot();
    expect(snap.components.gateway.rejectedByReason.rateLimited).toBe(0);
    expect(snap.components.app.rejectedByReason.overloaded).toBeGreaterThan(500);
    expect(snap.components.app.health).toBe('red');
  });

  it('per-user limit: heavy users above the limit are rejected by the formula', () => {
    const s = holdAt(defaultScenario());
    s.components.app.nodes = 10;
    s.components.gateway.settings.rateLimit.perUserLimitPerMin = 1; // r = 3000·60/1e6 = 0.18/min; heavy 1.8
    const snap = run(s, 5).snapshot();
    const want = perUserRejected(3000, 1e6, 0.01, 10, 1);
    expect(want).toBeCloseTo((1e6 / 60) * 0.01 * 0.8, 6);
    expect(snap.components.gateway.rejectedByReason.rateLimited).toBeCloseTo(want, 6);
  });

  it('token bucket: starts full, then allows exactly the rate', () => {
    const b = new TokenBucket(100, 100);
    expect(b.take(1000, 0.1)).toBeCloseTo(1000, 9); // burst
    for (let k = 0; k < 20; k++) b.take(1000, 0.1);
    expect(b.take(1000, 0.1)).toBeCloseTo(100, 9);
  });

  it('external limits reject the excess as 429 on the external card', () => {
    const s = defaultScenario();
    s.components.profileApi.enabled = true;
    s.components.app.settings.syncCalls = { profileApi: 0.5 }; // 500/s vs 200
    const e = new Engine(s);
    e.runUntil(10);
    const p = e.snapshot().components.profileApi;
    // everything above the 200/s limit is a 429 (the slow, saturated dependency also fills the app's
    // thread pool, so fewer than the 500 planned calls get out)
    expect(p.rejectedByReason.rateLimited).toBeCloseTo(p.inRps - 200, 6);
    expect(p.rejectedByReason.rateLimited).toBeGreaterThan(150);
    expect(p.health).toBe('red');
  });
});
