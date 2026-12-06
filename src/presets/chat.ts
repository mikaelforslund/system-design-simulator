// Chat: 50M DAU, 1.5 connections per user, 1:1. Weak spot: the real-time edge is sized by req/s,
// not connections (15M connections vs 3M capacity). B4: loginShare 0.005, push 0.005 per message,
// app 100, gateway 7.
import type { Scenario } from '../model/types';
import { enable, finish, hours, makePreset, years } from './helpers';

export function chatPreset(): Scenario {
  const s = makePreset('chat', 'Chat', {
    dau: 5e7, reqPerUser: 20, readWriteRatio: 1, readKB: 2, writeKB: 0.2,
    peakFactor: 3, burstFactor: 1, retention: years(5), copies: 3, connsPerUser: 1.5,
  });
  enable(s, {
    rtEdge: { nodes: 60 },
    gateway: { nodes: 7 },
    app: { nodes: 100 },
    queue: { nodes: 15 },
    workers: { nodes: 70 },
    cache: { nodes: 1 },
    primaryDb: { nodes: 9 },
    replicas: { nodes: 4 },
    objectStore: {},
    identity: {},
    push: {},
    smsEmail: {},
    observability: {},
  });
  const c = s.components;
  c.clients.settings.loginShare = 0.005;
  c.rtEdge.settings.concurrentShare = 0.2;
  c.rtEdge.settings.msgsPerConnPerSec = 0.005;
  c.queue.settings.kafkaMode = true;
  c.queue.settings.partitions = 60;
  c.workers.settings.processingMs = 0.5; // 2,000 msgs/s per worker
  c.workers.settings.callsPerRealtime = { push: 0.005 };
  c.cdn.settings.origin = 'objectStore'; // B1
  s.traffic.shape = 'daily';
  s.traffic.startTimeS = hours(19.5);
  return finish(s);
}
