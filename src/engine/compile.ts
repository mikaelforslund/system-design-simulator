// Compile a Scenario into the flat lookup tables the tick uses (DESIGN §1 "engine/compile.ts").
// Routing follows the DAG order; disabled non-endpoints are skipped (pass-through) inside each stage.
import { avgRps } from '../calc/throughput';
import { capacityPerNode } from '../calc/capacity';
import { effectiveJobsPerWrite, externalLimit } from '../calc/loads';
import { primaryBytesPerWriteKB, storeRetentionOf } from '../calc/stores';
import { cacheSizing } from '../calc/cache';
import {
  CALLABLE_EXTERNALS,
  COMPONENT_IDS,
  isExternal,
  type CallableExternalId,
  type ComponentId,
  type EdgeId,
} from '../model/ids';
import { baseLatencyOf, defaultResilience } from '../model/defaults';
import type { EdgeResilience, Scenario } from '../model/types';
import { retentionSeconds } from '../model/units';
import { IDX, N, STORE_IDX } from './state';
import { compileShape, type ShapeFn } from './traffic';

export interface CallEdge {
  id: EdgeId;
  edgeIndex: number;
  caller: number;
  callerId: ComponentId;
  target: number;
  targetId: CallableExternalId;
  res: EdgeResilience;
}

export interface Compiled {
  s: Scenario;
  on: Uint8Array;
  /** per-node capacity (Infinity = unlimited); linked fields resolved for app and workers */
  capPerNode: Float64Array;
  baseLatency: Float64Array;
  extLimit: Float64Array;
  avg: number;
  P: number;
  peakConns: number;
  shape: ShapeFn;
  edgeIds: EdgeId[];
  edgeIndex: Map<EdgeId, number>;
  callEdges: CallEdge[];
  callEdgesByTarget: CallEdge[][];
  callEdgeById: Map<EdgeId, CallEdge>;
  retentionS: Record<(typeof STORE_IDX)[number], number>;
  primaryKBPerWrite: number;
  jobsPerWrite: number;
  cacheMemNeededB: number;
  cachePerNodeUsableB: number;
}

/** Call edges into externals: these carry resilience (timeouts, retries, breakers). */
const CALL_EDGE_IDS: Array<[EdgeId, ComponentId, CallableExternalId]> = [
  ['gw-identity', 'gateway', 'identity'],
  ['app-profileApi', 'app', 'profileApi'],
  ['app-partnerGateway', 'app', 'partnerGateway'],
  ['app-llm', 'app', 'llm'],
  ['app-identity', 'app', 'identity'],
  ['app-push', 'app', 'push'],
  ['app-smsEmail', 'app', 'smsEmail'],
  ['app-payments', 'app', 'payments'],
  ['workers-profileApi', 'workers', 'profileApi'],
  ['workers-partnerGateway', 'workers', 'partnerGateway'],
  ['workers-push', 'workers', 'push'],
  ['workers-smsEmail', 'workers', 'smsEmail'],
  ['workers-payments', 'workers', 'payments'],
  ['workers-llm', 'workers', 'llm'],
  ['pgw-papis', 'partnerGateway', 'partnerApis'],
];

export function compile(s: Scenario): Compiled {
  const on = new Uint8Array(N);
  const capPerNode = new Float64Array(N);
  const baseLatency = new Float64Array(N);
  const extLimit = new Float64Array(N).fill(Infinity);
  for (const id of COMPONENT_IDS) {
    const i = IDX[id];
    const c = s.components[id];
    on[i] = c.enabled ? 1 : 0;
    capPerNode[i] = capacityPerNode(s, id) ?? Infinity;
    baseLatency[i] = baseLatencyOf(s.components, id);
  }
  for (const id of CALLABLE_EXTERNALS) extLimit[IDX[id]] = externalLimit(s, id);

  const edgeIds = s.edges.map((e) => e.id);
  const edgeIndex = new Map(edgeIds.map((id, i) => [id, i]));
  const callEdges: CallEdge[] = [];
  const callEdgesByTarget: CallEdge[][] = Array.from({ length: N }, () => []);
  const callEdgeById = new Map<EdgeId, CallEdge>();
  for (const [id, caller, target] of CALL_EDGE_IDS) {
    const cfg = s.edges.find((e) => e.id === id);
    const ce: CallEdge = {
      id,
      edgeIndex: edgeIndex.get(id) ?? -1,
      caller: IDX[caller],
      callerId: caller,
      target: IDX[target],
      targetId: target,
      res: cfg?.resilience ?? defaultResilience(target),
    };
    callEdges.push(ce);
    callEdgesByTarget[IDX[target]]!.push(ce);
    callEdgeById.set(id, ce);
  }

  const i = s.inputs;
  const P = i.peakFactor * i.burstFactor;
  const rt = s.components.rtEdge.settings;
  const cache = cacheSizing(s);
  const retentionS = {
    primaryDb: retentionSeconds(storeRetentionOf(s, 'primaryDb')),
    objectStore: retentionSeconds(storeRetentionOf(s, 'objectStore')),
    auditLog: retentionSeconds(storeRetentionOf(s, 'auditLog')),
    analytics: retentionSeconds(storeRetentionOf(s, 'analytics')),
  };
  return {
    s,
    on,
    capPerNode,
    baseLatency,
    extLimit,
    avg: avgRps(i),
    P,
    peakConns: i.dau * rt.concurrentShare * i.connsPerUser,
    shape: compileShape(s),
    edgeIds,
    edgeIndex,
    callEdges,
    callEdgesByTarget,
    callEdgeById,
    retentionS,
    primaryKBPerWrite: primaryBytesPerWriteKB(s),
    jobsPerWrite: effectiveJobsPerWrite(s),
    cacheMemNeededB: cache.memNeededB,
    cachePerNodeUsableB: s.components.cache.settings.nodeMemGB * 1e9 * 0.75,
  };
}

export function isCallableExternal(id: ComponentId): id is CallableExternalId {
  return isExternal(id) && id !== 'edgeNetwork';
}
