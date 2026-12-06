// URL shortener: reproduces cheat-sheet Scenario B (DESIGN §3, §7; amendment R3).
// req/user 4.04 and write KB 1.233 are calibrated so that avg = 4,040 req/s, writes = 40/s avg,
// 120/s peak, reads = 12,000/s peak and storage = 9.0009 TB per copy over 5 years.
// Weak spot: replicas at 39% with the cache, 197% without it.
import { defaultScenario } from '../model/defaults';
import type { Scenario } from '../model/types';

export const URL_CALIBRATION_NOTE = 'calibrated to reproduce cheat-sheet Scenario B';

export function urlPreset(): Scenario {
  const s = defaultScenario();
  s.id = 'preset-url';
  s.name = 'URL shortener';
  s.presetId = 'url';
  s.inputs = {
    ...s.inputs,
    dau: 100_000_000,
    reqPerUser: 4.04,
    readWriteRatio: 100,
    readKB: 1,
    writeKB: 1.233,
    peakFactor: 3,
    burstFactor: 1,
    secondsPerDay: 100000,
    retention: { value: 5, unit: 'years' },
    copies: 3,
    cacheHitRate: 0.8,
    targetUtil: 0.6,
    connsPerUser: 0,
  };
  const c = s.components;
  c.clients.note = `req/user 4.04 and write KB 1.233: ${URL_CALIBRATION_NOTE}`;
  c.cdn.enabled = true;
  c.cdn.settings.cacheableShare = 0.2;
  c.cdn.settings.edgeHitRate = 0.9;
  c.cdn.settings.origin = 'app';
  c.gateway.enabled = true;
  c.gateway.nodes = 2;
  c.app.enabled = true;
  c.app.nodes = 34;
  c.cache.enabled = true;
  c.cache.nodes = 1;
  c.replicas.enabled = true;
  c.replicas.nodes = 1;
  c.primaryDb.enabled = true;
  c.primaryDb.nodes = 1;
  c.analytics.enabled = true;
  c.app.settings.eventsPerRequest = 1; // analytics needs events to ingest
  c.analytics.nodes = 1;
  c.observability.enabled = true;
  s.traffic.shape = 'daily';
  s.traffic.startTimeS = 19.5 * 3600; // R13: daily presets start at 19:30
  return s;
}
