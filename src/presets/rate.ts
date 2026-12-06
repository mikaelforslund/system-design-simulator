// Rate limiter: reproduces cheat-sheet Scenario C (DESIGN §3, §7; amendments R3, R5).
// 1e8 DAU × 1,000 req/user ÷ 1e5 s = 1e6 req/s, flat. Counters live in the cache in store mode:
// 1e8 items × 0.2 hot × 50 B = 1.00 GB (1.5 GB with overhead). The gateway capacity 9,850 is
// calibrated so that ceil(1e6 ÷ (9,850 × 0.6)) = 170 nodes.
// Weak spot: the cache at 8 nodes runs at 125% (needs 17), so drops are visible (R5).
import { defaultScenario, syncLinkedCapacity } from '../model/defaults';
import type { Scenario } from '../model/types';

export const RATE_CALIBRATION_NOTE = 'calibrated to reproduce cheat-sheet Scenario C';

export function ratePreset(): Scenario {
  const s = defaultScenario();
  s.id = 'preset-rate';
  s.name = 'Rate limiter';
  s.presetId = 'rate';
  s.inputs = {
    ...s.inputs,
    dau: 100_000_000,
    reqPerUser: 1000,
    readWriteRatio: 1,
    readKB: 0.1,
    writeKB: 0.05,
    peakFactor: 1,
    burstFactor: 1,
    secondsPerDay: 100000,
    retention: { value: 0, unit: 'years' },
    copies: 1,
    cacheHitRate: 0.8,
    targetUtil: 0.6,
    connsPerUser: 0,
  };
  const c = s.components;
  c.gateway.enabled = true;
  c.gateway.nodes = 171;
  c.gateway.capacityPerNode = 9850;
  c.gateway.note = `per-node capacity 9,850: ${RATE_CALIBRATION_NOTE}`;
  c.gateway.settings.rateLimit.enabled = true;
  c.gateway.settings.rateLimit.perUserLimitPerMin = 600;
  c.app.enabled = true;
  c.app.nodes = 170;
  c.app.settings.cpuMsPerRequest = 0.1; // linked: capacity = 1000 ÷ 0.1 = 10,000/node
  c.cache.enabled = true;
  c.cache.nodes = 8;
  c.cache.settings.mode = 'store';
  c.cache.settings.items = 100_000_000;
  c.cache.settings.itemKB = 0.05;
  c.cache.settings.hotShare = 0.2;
  c.primaryDb.enabled = false;
  c.observability.enabled = true;
  s.traffic.shape = 'flat';
  syncLinkedCapacity(c);
  return s;
}
