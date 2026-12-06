// Video conferencing: 1M concurrent, SFU. Weak spot: bandwidth, not connections — 2 Tbps against
// 400 Gbps (connections only 50%). Hourly spike, decay 600 s. B4: app 6.
import type { Scenario } from '../model/types';
import { enable, finish, hours, makePreset, years } from './helpers';

export function videoPreset(): Scenario {
  const s = makePreset('video', 'Video conferencing', {
    dau: 1e7, reqPerUser: 6, readWriteRatio: 20, readKB: 5, writeKB: 2,
    peakFactor: 3, burstFactor: 1, retention: years(1), copies: 3, connsPerUser: 1,
  });
  enable(s, {
    rtEdge: { nodes: 40 },
    gateway: { nodes: 1 },
    app: { nodes: 6 },
    cache: { nodes: 1 },
    primaryDb: { nodes: 1 },
    objectStore: {},
    identity: {},
    observability: {},
  });
  const c = s.components;
  c.clients.settings.loginShare = 0.05;
  c.rtEdge.settings.concurrentShare = 0.1;
  c.rtEdge.settings.mbpsPerConn = 2;
  c.rtEdge.settings.gbpsPerNode = 10;
  c.cdn.settings.origin = 'objectStore'; // B1
  s.traffic.shape = 'spike';
  s.traffic.spike = { atS: 0, rampS: 30, decayS: 600, repeatEveryS: 3600 };
  s.traffic.startTimeS = hours(8) - 60; // first spike at 08:00, one minute in
  return finish(s);
}
