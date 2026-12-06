// Static per-component load at peak (DESIGN §3 "Static loads at peak").
// Same pass-through rules as the engine: a disabled non-endpoint forwards everything unchanged;
// a disabled endpoint counts what would have arrived as unserved. Loads are OFFERED demand, not
// clipped by capacity, so they drive sizing and "planned (peak)" utilisation.
//
//   D=peak; W=D/(R+1); Rd=D−W; L=min(Rd, D·loginShare); S=(Rd−L)·cacheableShare; Dy=Rd−L−S
//   hits = cdn.on ? S·edgeHit : 0; gateway = D − hits (+handshakes); app = gateway − L − handshakes
//   cacheReads = Dy + (origin=app ? S−hits : 0); cache = cacheReads (+W if writeThrough/store)
//   replicas = cacheReads·(1−hit); primary = W (+replicas load if replicas off)
//   queueIn = app·jobsPerRequest + W·jobsPerWrite + W·writesViaQueueShare + RT msgs
import {
  CALLABLE_EXTERNALS,
  COMPONENT_IDS,
  isEndpoint,
  isExternal,
  type CallableExternalId,
  type ComponentId,
} from '../model/ids';
import type { Scenario } from '../model/types';
import { mbps } from './bandwidth';
import { cacheSizing, type CacheSizing } from './cache';
import { capacityPerNode } from './capacity';
import { avgRps } from './throughput';

export type LoadUnit = 'req/s' | 'users/s' | 'conns' | 'msgs/s' | 'events/s' | 'calls/s';
export type SaturatedBy = 'throughput' | 'memory' | 'connections' | 'bandwidth' | 'externalLimit' | 'pool';

export const LOAD_UNITS: Record<ComponentId, LoadUnit> = {
  clients: 'req/s',
  edgeNetwork: 'req/s',
  cdn: 'req/s',
  waitingRoom: 'users/s',
  rtEdge: 'conns',
  gateway: 'req/s',
  app: 'req/s',
  queue: 'msgs/s',
  workers: 'msgs/s',
  cache: 'req/s',
  primaryDb: 'req/s',
  replicas: 'req/s',
  objectStore: 'req/s',
  auditLog: 'req/s',
  analytics: 'events/s',
  observability: 'events/s',
  identity: 'calls/s',
  profileApi: 'calls/s',
  partnerGateway: 'calls/s',
  partnerApis: 'calls/s',
  push: 'calls/s',
  smsEmail: 'calls/s',
  payments: 'calls/s',
  llm: 'calls/s',
};

export interface ComponentLoad {
  id: ComponentId;
  enabled: boolean;
  endpoint: boolean;
  unit: LoadUnit;
  /** What arrives at the card at peak, whether it is on or off. */
  offered: number;
  reads: number;
  writes: number;
  /** Off non-endpoint: forwarded unchanged. */
  passThrough: number;
  /** Off endpoint (or observability): would have arrived, counted as unserved. */
  unserved: number;
  /** Effective capacity in `unit` (nodes × per-node capacity, or the external limit). null = unlimited. */
  capacity: number | null;
  /** Offered ÷ capacity, the max over all limiting dimensions. null when off or unlimited. */
  demandUtil: number | null;
  saturatedBy: SaturatedBy | null;
  /** Bandwidth through the card (Mbps), where it is a limit. */
  mbps?: number;
  bwCapMbps?: number;
  hitRate?: number;
}

export interface DemandSplit {
  /** Peak client demand before the edge network and waiting room. */
  clientDemand: number;
  /** After WAF and waiting room scaling. */
  D: number;
  W: number;
  Rd: number;
  L: number;
  S: number;
  Dy: number;
  conns: number;
  RT: number;
  H: number;
  /** Logins (users/s) arriving at the waiting room, before admission. */
  loginsArriving: number;
  /** Share of session traffic admitted by the waiting room (1 when off). */
  admitShare: number;
}

