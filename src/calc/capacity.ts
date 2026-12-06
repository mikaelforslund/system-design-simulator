// Per-node capacity with linked fields resolved (review B3): app and workers derive capacity from
// their settings, so there is one source of truth.
import type { ComponentId } from '../model/ids';
import { appCapacityPerNode, workersCapacityPerNode } from '../model/defaults';
import type { Scenario } from '../model/types';

export function capacityPerNode(s: Scenario, id: ComponentId): number | null {
  if (id === 'app') return appCapacityPerNode(s.components.app.settings.cpuMsPerRequest);
  if (id === 'workers') {
    const w = s.components.workers.settings;
    return workersCapacityPerNode(w.processingMs, w.batchSize);
  }
  return s.components[id].capacityPerNode;
}
