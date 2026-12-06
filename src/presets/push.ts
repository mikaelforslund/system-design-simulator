// Notification platform: 10M pushes per hour, campaign spike at 10:00. Weak spot: the queue has no
// consumers to spare — 3,960 msgs/s in vs 2,800/s drain, then backpressure (R4: maxSize 100,000).
// B4: app 8. Push quota raised to 5,000/s with a note.
import type { Scenario } from '../model/types';
import { enable, finish, hours, makePreset, years } from './helpers';

export function pushPreset(): Scenario {
  const s = makePreset('push', 'Notification platform', {
    dau: 1e7, reqPerUser: 2.4, readWriteRatio: 1, readKB: 1, writeKB: 0.5,
    peakFactor: 5, burstFactor: 2, retention: years(1), copies: 3, connsPerUser: 0,
  });
  enable(s, {
    gateway: { nodes: 1 },
    app: { nodes: 8 },
    queue: { nodes: 1 },
    workers: { nodes: 14 },
    cache: { nodes: 1 },
    primaryDb: { nodes: 1 },
    analytics: { nodes: 1 },
    push: {},
    smsEmail: {},
    partnerGateway: {},
    partnerApis: {},
    observability: {},
  });
  const c = s.components;
  c.app.settings.jobsPerWrite = 2.3;
  c.app.settings.eventsPerRequest = 1;
  c.app.settings.writesViaQueueShare = 1;
  c.queue.settings.maxSize = 100_000;
  c.workers.settings.callsPerJob = { push: 1, smsEmail: 0.05, partnerGateway: 0.02 };
  c.push.settings.limitPerSec = 5000;
  c.push.note = 'Quota raised from 1,000 to 5,000 msgs/s for campaign days (agreed with the provider).';
  s.traffic.shape = 'spike';
  s.traffic.spike = { atS: hours(10), rampS: 30, decayS: 3600, repeatEveryS: null };
  s.traffic.startTimeS = hours(10) - 300;
  return finish(s);
}
