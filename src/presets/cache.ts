// Distributed cache: 50M items of 1 KB in store mode on 1 node of 16 GB. Weak spot: memory per node
// with overhead — 15 GB needed vs 12 GB usable, so 20% misses become unserved (no database behind).
import type { Scenario } from '../model/types';
import { enable, finish, makePreset, years } from './helpers';

export function cachePreset(): Scenario {
  const s = makePreset('cache', 'Distributed cache', {
    dau: 1e7, reqPerUser: 100, readWriteRatio: 9, readKB: 1, writeKB: 1,
    peakFactor: 1, burstFactor: 1, retention: years(0), copies: 1, connsPerUser: 0,
  });
  enable(s, {
    app: { nodes: 4 },
    cache: { nodes: 1 },
    observability: {},
  });
  const c = s.components;
  c.app.settings.cpuMsPerRequest = 0.2; // 5,000/node
  c.cache.settings.mode = 'store';
  c.cache.settings.items = 5e7;
  c.cache.settings.itemKB = 1;
  c.cache.settings.nodeMemGB = 16;
  s.traffic.shape = 'flat';
  return finish(s);
}
