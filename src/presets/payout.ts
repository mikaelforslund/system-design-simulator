// Grant payout: 3M eligible, SMS at 09:00, ×2 burst. Weak spots: the identity provider at 200% with
// no waiting room in front (it ships OFF — guided challenge 1 turns it on), and the payment network
// at 280/s (queue backlog: 1,200/s in vs a 560/s drain bound).
import type { Scenario } from '../model/types';
import { enable, finish, hours, makePreset, years } from './helpers';

export function payoutPreset(): Scenario {
  const s = makePreset('payout', 'Grant payout', {
    dau: 3e6, reqPerUser: 8, readWriteRatio: 7, readKB: 4, writeKB: 2,
    peakFactor: 10, burstFactor: 2, retention: years(7), copies: 3, connsPerUser: 0,
  });
  enable(s, {
    cdn: { nodes: 1 },
    gateway: { nodes: 1 },
    app: { nodes: 10 },
    queue: { nodes: 1 },
    workers: { nodes: 6 },
    cache: { nodes: 1 },
    primaryDb: { nodes: 1 },
    replicas: { nodes: 2 },
    auditLog: { nodes: 1 },
    identity: {},
    push: {},
    smsEmail: {},
    payments: {},
    observability: {},
  });
  const c = s.components;
  c.waitingRoom.enabled = false; // ships off (design decision)
  c.waitingRoom.settings.admitRate = 200;
  c.waitingRoom.settings.maxQueue = 500_000;
  c.clients.settings.loginShare = 0.125;
  c.cdn.settings.cacheableShare = 0.3;
  c.gateway.settings.rateLimit.perUserLimitPerMin = 60;
  c.identity.settings.limitPerSec = 300;
  c.identity.baseLatencyMs = 100;
  c.app.settings.jobsPerWrite = 1;
  c.app.settings.auditPerWrite = 1;
  c.app.settings.writesViaQueueShare = 1;
  c.queue.settings.maxSize = 2e6;
  c.workers.settings.callsPerJob = { payments: 1, push: 1 };
  c.payments.settings.limitPerSec = 280;
  const gi = s.edges.find((e) => e.id === 'gw-identity');
  if (gi?.resilience) gi.resilience.timeoutMs = 2000;
  s.traffic.shape = 'spike';
  s.traffic.spike = { atS: hours(9), rampS: 30, decayS: 3600, repeatEveryS: null };
  s.traffic.startTimeS = hours(9) - 600; // 08:50
  return finish(s);
}
