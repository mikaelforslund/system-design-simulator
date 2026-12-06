// Clinic booking: 300K in the first hour, 450K slots, spike at 08:00. Weak spot: hot slots — 90
// writes/s against 75 on hot rows (hotRowFactor 40), with no hold-with-TTL.
import type { Scenario } from '../model/types';
import { enable, finish, hours, makePreset, years } from './helpers';

export function bookingPreset(): Scenario {
  const s = makePreset('booking', 'Clinic booking', {
    dau: 3e5, reqPerUser: 15, readWriteRatio: 9, readKB: 4, writeKB: 1,
    peakFactor: 10, burstFactor: 3, retention: years(7), copies: 3, connsPerUser: 0,
  });
  enable(s, {
    cdn: { nodes: 1 },
    waitingRoom: {},
    gateway: { nodes: 1 },
    app: { nodes: 3 },
    queue: { nodes: 1 },
    workers: { nodes: 2 },
    cache: { nodes: 1 },
    primaryDb: { nodes: 1 },
    replicas: { nodes: 1 },
    auditLog: { nodes: 1 },
    identity: {},
    push: {},
    smsEmail: {},
    partnerGateway: {},
    partnerApis: {},
    observability: {},
  });
  const c = s.components;
  c.clients.settings.loginShare = 1 / 15;
  c.waitingRoom.settings.admitRate = 60;
  c.identity.settings.limitPerSec = 300;
  c.primaryDb.settings.hotRowFactor = 40;
  c.app.settings.slotHoldsInCache = false;
  c.app.settings.jobsPerWrite = 1;
  c.app.settings.auditPerWrite = 1;
  c.workers.settings.callsPerJob = { push: 1, partnerGateway: 1 };
  c.cache.settings.items = 450_000;
  s.traffic.shape = 'spike';
  s.traffic.spike = { atS: hours(8), rampS: 30, decayS: 3600, repeatEveryS: null };
  s.traffic.startTimeS = hours(8) - 300;
  return finish(s);
}
