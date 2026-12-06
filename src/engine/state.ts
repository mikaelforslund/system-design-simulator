// Simulation state as struct-of-arrays, indexed by component (COMPONENT_IDS order) and reason
// (REJECT_REASONS order). Nothing here allocates per tick.
import {
  COMPONENT_IDS,
  REJECT_REASONS,
  SUCCESS_RATE_EXEMPT,
  type ComponentId,
  type EdgeId,
  type RejectReason,
} from '../model/ids';
import type { Scenario } from '../model/types';
import type { Compiled } from './compile';
import { CohortFifo } from './fifo';
import { Autoscaler } from './resilience/autoscale';
import { Breaker } from './resilience/breaker';
import { makePoolResult } from './resilience/bulkhead';
import type { ShedResult } from './resilience/shedding';
import { TokenBucket } from './resilience/rateLimit';
import { RetryRing } from './resilience/retry';
import { StoreAccumulator } from './storage';
import type { EngineEvent, SaturatedBy } from './types';

export const N = COMPONENT_IDS.length;
export const NR = REJECT_REASONS.length;
export const IDX = Object.fromEntries(COMPONENT_IDS.map((id, i) => [id, i])) as Record<ComponentId, number>;
export const RIDX = Object.fromEntries(REJECT_REASONS.map((r, i) => [r, i])) as Record<RejectReason, number>;
/** drainLimiter value: the workers' thread pool limits the queue's drain */
export const DRAIN_BY_POOL = -2;
export const SAT: readonly SaturatedBy[] = ['throughput', 'memory', 'connections', 'bandwidth', 'externalLimit', 'pool'];
export const SAT_IDX = Object.fromEntries(SAT.map((x, i) => [x, i])) as Record<SaturatedBy, number>;
export const EXEMPT = new Uint8Array(N);
for (const id of SUCCESS_RATE_EXEMPT) EXEMPT[IDX[id]] = 1;

/** Rejections below this rate are clamped to zero, so "zero drops" is exact (DESIGN §4). */
export const EPS_REJECT = 1e-6;

/** Per call-edge state that survives recompiles (R8), keyed by edge id. */
export class CallEdgeState {
  readonly breaker = new Breaker();
  readonly retry = new RetryRing();
  fEwma = 0;
  prevAmp = 1;
  lastF = 0;
  /** retry budget tokens (backoff on) */
  winNew = 0;
  /** retries dropped by the budget this tick (rate) */
  budgetDropped = 0;
  // per tick
  base = 0;
  /** calls wanted this tick (demand), before a pull-based drain or the caller's pool caps them */
  wanted = 0;
  pass = 0;
  attempts = 0;
  fastFail = 0;
  finalFail = 0;
  timedOut = 0;
  successes = 0;
  unitsPerCall = 1;
  gate = 1;
  reset(): void {
    this.breaker.reset();
    this.retry.reset();
    this.fEwma = 0;
    this.prevAmp = 1;
    this.lastF = 0;
    this.winNew = this.budgetDropped = 0;
    this.base = this.wanted = this.pass = this.attempts = this.fastFail = this.finalFail = this.timedOut = this.successes = 0;
  }
}

export const APP_CALL_COUNT = 7; // app → profileApi, partnerGateway, llm, identity, push, smsEmail, payments
export const WORKER_CALL_COUNT = 6;
/** Retry budget (backoff on): retries ≤ this share of new calls over the breaker window. */
export const RETRY_BUDGET = 0.2;

export const STORE_IDX = ['primaryDb', 'objectStore', 'auditLog', 'analytics'] as const;

