// Autoscaling (DESIGN §7 demo 3): flaps without dampening, steady with it; nodes land after the delay.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { IDX } from '../../src/engine/state';
import { flappingDemo } from '../../src/presets/demos';
import { defaultScenario } from '../../src/model/defaults';
import { holdAt } from './helpers';

describe('autoscaling', () => {
  it('dampening off flaps (≥ 4 reversals in 10 min); dampening on stays steady', () => {
    const off = new Engine(flappingDemo(false));
    off.runUntil(1800);
    const a = off.st.autoscalers[IDX.app]!;
    expect(a.reversalsIn(off.t)).toBeGreaterThanOrEqual(4);
    expect(off.snapshot().components.app.badges).toContain('flapping');
    const on = new Engine(flappingDemo(true));
    on.runUntil(1800);
    expect(on.st.autoscalers[IDX.app]!.flapping).toBe(false);
    expect(on.st.autoscalers[IDX.app]!.reversalsIn(on.t)).toBeLessThan(4);
  });

  it('scale-out lands after scaleUpDelayS, with a scaling badge meanwhile', () => {
    const s = holdAt(defaultScenario()); // 3,000 req/s vs 4 app nodes
    s.components.app.autoscale!.enabled = true;
    s.components.app.autoscale!.max = 40;
    const e = new Engine(s);
    e.runUntil(75);
    const mid = e.snapshot().components.app;
    expect(mid.nodes).toBe(4);
    expect(mid.nodesPending).toBeGreaterThan(0);
    expect(mid.badges).toContain('scaling');
    e.runUntil(200);
    const after = e.snapshot().components.app;
    expect(after.nodes).toBeGreaterThanOrEqual(10);
    expect(after.droppedRps).toBe(0);
  });
});
