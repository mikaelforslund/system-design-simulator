import { Engine } from '../../src/engine';
import { COMPONENT_IDS } from '../../src/model/ids';
import type { Scenario } from '../../src/model/types';
import type { SimSnapshot } from '../../src/engine/types';
import { urlPreset } from '../../src/presets/url';

/** Hold traffic constant at m (default P = peak × burst) so the engine reaches a static steady state. */
export function holdAt(s: Scenario, m?: number): Scenario {
  const P = m ?? s.inputs.peakFactor * s.inputs.burstFactor;
  s.traffic.shape = 'custom';
  s.traffic.custom = { points: [[0, P], [86400, P]], repeatEveryS: null };
  return s;
}

export function run(s: Scenario, seconds: number): Engine {
  const e = new Engine(s);
  e.runUntil(seconds);
  return e;
}

export function totalDrops(snap: SimSnapshot): number {
  let d = 0;
  for (const id of COMPONENT_IDS) d += snap.components[id].droppedRps;
  return d;
}

export function rel(a: number, b: number): number {
  const m = Math.max(Math.abs(a), Math.abs(b));
  return m < 1e-9 ? 0 : Math.abs(a - b) / m;
}

/** URL preset with queue, workers, externals, blobs, audit, WAF and realtime on; nothing saturates. */
export function busyUrl(): Scenario {
  const s = urlPreset();
  const c = s.components;
  for (const id of [
    'queue', 'workers', 'objectStore', 'auditLog', 'edgeNetwork', 'rtEdge', 'push', 'partnerGateway', 'partnerApis',
    'profileApi', 'waitingRoom', 'identity', 'smsEmail', 'payments', 'llm',
  ] as const) {
    c[id].enabled = true;
  }
  s.inputs.connsPerUser = 0.001; // 10K connections
  c.rtEdge.nodes = 1;
  c.app.settings.jobsPerRequest = 0.01;
  c.app.settings.jobsPerWrite = 1;
  c.app.settings.auditPerWrite = 1;
  c.app.settings.blobShare = 0.5;
  c.app.settings.syncCalls = { profileApi: 0.01 };
  c.workers.nodes = 3;
  c.workers.settings.callsPerJob = { push: 1, partnerGateway: 0.5, smsEmail: 0.1, payments: 0.1, llm: 0.05 };
  c.clients.settings.loginShare = 0.005; // ~60 logins/s through the identity provider
  c.waitingRoom.settings.admitRate = 1000; // well above the login rate: nobody waits
  c.edgeNetwork.settings.wafBlockRate = 0.02;
  c.replicas.nodes = 5;
  return holdAt(s);
}

