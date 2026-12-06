// The "planned (peak)" view shown while stopped (R14): a throwaway engine run on a copy of the
// scenario held flat at P = peak × burst. At steady state the engine's loads equal the static
// plan (tests/engine/equivalence.test.ts), and it also gives edge rates, drops and colours in the
// same shape as a live snapshot, so the canvas renders one data type.
import { Engine } from '../engine/engine';
import type { SimSnapshot } from '../engine/types';
import { cloneScenario } from '../model/defaults';
import type { Scenario } from '../model/types';

export const PLAN_SETTLE_TICKS = 50;

export function planSnapshot(s: Scenario): SimSnapshot {
  const c = cloneScenario(s);
  const P = c.inputs.peakFactor * c.inputs.burstFactor;
  c.traffic.shape = 'custom';
  c.traffic.startTimeS = 0;
  c.traffic.custom = { points: [[0, P], [1e9, P]], repeatEveryS: null };
  c.failures = [];
  for (const comp of Object.values(c.components)) if (comp.autoscale) comp.autoscale.enabled = false;
  const e = new Engine(c);
  e.step(PLAN_SETTLE_TICKS);
  return e.snapshot('stopped', 0, true);
}
