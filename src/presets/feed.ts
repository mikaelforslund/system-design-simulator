// News feed: 200M DAU, fan-out on write. Weak spot: celebrity fan-out (1e-4 of writers with 2e7
// followers) pushes the queue and workers far above 100%; hybrid fan-out fixes it. B4: gateway 28.
import type { Scenario } from '../model/types';
import { enable, finish, hours, makePreset, years } from './helpers';

export function feedPreset(): Scenario {
  const s = makePreset('feed', 'News feed', {
    dau: 2e8, reqPerUser: 50, readWriteRatio: 100, readKB: 5, writeKB: 1,
    peakFactor: 3, burstFactor: 1, retention: years(5), copies: 3, connsPerUser: 0,
  });
  enable(s, {
    cdn: { nodes: 6 },
    gateway: { nodes: 28 },
    app: { nodes: 560 },
    queue: { nodes: 40 },
    workers: { nodes: 120, capacity: 5000 },
    cache: { nodes: 2 },
    primaryDb: { nodes: 2 },
    replicas: { nodes: 10, capacity: 50_000 },
    objectStore: {},
    analytics: { nodes: 1 },
    identity: {},
    push: {},
    smsEmail: {},
    observability: {},
  });
  const c = s.components;
  c.cdn.settings.cacheableShare = 0.5;
  // hot set: the 5% most active users' timelines (5 KB each) fit in 2 × 64 GB
  c.cache.settings.hotShare = 0.05;
  c.cdn.settings.origin = 'objectStore'; // B1
  c.app.settings.fanout = { avgFollowers: 100, celebShare: 1e-4, celebFollowers: 2e7, hybrid: false };
  c.app.settings.eventsPerRequest = 0.05;
  c.workers.settings.processingMs = 0.2; // 5,000 msgs/s per worker
  s.traffic.shape = 'daily';
  s.traffic.startTimeS = hours(19.5);
  return finish(s);
}