export interface StaticLoads {
  demand: DemandSplit;
  components: Record<ComponentId, ComponentLoad>;
  cache: CacheSizing;
  cdnHits: number;
  cacheReads: number;
  cacheHits: number;
  jobs: number;
  queueIn: number;
  primaryWrites: number;
  primaryReads: number;
  calls: Record<CallableExternalId, number>;
  /** booking: slot holds in the cache (only holdConfirmShare of writes reach the primary) */
  holds: boolean;
  /** store-mode cache absorbs writes */
  storeAbsorbs: boolean;
}

/** Effective limit of an external (calls/s). partnerApis = count × limit; LLM capped by tokens/min. */
export function externalLimit(s: Scenario, id: CallableExternalId): number {
  const c = s.components;
  switch (id) {
    case 'partnerApis':
      return c.partnerApis.settings.count * c.partnerApis.settings.limitPerSec;
    case 'partnerGateway':
      return Math.min(c.partnerGateway.settings.limitPerSec, c.partnerGateway.settings.quotaPerClient);
    case 'llm': {
      const l = c.llm.settings;
      return Math.min(l.limitPerSec, l.tokensPerMinute / 60 / l.tokensPerCall);
    }
    default:
      return c[id].settings.limitPerSec;
  }
}

/** Effective jobs per write, including news-feed fan-out. */
export function effectiveJobsPerWrite(s: Scenario): number {
  const a = s.components.app.settings;
  if (a.fanout) {
    const f = a.fanout;
    return f.avgFollowers + (f.hybrid ? 0 : f.celebShare * f.celebFollowers);
  }
  return a.jobsPerWrite;
}

/** Workers that can consume in parallel: Kafka mode caps consumers at the partition count. */
export function workerConsumers(s: Scenario, nodes: number = s.components.workers.nodes): number {
  const q = s.components.queue;
  return q.enabled && q.settings.kafkaMode ? Math.min(nodes, q.settings.partitions) : nodes;
}

/** Workers' fleet capacity (msgs/s), with the Kafka partition cap. */
export function workersFleetCapacity(s: Scenario, nodes: number = s.components.workers.nodes): number {
  return workerConsumers(s, nodes) * (capacityPerNode(s, 'workers') ?? Infinity);
}

export interface LoadOptions {
  /**
   * Traffic multiplier m relative to the average (DESIGN §4 m(t)). Default P = peak × burst,
   * i.e. the static plan at peak. m = 1 gives the average-basis loads used for storage.
   */
  m?: number;
}

const ratio = (load: number, cap: number): number => (cap > 0 ? load / cap : load > 0 ? Infinity : 0);

