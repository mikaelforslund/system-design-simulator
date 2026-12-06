// AI helpline: 50K concurrent sessions, one LLM call per message. Weak spot: the LLM limit — 500
// msgs/s against 22/s effective (2M tokens/min ÷ 1,500 tokens); the queue fills. B4: rtEdge 2.
import type { Scenario } from '../model/types';
import { enable, finish, hours, makePreset, years } from './helpers';

export function aiPreset(): Scenario {
  const s = makePreset('ai', 'AI helpline', {
    dau: 5e5, reqPerUser: 20, readWriteRatio: 4, readKB: 2, writeKB: 4,
    peakFactor: 3, burstFactor: 1, retention: years(1), copies: 3, connsPerUser: 1,
  });
  enable(s, {
    rtEdge: { nodes: 2 },
    gateway: { nodes: 1 },
    app: { nodes: 4 },
    queue: { nodes: 1 },
    workers: { nodes: 10 },
    cache: { nodes: 1 },
    primaryDb: { nodes: 1 },
    auditLog: { nodes: 1 },
    analytics: { nodes: 1 },
    identity: {},
    llm: {},
    partnerGateway: {},
    partnerApis: {},
    observability: {},
  });
  const c = s.components;
  c.clients.settings.loginShare = 0.05;
  c.rtEdge.settings.concurrentShare = 0.1;
  c.rtEdge.settings.msgsPerConnPerSec = 0.01;
  c.queue.settings.maxSize = 1e5;
  c.workers.settings.callsPerRealtime = { llm: 1, partnerGateway: 0.1 };
  c.app.settings.auditPerWrite = 1;
  c.app.settings.eventsPerRequest = 1;
  s.traffic.shape = 'daily';
  s.traffic.startTimeS = hours(19.5);
  return finish(s);
}