export class SimState {
  t = 0;
  tick = 0;
  // ---- per component, per tick ----
  readonly inRps = new Float64Array(N);
  readonly served = new Float64Array(N);
  readonly out = new Float64Array(N);
  readonly reads = new Float64Array(N);
  readonly writes = new Float64Array(N);
  readonly pass = new Float64Array(N);
  readonly unserved = new Float64Array(N);
  readonly cap = new Float64Array(N);
  readonly util = new Float64Array(N);
  readonly demandUtil = new Float64Array(N);
  readonly satBy = new Int8Array(N).fill(-1);
  readonly p50 = new Float64Array(N);
  readonly p99 = new Float64Array(N);
  readonly memGB = new Float64Array(N);
  readonly memCapGB = new Float64Array(N);
  readonly mbpsIn = new Float64Array(N);
  readonly mbpsOut = new Float64Array(N);
  readonly hitRate = new Float64Array(N);
  readonly conns = new Float64Array(N);
  readonly rej = new Float64Array(N * NR);
  readonly rejOwn = new Float64Array(N);
  readonly throttled = new Uint8Array(N);
  readonly shedding = new Uint8Array(N);
  readonly servedHigh = new Float64Array(N);
  readonly servedLow = new Float64Array(N);
  readonly poolExhausted = new Uint8Array(N);
  // ---- per component, persistent ----
  readonly rejTotal = new Float64Array(N * NR);
  readonly nodesActive = new Float64Array(N);
  readonly killed = new Float64Array(N);
  readonly slowUntil = new Float64Array(N).fill(-1);
  readonly residency = new Float64Array(N).fill(1);
  readonly residencySince = new Float64Array(N).fill(-1);
  failoverUntil = -1;
  retryStormUntil = -1;
  readonly autoscalers: Array<Autoscaler | null> = new Array<Autoscaler | null>(N).fill(null);
  readonly buckets: TokenBucket[] = Array.from({ length: N }, () => new TokenBucket(0, 0));
  readonly gatewayGlobal = new TokenBucket(0, 0);
  readonly queue = new CohortFifo();
  readonly wr = new CohortFifo();
  readonly clientRetry = new RetryRing();
  readonly edges = new Map<EdgeId, CallEdgeState>();
  stores: Record<(typeof STORE_IDX)[number], StoreAccumulator>;
  readonly storageB = new Float64Array(N);
  // ---- request-level units (success rate) ----
  uServed = 0;
  readonly uRej = new Float64Array(NR);
  uServedTotal = 0;
  readonly uRejTotal = new Float64Array(NR);
  fClient = 0;
  lastClientBase = 0;
  successRate = 1;
  // ---- interval maxima (reset when a snapshot is taken) ----
  readonly maxDemandUtil = new Float64Array(N);
  maxP99 = 0;
  maxDrops = 0;
  // ---- headline live ----
  pathP50 = 0;
  pathP99 = 0;
  throughput = 0;
  edgeRate: Float64Array;
  readonly events: EngineEvent[] = [];
  /** previous configured node counts, to detect edits (autoscale reset) */
  readonly cfgNodes = new Float64Array(N);
  // ---- per-stage scratch (kept here so two engines never share buffers) ----
  readonly appPool = makePoolResult(APP_CALL_COUNT);
  readonly appDeps = new Float64Array(APP_CALL_COUNT);
  readonly appDemandCalls = new Float64Array(APP_CALL_COUNT);
  readonly appCallsPerReq = new Float64Array(APP_CALL_COUNT);
  readonly appShed: ShedResult = { high: 0, low: 0, shed: 0 };
  /** what bounds the queue's drain rate: workers or an external (index), −1 none */
  drainLimiter = -1;
  /** cache: memFit, the hit rate if the hot set fit, and the hot-set memory needed (GB) */
  cacheMemFit = 1;
  cacheBaseHit = 1;
  memNeedGB = 0;
  /** externals: calls/s wanted by all callers (demand), whether or not they were sent */
  readonly wantedRps = new Float64Array(N);
  readonly gwShed: ShedResult = { high: 0, low: 0, shed: 0 };
  readonly workerPool = makePoolResult(WORKER_CALL_COUNT);
  readonly workerDeps = new Float64Array(WORKER_CALL_COUNT);
  /** offered (before shedding) high / low priority per card, for the shedding banner */
  readonly offeredHigh = new Float64Array(N);
  readonly offeredLow = new Float64Array(N);

