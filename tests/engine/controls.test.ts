// Worker loop controls with a fake clock: start/pause/resume/stop/step, speeds, ≤ 30 Hz snapshots, skipTo.
import { describe, expect, it } from 'vitest';
import { defaultScenario } from '../../src/model/defaults';
import { SimLoop } from '../../src/worker/loop';
import type { FromWorker } from '../../src/worker/protocol';
import { SPEEDS, ticksPerSecond } from '../../src/worker/protocol';

function harness() {
  let now = 0;
  const queue: Array<() => void> = [];
  const out: FromWorker[] = [];
  const loop = new SimLoop({ now: () => now, schedule: (fn) => queue.push(fn), post: (m) => out.push(m) });
  /** advance fake time by ms, running one slice every frameMs */
  const advance = (ms: number, frameMs = 4) => {
    for (let t = 0; t < ms; t += frameMs) {
      now += frameMs;
      const fn = queue.shift();
      fn?.();
    }
  };
  return { loop, out, advance, clock: () => now };
}

describe('controls (fake clock)', () => {
  it('speed table: 1× and 1 day/min → 10 and 14,400 ticks per second (only two speeds)', () => {
    expect(SPEEDS).toEqual([1, 1440]);
    expect(SPEEDS.map(ticksPerSecond)).toEqual([10, 14400]);
  });

  it('at 1× one real second runs 10 ticks = 1 simulated second', () => {
    const h = harness();
    h.loop.handle({ type: 'init', scenario: defaultScenario() });
    h.loop.handle({ type: 'start' });
    h.advance(1000);
    expect(h.loop.engine!.t).toBeCloseTo(1, 1);
    h.loop.handle({ type: 'setSpeed', speed: 1440 });
    h.advance(1000);
    expect(h.loop.engine!.t).toBeCloseTo(1441, -1); // 1 day per minute = 1,440 simulated s per real s
  });

  it('snapshots are throttled to ≤ 30 Hz', () => {
    const h = harness();
    h.loop.handle({ type: 'init', scenario: defaultScenario() });
    h.loop.handle({ type: 'start' });
    const before = h.out.filter((m) => m.type === 'snapshot').length;
    h.advance(1000, 2);
    const snaps = h.out.filter((m) => m.type === 'snapshot').length - before;
    expect(snaps).toBeLessThanOrEqual(31);
    expect(snaps).toBeGreaterThanOrEqual(25);
  });

  it('pause freezes time, resume continues, step advances one tick, stop resets', () => {
    const h = harness();
    h.loop.handle({ type: 'init', scenario: defaultScenario() });
    h.loop.handle({ type: 'start' });
    h.advance(500);
    h.loop.handle({ type: 'pause' });
    const t = h.loop.engine!.t;
    h.advance(500);
    expect(h.loop.engine!.t).toBe(t);
    h.loop.handle({ type: 'step' });
    expect(h.loop.engine!.t).toBeCloseTo(t + 0.1, 9);
    h.loop.handle({ type: 'resume' });
    h.advance(500);
    expect(h.loop.engine!.t).toBeGreaterThan(t + 0.3);
    h.loop.handle({ type: 'stop' });
    expect(h.loop.engine!.t).toBe(0);
    expect(h.loop.status).toBe('stopped');
  });

  it('stop resets everything: clock, queues, storage, totals, nodes, breakers, manual injections', () => {
    const h = harness();
    const s = defaultScenario();
    s.components.queue.enabled = true;
    s.components.workers.enabled = true;
    s.components.workers.nodes = 1;
    s.components.app.settings.jobsPerRequest = 1;
    s.components.app.autoscale!.enabled = true;
    h.loop.handle({ type: 'init', scenario: s });
    h.loop.handle({ type: 'skipTo', tS: 300 });
    h.loop.handle({ type: 'inject', failure: { componentId: 'app', kind: 'killNode', durationS: null } });
    expect(h.out.some((m) => m.type === 'injected')).toBe(true);
    h.loop.handle({ type: 'step', ticks: 5 });
    const e = h.loop.engine!;
    expect(e.st.queue.depth).toBeGreaterThan(0);
    expect(e.st.storageB[5]).toBeGreaterThanOrEqual(0);
    h.loop.handle({ type: 'stop' });
    const snap = e.snapshot('stopped');
    expect(snap.t).toBe(0);
    expect(snap.tickCount).toBe(0);
    expect(snap.components.queue.queueDepth).toBe(0);
    expect(snap.components.primaryDb.storageGB).toBe(0);
    expect(snap.units.servedTotal).toBe(0);
    expect(Object.values(snap.rejectedTotals).every((v) => v === 0)).toBe(true);
    expect(snap.components.app.nodes).toBe(4);
    expect(e.scenario().failures.filter((f) => f.manual)).toHaveLength(0);
    expect(e.st.edges.size === 0 || [...e.st.edges.values()].every((x) => x.breaker.state === 'closed')).toBe(true);
  });

  it('inject while paused posts the injection and a snapshot', () => {
    const h = harness();
    h.loop.handle({ type: 'init', scenario: defaultScenario() });
    h.loop.handle({ type: 'step' });
    const n = h.out.length;
    h.loop.handle({ type: 'inject', failure: { componentId: 'app', kind: 'killNode', durationS: null } });
    const after = h.out.slice(n).map((m) => m.type);
    expect(after).toContain('injected');
    expect(after).toContain('snapshot');
  });

  it('init posts ready, status and a snapshot', () => {
    const h = harness();
    h.loop.handle({ type: 'init', scenario: defaultScenario() });
    expect(h.out.map((m) => m.type)).toEqual(['ready', 'status', 'snapshot']);
  });

  it('skipTo jumps headlessly; runHeadless returns a summary', () => {
    const h = harness();
    h.loop.handle({ type: 'init', scenario: defaultScenario() });
    h.loop.handle({ type: 'skipTo', tS: 3600 });
    expect(h.loop.engine!.t).toBeCloseTo(3600, 6);
    h.loop.handle({ type: 'runHeadless', scenario: defaultScenario(), untilS: 600, requestId: 'r1' });
    const r = h.out.find((m) => m.type === 'headlessResult');
    expect(r && r.type === 'headlessResult' && r.requestId).toBe('r1');
    expect(r && r.type === 'headlessResult' && r.summary.successRateCum).toBe(1);
  });

  it('1440× falls behind gracefully and reports the actual speed', () => {
    const h = harness();
    h.loop.handle({ type: 'init', scenario: defaultScenario() });
    h.loop.handle({ type: 'setSpeed', speed: 1440 });
    h.loop.handle({ type: 'start' });
    h.advance(2000, 16);
    expect(h.loop.actualSpeed).toBeGreaterThan(0);
    expect(h.out.some((m) => m.type === 'status')).toBe(true);
  });

  it('commands before init report an error instead of throwing', () => {
    const h = harness();
    h.loop.handle({ type: 'start' });
    expect(h.out[0]?.type).toBe('error');
  });
});
