// Workers behind an enabled queue PULL: the drain bound holds their capacity, thread pool and the
// external limits, so they never reject; the excess waits in the queue.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { defaultScenario } from '../../src/model/defaults';

/** flat 1,000 req/s; jobsPerRequest sets arrivals; workers 200 msgs/s per node (5 ms). */
function scenario(arrivalsPerS: number, workers = 2, queueOn = true) {
  const s = defaultScenario();
  s.components.app.nodes = 10;
  s.components.queue.enabled = queueOn;
  s.components.workers.enabled = true;
  s.components.workers.nodes = workers; // capacity 400 msgs/s
  s.components.app.settings.jobsPerRequest = arrivalsPerS / 1000;
  return s;
}

describe('workers pull from the queue', () => {
  it('arrivals 2× capacity: no worker rejects, queue grows, workers at 100% amber', () => {
    const e = new Engine(scenario(800));
    e.runUntil(60);
    const snap = e.snapshot();
    const w = snap.components.workers;
    expect(w.droppedRps).toBe(0);
    expect(w.rejectedByReason.overloaded).toBe(0);
    expect(w.demandUtil).toBeCloseTo(1, 6);
    expect(w.health).toBe('amber');
    expect(w.backlog!).toBeGreaterThan(20_000);
    expect(snap.components.queue.queueDepth!).toBeCloseTo(400 * 60, -2);
    expect(snap.bottleneck?.id).toBe('queue');
    expect(snap.bottleneck?.drainLimiter).toBe('workers');
  });

  it('arrivals 0.3× capacity: util 0.3, green', () => {
    const e = new Engine(scenario(120));
    e.runUntil(30);
    const w = e.snapshot().components.workers;
    expect(w.demandUtil).toBeCloseTo(0.3, 6);
    expect(w.health).toBe('green');
  });

  it('pool-limited drain (slow external): queue grows, zero worker rejects', () => {
    const s = scenario(300, 4); // capacity 800/s, but each job calls a 2 s dependency
    s.components.push.enabled = true;
    s.components.push.settings.limitPerSec = 100_000;
    s.components.push.baseLatencyMs = 2000;
    s.components.workers.settings.callsPerJob = { push: 1 };
    s.components.workers.settings.bulkheads.threadsPerNode = 50; // 200 threads ÷ 2 s ≈ 100 msgs/s
    const e = new Engine(s);
    e.runUntil(60);
    const snap = e.snapshot();
    // no capacity or pool rejects at the workers (dependency timeouts are the external's, not capacity)
    expect(snap.components.workers.rejectedByReason.overloaded).toBe(0);
    expect(snap.components.queue.queueDepth!).toBeGreaterThan(5_000);
    expect(snap.components.workers.health).toBe('amber');
    expect(snap.bottleneck?.id).toBe('queue');
    expect(snap.bottleneck?.drainLimiter).toBe('pool');
  });

  it('queue off: overflow is rejected at the workers as before', () => {
    const e = new Engine(scenario(800, 2, false));
    e.runUntil(10);
    const w = e.snapshot().components.workers;
    expect(w.rejectedByReason.overloaded).toBeCloseTo(400, 6);
    expect(w.health).toBe('red');
  });
});