export function computeStaticLoads(s: Scenario, opts: LoadOptions = {}): StaticLoads {
  const i = s.inputs;
  const c = s.components;
  const on = (id: ComponentId): boolean => c[id].enabled;
  const R = i.readWriteRatio;

  // ---- Generate (clients off = zero demand) ----
  const clientsOn = on('clients');
  const P = i.peakFactor * i.burstFactor;
  const m = opts.m ?? P;
  const D0 = clientsOn ? avgRps(i) * m : 0;
  const rt = c.rtEdge.settings;
  // Connections: dau × concurrentShare × connsPerUser at peak, scaled by m ÷ P (DESIGN §4).
  const conns0 = clientsOn ? (i.dau * rt.concurrentShare * i.connsPerUser * m) / P : 0;
  const RT0 = conns0 * rt.msgsPerConnPerSec;
  const H0 = rt.avgSessionS > 0 ? conns0 / rt.avgSessionS : 0;
  const clientDemand = D0 + RT0 + H0;

  // ---- Edge network (WAF) ----
  const keep = on('edgeNetwork') ? 1 - c.edgeNetwork.settings.wafBlockRate : 1;
  const D1 = D0 * keep;
  const conns = conns0 * keep;
  const RT = RT0 * keep;
  const H = H0 * keep;

  // ---- Waiting room: admits at admitRate, session classes scale by admitted/L (R12: L=0 passes) ----
  const loginShare = c.clients.settings.loginShare;
  const Rd1 = D1 - D1 / (R + 1);
  const loginsArriving = Math.min(Rd1, D1 * loginShare);
  const admitRate = c.waitingRoom.settings.admitRate;
  const admitShare = on('waitingRoom') && loginsArriving > 0 ? Math.min(1, admitRate / loginsArriving) : 1;

  const D = D1 * admitShare;
  const W = D / (R + 1);
  const Rd = D - W;
  const L = Math.min(Rd, D * loginShare);
  const cdnS = c.cdn.settings;
  const S = (Rd - L) * cdnS.cacheableShare;
  const Dy = Rd - L - S;

  // ---- CDN ----
  const cdnHits = on('cdn') ? S * cdnS.edgeHitRate : 0;
  const cdnMbps = mbps(S, i.readKB);

  // ---- Gateway & app ----
  // Handshakes (H) terminate at the gateway. With the gateway off they pass through and complete
  // there with no load on any card; the app never sees them.
  const gwReads = Rd - L - cdnHits;
  const gwOffered = D - cdnHits + H;
  const gwMbps = mbps(gwReads, i.readKB) + mbps(W, i.writeKB);
  const appOffered = gwOffered - L - H; // = gwReads + W
  const appOn = on('app');
  const a = c.app.settings;
  const jobs = appOn ? appOffered * a.jobsPerRequest + W * effectiveJobsPerWrite(s) : 0;

  // ---- Cache ----
  const cache = cacheSizing(s);
  const cacheOn = on('cache');
  const holds = appOn && a.slotHoldsInCache && cacheOn;
  const cacheReads = Dy + (cdnS.origin === 'app' ? S - cdnHits : 0);
  const cacheWrites =
    cacheOn && (c.cache.settings.writeThrough || c.cache.settings.mode === 'store' || holds) ? W : 0;
  const hitRate = cacheOn ? cache.hitRate : 0;
  const cacheHits = cacheReads * hitRate;

  // ---- Queue & workers ----
  const queuedWrites = W * a.writesViaQueueShare; // an off app passes writes through unchanged
  const queueIn = jobs + queuedWrites + RT;
  const workerReads = queueIn * c.workers.settings.readsPerMsg;

  // ---- Data stores ----
  // DB-tier reads: cache misses plus worker reads. primaryReadShare of them must hit the primary
  // (read-your-writes); the rest go to the replicas. Replicas off: all reach the primary (pass-through).
  const dbReads = cacheReads - cacheHits + workerReads;
  const pShare = on('replicas') ? c.primaryDb.settings.primaryReadShare : 0;
  const replicasOffered = dbReads * (1 - pShare);
  const primaryDirectReads = dbReads * pShare;
  // Store mode absorbs writes (the cache is the system of record, e.g. rate-limit counters).
  const storeAbsorbs = cacheOn && c.cache.settings.mode === 'store';
  // Writes reach the primary directly, or via the queue when the workers write them
  // (primaryWriteShare); async jobs may add primaryWritesPerJob each.
  const wk = c.workers.settings;
  const baseWrites = storeAbsorbs ? 0 : holds ? W * a.holdConfirmShare : W;
  const qShare = a.writesViaQueueShare;
  const primaryWrites = baseWrites * (1 - qShare + qShare * wk.primaryWriteShare) + jobs * wk.primaryWritesPerJob;
  const primaryReads = primaryDirectReads + (on('replicas') ? 0 : replicasOffered);
  const objReads = cdnS.origin === 'objectStore' ? S - cdnHits : 0;
  const objWrites = W * a.blobShare;
  const auditOffered = appOn ? W * a.auditPerWrite : 0;
  // analytics, search: events per request + sync index updates per write (app) + async index updates
  // per drained message (workers; an off workers card passes them through at the arrival rate)
  const analyticsFromRequests = appOn ? appOffered * a.eventsPerRequest : 0;
  const analyticsFromWrites = appOn ? W * a.indexWriteShare : 0;
  const analyticsFromWorkers = queueIn * c.workers.settings.indexUpdatesPerMsg;
  const analyticsOffered = analyticsFromRequests + analyticsFromWrites + analyticsFromWorkers;

  // ---- External calls (workers off pass jobs to their targets unchanged) ----
  const calls = Object.fromEntries(CALLABLE_EXTERNALS.map((x) => [x, 0])) as Record<CallableExternalId, number>;
  const cpj = c.workers.settings.callsPerJob;
  const cpr = c.workers.settings.callsPerRealtime;
  for (const x of CALLABLE_EXTERNALS) calls[x] = jobs * (cpj[x] ?? 0) + RT * (cpr[x] ?? 0);
  if (appOn) {
    for (const x of CALLABLE_EXTERNALS) calls[x] += appOffered * (a.syncCalls[x] ?? 0);
    calls.profileApi += L * a.profileCallsPerLogin;
  }
  calls.identity += L;
  if (on('partnerGateway')) calls.partnerApis += calls.partnerGateway;

  // ---- Assemble per-component loads ----
  const offered: Record<ComponentId, [offered: number, reads: number, writes: number]> = {
    clients: [clientDemand, Rd, W],
    edgeNetwork: [clientDemand, 0, 0],
    waitingRoom: [loginsArriving, 0, 0],
    cdn: [S, S, 0],
    rtEdge: [conns, 0, 0],
    gateway: [gwOffered, gwReads, W],
    app: [appOffered, gwReads, W],
    queue: [queueIn, 0, 0],
    workers: [queueIn, 0, 0],
    cache: [cacheReads + cacheWrites, cacheReads, cacheWrites],
    primaryDb: [primaryWrites + primaryReads, primaryReads, primaryWrites],
    replicas: [replicasOffered, replicasOffered, 0],
    objectStore: [objReads + objWrites, objReads, objWrites],
    auditLog: [auditOffered, 0, auditOffered],
    analytics: [analyticsOffered, 0, analyticsOffered],
    observability: [0, 0, 0],
    identity: [calls.identity, 0, 0],
    profileApi: [calls.profileApi, 0, 0],
    partnerGateway: [calls.partnerGateway, 0, 0],
    partnerApis: [calls.partnerApis, 0, 0],
    push: [calls.push, 0, 0],
    smsEmail: [calls.smsEmail, 0, 0],
    payments: [calls.payments, 0, 0],
    llm: [calls.llm, 0, 0],
  };

  // Observability: Σ served × eventsPerRequest × sampling over enabled request-path cards.
  const obs = c.observability.settings;
  let served = 0;
  for (const id of COMPONENT_IDS) {
    if (id === 'clients' || id === 'observability' || id === 'edgeNetwork' || !on(id)) continue;
    if (LOAD_UNITS[id] === 'conns' || LOAD_UNITS[id] === 'users/s') continue;
    served += offered[id][0];
  }
  offered.observability = [served * obs.eventsPerRequest * obs.samplingRate, 0, 0];

  const components = {} as Record<ComponentId, ComponentLoad>;
  for (const id of COMPONENT_IDS) {
    const [off, reads, writes] = offered[id];
    const enabled = on(id);
    const endpoint = isEndpoint(id);
    const countsUnserved = endpoint || id === 'observability';
    const load: ComponentLoad = {
      id,
      enabled,
      endpoint,
      unit: LOAD_UNITS[id],
      offered: off,
      reads,
      writes,
      passThrough: !enabled && !countsUnserved && id !== 'clients' ? off : 0,
      unserved: !enabled && countsUnserved ? off : 0,
      capacity: null,
      demandUtil: null,
      saturatedBy: null,
    };
    applyCapacity(s, load, { cdnMbps, gwMbps, conns, primaryWrites, primaryReads, cache, hitRate, holds });
    components[id] = load;
  }

  return {
    demand: { clientDemand, D, W, Rd, L, S, Dy, conns, RT, H, loginsArriving, admitShare },
    components,
    cache,
    cdnHits,
    cacheReads,
    cacheHits,
    jobs,
    queueIn,
    primaryWrites,
    primaryReads,
    calls,
    holds,
    storeAbsorbs,
  };
}

