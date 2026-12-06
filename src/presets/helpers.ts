// Preset building helpers. Every preset lists {nodes, capacity} for each enabled card (B4).
import { defaultScenario, syncLinkedCapacity } from '../model/defaults';
import type { ComponentId, PresetId } from '../model/ids';
import type { GlobalInputs, Scenario } from '../model/types';

export interface NodeSpec {
  nodes?: number;
  capacity?: number;
}

/** Presets use 1e5 s/day, hit rate 0.8 and target 0.6 unless stated (DESIGN §7). */
export function makePreset(id: PresetId, name: string, inputs: Partial<GlobalInputs>): Scenario {
  const s = defaultScenario();
  s.id = `preset-${id}`;
  s.name = name;
  s.presetId = id;
  s.inputs = { ...s.inputs, secondsPerDay: 100000, cacheHitRate: 0.8, targetUtil: 0.6, ...inputs };
  for (const k of Object.keys(s.components) as ComponentId[]) s.components[k].enabled = false;
  s.components.clients.enabled = true;
  return s;
}

/** Turn cards on with their node table. Cards not listed stay off. */
export function enable(s: Scenario, table: Partial<Record<ComponentId, NodeSpec>>): void {
  for (const [id, spec] of Object.entries(table) as Array<[ComponentId, NodeSpec]>) {
    const c = s.components[id];
    c.enabled = true;
    if (spec.nodes !== undefined) c.nodes = spec.nodes;
    if (spec.capacity !== undefined) c.capacityPerNode = spec.capacity;
  }
}

export function finish(s: Scenario): Scenario {
  syncLinkedCapacity(s.components);
  for (const a of Object.values(s.components)) {
    if (a.autoscale) a.autoscale.min = Math.min(a.autoscale.min, a.nodes);
  }
  return s;
}

export const years = (value: number) => ({ value, unit: 'years' as const });
export const hours = (h: number) => h * 3600;
