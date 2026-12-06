// Toggling a component while running changes the flow on the next tick (no restart needed).
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { cloneScenario, defaultScenario } from '../../src/model/defaults';

describe('toggle while running', () => {
  it('turning the cache on moves reads off the database on the next tick', () => {
    const s = defaultScenario();
    s.components.replicas.enabled = true;
    const e = new Engine(s);
    e.step(20);
    const before = e.snapshot().components.replicas.inRps;
    const next = cloneScenario(s);
    next.components.cache.enabled = true;
    e.updateScenario(next);
    e.step(1);
    const after = e.snapshot();
    expect(after.components.cache.health).not.toBe('off');
    expect(after.components.replicas.inRps).toBeCloseTo(before * 0.2, 6);
    expect(after.t).toBeCloseTo(2.1, 9); // time kept running
  });

  it('turning a card off shows pass-through on the next tick', () => {
    const s = defaultScenario();
    const e = new Engine(s);
    e.step(10);
    const next = cloneScenario(s);
    next.components.gateway.enabled = false;
    e.updateScenario(next);
    e.step(1);
    const g = e.snapshot().components.gateway;
    expect(g.health).toBe('off');
    expect(g.passThroughRps).toBeCloseTo(1000, 6);
    expect(e.snapshot().components.app.inRps).toBeCloseTo(1000, 6);
  });
});