  constructor(edgeCount: number, retentionS: Record<(typeof STORE_IDX)[number], number>) {
    this.edgeRate = new Float64Array(edgeCount);
    this.stores = {
      primaryDb: new StoreAccumulator(retentionS.primaryDb),
      objectStore: new StoreAccumulator(retentionS.objectStore),
      auditLog: new StoreAccumulator(retentionS.auditLog),
      analytics: new StoreAccumulator(retentionS.analytics),
    };
  }

  edge(id: EdgeId): CallEdgeState {
    let e = this.edges.get(id);
    if (!e) {
      e = new CallEdgeState();
      this.edges.set(id, e);
    }
    return e;
  }

  log(ev: EngineEvent): void {
    this.events.push(ev);
    if (this.events.length > 2000) this.events.splice(0, this.events.length - 2000);
  }
}

/** Per-tick flows between stages (rates per second). One instance, reused every tick. */
export class Flow {
  m = 0;
  clientBase = 0;
  D0 = 0;
  conns0 = 0;
  RT0 = 0;
  H0 = 0;
  clientDemand = 0;
  keep = 1;
  D1 = 0;
  RT1 = 0;
  H1 = 0;
  conns1 = 0;
  loginsArriving = 0;
  D = 0;
  W = 0;
  Rd = 0;
  L = 0;
  S = 0;
  Dy = 0;
  cdnHits = 0;
  cdnMisses = 0;
  RT = 0;
  H = 0;
  conns = 0;
  gwS = 0;
  gwD = 0;
  gwW = 0;
  gwL = 0;
  gwH = 0;
  appS = 0;
  appD = 0;
  appW = 0;
  appServed = 0;
  jobs = 0;
  audit = 0;
  events = 0;
  holds = false;
  cacheHits = 0;
  cacheMisses = 0;
  objReads = 0;
  blobWrites = 0;
  writesOut = 0;
  writesDirect = 0;
  qW = 0;
  qJ = 0;
  qR = 0;
  wW = 0;
  wJ = 0;
  wR = 0;
  workerWrites = 0;
  /** primary writes from async jobs (primaryWritesPerJob) */
  jobPrimaryWrites = 0;
  /** analytics events: sync index updates per write (app) and async per drained message (workers) */
  indexWrites = 0;
  workerIndex = 0;
  /** reads sent straight to the primary (primaryReadShare): total, from the app, from workers */
  primaryDirectReads = 0;
  appPrimaryReads = 0;
  workerPrimaryReads = 0;
  workerReads = 0;
  jobsServed = 0;
  rtServed = 0;
  replicaPass = 0;
  replicaUnitPass = 0;
  primaryWrites = 0;
  primaryReads = 0;
  drainRate = 0;
  private static numericKeys: string[] | null = null;
  reset(): void {
    const self = this as unknown as Record<string, number>;
    Flow.numericKeys ??= Object.keys(this).filter((k) => typeof self[k] === 'number');
    const keys = Flow.numericKeys;
    for (let i = 0; i < keys.length; i++) self[keys[i]!] = 0;
    this.keep = 1;
    this.holds = false;
  }
}

export interface Sim {
  s: Scenario;
  c: Compiled;
  st: SimState;
  f: Flow;
  dt: number;
}

/** Record a rejection on a card (and on the request-level units unless exempt). */
export function reject(sim: Sim, comp: number, reason: number, rate: number, units: number, own: boolean): void {
  if (!(rate > 0) && !(units > 0)) return;
  const st = sim.st;
  if (rate > 0) {
    st.rej[comp * NR + reason]! += rate;
    if (own) st.rejOwn[comp]! += rate;
  }
  if (units > 0 && !EXEMPT[comp]) st.uRej[reason]! += units;
}

/** A unit already counted as served fails later (side call, audit): move it to rejected. */
export function failUnits(sim: Sim, units: number, reason: number): void {
  if (!(units > 0)) return;
  sim.st.uServed -= units;
  sim.st.uRej[reason]! += units;
}

export function serveUnits(sim: Sim, units: number): void {
  if (units > 0) sim.st.uServed += units;
}
