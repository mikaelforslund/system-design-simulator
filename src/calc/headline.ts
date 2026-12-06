// Headline strip numbers (DESIGN §6, spec "Derived headline numbers"). Every value is a Quantity
// tagged avg / peak / total.
import { SUCCESS_RATE_EXEMPT } from '../model/ids';
import type { Scenario } from '../model/types';
import { q, type Quantity } from '../model/units';
import { egressMbps, ingressMbps } from './bandwidth';
import { computeStaticLoads, type StaticLoads } from './loads';
import { recommendNodes, type NodeRecommendation } from './nodes';
import { storagePerDayB, storageTotalB } from './storage';
import { throughput } from './throughput';

export const PLANNED_SUCCESS_LABEL = 'planned (approx.)';

export interface Headline {
  avgRps: Quantity;
  peakRps: Quantity;
  readsPeak: Quantity;
  readsAvg: Quantity;
  writesPeak: Quantity;
  writesAvg: Quantity;
  ingress: Quantity;
  egress: Quantity;
  storagePerDay: Quantity;
  /** one copy over the retention period */
  storageTotal: Quantity;
  /** × copies */
  storageTotalCopies: Quantity;
  /**
   * APPROXIMATE "planned" success rate while stopped (R14). A static estimate, labelled
   * "planned (approx.)" in the UI; the engine computes the real value while running.
   */
  plannedSuccessApprox: Quantity;
  /** needs/has for enabled scalable cards */
  nodes: NodeRecommendation[];
}

/** Request-path cards whose overflow is rejected (buffers like the queue and waiting room only delay). */
const REJECTING_CARDS = ['cdn', 'rtEdge', 'gateway', 'app', 'cache', 'primaryDb', 'replicas', 'auditLog', 'workers'] as const;

/**
 * Planned success at peak (teaching approximation, R14): the tightest enabled card on the request
 * path serves capacity/offered of the traffic, and unserved endpoint traffic (except analytics and
 * observability, R7) is lost on top. The engine computes the real value while running.
 */
export function plannedSuccessRateApprox(s: Scenario, loads: StaticLoads): number {
  const total = loads.demand.clientDemand;
  if (total <= 0) return 1;
  let served = 1;
  for (const id of REJECTING_CARDS) {
    const l = loads.components[id];
    if (!l.enabled || l.demandUtil === null || l.demandUtil <= 1) continue;
    // workers with a queue in front buffer rather than reject
    if (id === 'workers' && s.components.queue.enabled) continue;
    served = Math.min(served, 1 / l.demandUtil);
  }
  for (const id of ['identity', 'profileApi', 'partnerGateway', 'partnerApis', 'push', 'smsEmail', 'payments', 'llm'] as const) {
    const l = loads.components[id];
    if (l.enabled && l.demandUtil !== null && l.demandUtil > 1) served = Math.min(served, 1 / l.demandUtil);
  }
  let unserved = 0;
  for (const l of Object.values(loads.components)) {
    if (l.unserved > 0 && !SUCCESS_RATE_EXEMPT.includes(l.id)) unserved += l.unserved;
  }
  return Math.max(0, served * (1 - Math.min(1, unserved / total)));
}

export function headline(s: Scenario, loads: StaticLoads = computeStaticLoads(s)): Headline {
  const i = s.inputs;
  const t = throughput(i);
  const recs = recommendNodes(s, loads);
  return {
    avgRps: q(t.avg, 'req/s', 'avg'),
    peakRps: q(t.peak, 'req/s', 'peak'),
    readsPeak: q(t.readsPeak, 'req/s', 'peak'),
    readsAvg: q(t.readsAvg, 'req/s', 'avg'),
    writesPeak: q(t.writesPeak, 'req/s', 'peak'),
    writesAvg: q(t.writesAvg, 'req/s', 'avg'),
    ingress: q(ingressMbps(i), 'Mbps', 'peak'),
    egress: q(egressMbps(i), 'Mbps', 'peak'),
    storagePerDay: q(storagePerDayB(i), 'B', 'avg'),
    storageTotal: q(storageTotalB(i, 1), 'B', 'total'),
    storageTotalCopies: q(storageTotalB(i, i.copies), 'B', 'total'),
    plannedSuccessApprox: q(plannedSuccessRateApprox(s, loads) * 100, '%', 'peak'),
    nodes: Object.values(recs).filter((r) => r.enabled),
  };
}