interface CapacityCtx {
  cdnMbps: number;
  gwMbps: number;
  conns: number;
  primaryWrites: number;
  primaryReads: number;
  cache: CacheSizing;
  hitRate: number;
  holds: boolean;
}

function pickMax(dims: Array<[SaturatedBy, number]>): { util: number; by: SaturatedBy } {
  let best = dims[0]!;
  for (const d of dims) if (d[1] > best[1]) best = d;
  return { util: best[1], by: best[0] };
}

function applyCapacity(s: Scenario, load: ComponentLoad, ctx: CapacityCtx): void {
  const id = load.id;
  const comp = s.components[id];
  const perNode = capacityPerNode(s, id);
  const fleet = perNode === null ? null : comp.nodes * perNode;

  const set = (capacity: number | null, dims: Array<[SaturatedBy, number]>): void => {
    load.capacity = capacity;
    if (!load.enabled || dims.length === 0) return;
    const { util, by } = pickMax(dims);
    load.demandUtil = util;
    load.saturatedBy = util > 0 ? by : null;
  };

  switch (id) {
    case 'clients':
    case 'edgeNetwork':
    case 'objectStore':
    case 'observability':
      set(null, []);
      return;
    case 'waitingRoom': {
      const admit = s.components.waitingRoom.settings.admitRate;
      set(admit, [['throughput', ratio(load.offered, admit)]]);
      return;
    }
    case 'cdn': {
      const bwCap = comp.nodes * s.components.cdn.settings.gbpsPerNode * 1000;
      load.mbps = ctx.cdnMbps;
      load.bwCapMbps = bwCap;
      load.hitRate = load.enabled ? s.components.cdn.settings.edgeHitRate : 0;
      set(fleet, fleet === null ? [] : [['throughput', ratio(load.offered, fleet)], ['bandwidth', ratio(ctx.cdnMbps, bwCap)]]);
      return;
    }
    case 'gateway': {
      const bwCap = comp.nodes * s.components.gateway.settings.gbpsPerNode * 1000;
      load.mbps = ctx.gwMbps;
      load.bwCapMbps = bwCap;
      // R6: gateway bandwidth counts toward utilisation.
      set(fleet, fleet === null ? [] : [['throughput', ratio(load.offered, fleet)], ['bandwidth', ratio(ctx.gwMbps, bwCap)]]);
      return;
    }
    case 'rtEdge': {
      const r = s.components.rtEdge.settings;
      const bw = ctx.conns * r.mbpsPerConn;
      const bwCap = comp.nodes * r.gbpsPerNode * 1000;
      load.mbps = bw;
      load.bwCapMbps = bwCap;
      set(fleet, fleet === null ? [] : [['connections', ratio(load.offered, fleet)], ['bandwidth', ratio(bw, bwCap)]]);
      return;
    }
    case 'workers': {
      const cap = workersFleetCapacity(s);
      set(cap, [['throughput', ratio(load.offered, cap)]]);
      return;
    }
    case 'cache': {
      load.hitRate = ctx.hitRate;
      const dims: Array<[SaturatedBy, number]> = fleet === null ? [] : [['throughput', ratio(load.offered, fleet)]];
      // memory limits in both modes: a hot set that doesn't fit lowers the hit rate
      dims.push(['memory', ratio(ctx.cache.memNeededB, ctx.cache.usableB)]);
      set(fleet, dims);
      return;
    }
    case 'primaryDb': {
      const p = s.components.primaryDb.settings;
      if (perNode === null) {
        set(null, []);
        return;
      }
      const hot = ctx.holds ? 1 : p.hotRowFactor;
      const util =
        ratio(ctx.primaryWrites, (comp.nodes * perNode) / hot) +
        ratio(ctx.primaryReads, comp.nodes * p.readCapacityPerNode);
      set(fleet, [['throughput', util]]);
      return;
    }
    default:
      break;
  }

  if (isExternal(id)) {
    const lim = externalLimit(s, id as CallableExternalId);
    set(lim, [['externalLimit', ratio(load.offered, lim)]]);
    return;
  }
  set(fleet, fleet === null ? [] : [['throughput', ratio(load.offered, fleet)]]);
}
