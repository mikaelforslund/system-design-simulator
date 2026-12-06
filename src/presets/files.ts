// File storage: 10M DAU, 2 MB uploads. Weak spot: storage and egress, not compute — the CDN needs
// 70 Gbps against 40 on one node; storage reaches ~66 PB. B4: app 7; R6: gateway 4.
import type { Scenario } from '../model/types';
import { enable, finish, hours, makePreset, years } from './helpers';

export function filesPreset(): Scenario {
  const s = makePreset('files', 'File storage', {
    dau: 1e7, reqPerUser: 20, readWriteRatio: 10, readKB: 2000, writeKB: 2000,
    peakFactor: 3, burstFactor: 1, retention: years(5), copies: 3, connsPerUser: 0,
  });
  enable(s, {
    cdn: { nodes: 1 },
    gateway: { nodes: 4 },
    app: { nodes: 7 },
    queue: { nodes: 1 },
    workers: { nodes: 1 },
    cache: { nodes: 1 },
    primaryDb: { nodes: 1 },
    replicas: { nodes: 1 },
    objectStore: {},
    analytics: { nodes: 1 },
    identity: {},
    observability: {},
  });
  const c = s.components;
  c.cdn.settings.cacheableShare = 0.8;
  // the cache holds file metadata (2 KB per file); file bodies come from the object store via the CDN
  c.cache.settings.itemKB = 2;
  c.cdn.settings.origin = 'objectStore'; // B1
  c.cdn.settings.gbpsPerNode = 40;
  c.app.settings.blobShare = 1;
  s.traffic.shape = 'daily';
  s.traffic.startTimeS = hours(19.5);
  return finish(s);
}
