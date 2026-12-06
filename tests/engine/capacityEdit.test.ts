// Editing nodes or per-node capacity changes utilisation and colour within one tick, also while paused.
import { describe, expect, it } from 'vitest';
import { Engine } from '../../src/engine';
import { defaultScenario } from '../../src/model/defaults';

describe('capacity edits', () => {
  it('nodes edit while paused: a dt = 0 measure pass recolours immediately', () => {
    const e = new Engine(defaultScenario()); // flat at 1,000 req/s; app 4 × 500
    e.step(20);
    expect(e.snapshot().components.app.demandUtil).toBeCloseTo(0.5, 9);
    expect(e.snapshot().components.app.health).toBe('green');
    const s = defaultScenario();
    s.components.app.nodes = 1;
    e.updateScenario(s);
    const paused = e.snapshot('paused');
    expect(paused.components.app.demandUtil).toBeCloseTo(2, 9);
    expect(paused.components.app.health).toBe('red');
    expect(paused.t).toBeCloseTo(2, 9); // no time passed
    e.step(1);
    const after = e.snapshot();
    expect(after.components.app.rejectedByReason.overloaded).toBeCloseTo(500, 6);
  });

  it('capacity edit (cpu ms, the linked field) takes effect within one tick while running', () => {
    const e = new Engine(defaultScenario());
    e.step(5);
    const s = defaultScenario();
    s.components.app.settings.cpuMsPerRequest = 1; // 1,000/node
    e.updateScenario(s);
    e.step(1);
    expect(e.snapshot().components.app.demandUtil).toBeCloseTo(0.25, 9);
  });
});
