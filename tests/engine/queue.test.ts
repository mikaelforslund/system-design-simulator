// A queue with arrivals above its drain rate grows, reaches its max size, rejects new messages with
// backpressure (the producer is throttled), and drains FIFO after the spike (Little's law).
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { CohortFifo } from '../../src/engine/fifo';
import { defaultScenario } from '../../src/model/defaults';

function queueScenario(jobsPerRequest: number) {
  const s = defaultScenario(); // flat 1,000 req/s
  s.components.queue.enabled = true;
  s.components.workers.enabled = true;
  s.components.workers.nodes = 2; // 400 msgs/s drain
  s.components.queue.settings.maxSize = 100_000;
  s.components.app.settings.jobsPerRequest = jobsPerRequest;
  return s;
}

describe('queue', () => {
  it('grows, hits max, QueueFull with a throttled producer, then drains FIFO', () => {
    const e = new Engine(queueScenario(1)); // 1,000/s in vs 400/s out
    e.runUntil(60);
    const a = e.snapshot();
    expect(a.components.queue.queueDepth!).toBeCloseTo(600 * 60, -2);
    expect(a.components.queue.rejectedByReason.queueFull).toBe(0);
    // Little's law: wait = depth ÷ drain
    expect(a.components.queue.waitS!).toBeCloseTo(a.components.queue.queueDepth! / 400, 6);
    // FIFO: 24,000 drained = the first 24 s of arrivals, so the oldest message left is ~36 s old
    expect(a.components.queue.oldestAgeS!).toBeCloseTo(36, 0);
    e.runUntil(200);
    const full = e.snapshot();
    expect(full.components.queue.queueDepth!).toBeCloseTo(100_000, -2); // full, minus this tick's drain
    expect(full.components.queue.fillPct!).toBeCloseTo(100, 0);
    expect(full.components.queue.rejectedByReason.queueFull).toBeCloseTo(600, 3);
    expect(full.components.queue.health).toBe('red');
    expect(full.components.app.badges).toContain('throttled');
    // the spike ends: arrivals fall below the drain rate
    e.updateScenario(queueScenario(0.1)); // 100/s in
    const headEnq: number[] = [];
    for (let k = 0; k < 40; k++) {
      e.runUntil(e.t + 10);
      const q = e.snapshot().components.queue;
      if (q.queueDepth! > 0) headEnq.push(e.t - q.oldestAgeS!);
    }
    const drained = e.snapshot();
    expect(drained.components.queue.queueDepth!).toBeLessThan(1e-6);
    expect(drained.components.queue.rejectedByReason.queueFull).toBe(0);
    // FIFO: the head's enqueue time only moves forward — the oldest messages always leave first
    for (let k = 1; k < headEnq.length; k++) expect(headEnq[k]!).toBeGreaterThanOrEqual(headEnq[k - 1]! - 1e-9);
    expect(headEnq.length).toBeGreaterThan(5);
  });

  it('cohort FIFO serves the oldest first and merges deterministically when full', () => {
    const q = new CohortFifo();
    q.push(0.2, 10);
    q.push(0.7, 5); // same 1 s bucket
    q.push(1.1, 7);
    expect(q.cohortTimes()).toEqual([0, 1]);
    q.dequeue(12);
    expect(q.outA).toBe(12);
    expect(q.cohortTimes()).toEqual([0, 1]); // 3 left in the oldest cohort
    q.dequeue(3);
    expect(q.cohortTimes()).toEqual([1]);
    expect(q.depth).toBe(7);
    for (let t = 2; t < 5000; t++) q.push(t, 1);
    expect(q.count).toBe(4096);
    expect(q.cohortTimes()[0]).toBeLessThanOrEqual(q.cohortTimes()[1]!);
  });

  it('messages older than retentionH expire as TimedOut (R12)', () => {
    const s = queueScenario(1);
    s.components.queue.settings.retentionH = 1 / 60; // 60 s
    s.components.workers.nodes = 1;
    const e = new Engine(s);
    e.runUntil(120);
    expect(e.snapshot().rejectedTotals.timedOut).toBeGreaterThan(0);
    expect(e.snapshot().components.queue.oldestAgeS!).toBeLessThanOrEqual(61);
  });
});
