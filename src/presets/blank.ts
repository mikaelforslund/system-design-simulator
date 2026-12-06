// Blank: Scenario A inputs; clients, gateway (1), app (4) and primary DB (1) on; flat traffic.
// Weak spot: app at 150%, and the primary takes every read.
import { defaultScenario } from '../model/defaults';
import type { Scenario } from '../model/types';

export function blankPreset(): Scenario {
  return { ...defaultScenario(), id: 'preset-blank', name: 'Blank', presetId: 'blank' };
}
