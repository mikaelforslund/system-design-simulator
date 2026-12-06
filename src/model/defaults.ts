// Default Scenario = Scenario A (spec "Global inputs" defaults) on the Blank component set
// (amendment R14: first load is Blank with Scenario A). Component defaults follow the spec tables.
import { isExternal, type CallableExternalId, type ComponentId, type NodeId, type RequestClass } from './ids';
import type {
  AutoscaleConfig,
  BreakerConfig,
  Bulkheads,
  ComponentConfig,
  Components,
  EdgeConfig,
  EdgeKind,
  EdgeResilience,
  GlobalInputs,
  RetryPolicy,
  Scenario,
  SettingsMap,
  Shedding,
  TrafficConfig,
  UnitPrices,
} from './types';

export const DEFAULT_INPUTS: GlobalInputs = {
  dau: 10_000_000,
  reqPerUser: 10,
  readWriteRatio: 100,
  readKB: 10,
  writeKB: 10,
  peakFactor: 3,
  burstFactor: 1,
  secondsPerDay: 100000,
  retention: { value: 5, unit: 'years' },
  copies: 3,
  cacheHitRate: 0.8,
  targetUtil: 0.6,
  connsPerUser: 0,
};

export function defaultRetry(): RetryPolicy {
  return { max: 0, backoff: false, baseMs: 100, multiplier: 2, jitter: true, maxDelayMs: 10000 };
}

export function defaultBreaker(): BreakerConfig {
  return { enabled: false, errorThreshold: 0.5, windowS: 10, openS: 30, halfOpenS: 5, probeShare: 0.05, minCalls: 20 };
}

/** Timeout for edges into an external system (amendment B2). */
export const EXTERNAL_TIMEOUT_MS = 2000;

/**
 * Resilience defaults (amendment B2): internal edges have no timeout (null), edges to externals 2,000 ms;
 * every edge has retry.max = 0 and the breaker off.
 */
export function defaultResilience(to: NodeId, baseLatencyMs = 0): EdgeResilience {
  const external = to !== 'rejected' && to !== 'delivered' && isExternal(to);
  return { timeoutMs: external ? externalTimeoutMs(baseLatencyMs) : null, retry: defaultRetry(), breaker: defaultBreaker() };
}

/**
 * Default timeout into an external: max(2,000 ms, 6 × its base latency), so slow APIs such as the LLM
 * don't time out at low load (the latency tail reaches 2 × p99 = 6 × base below 70% utilisation).
 */
export const EXTERNAL_TIMEOUT_BASE_MULT = 6;
export function externalTimeoutMs(baseLatencyMs: number): number {
  return Math.max(EXTERNAL_TIMEOUT_MS, EXTERNAL_TIMEOUT_BASE_MULT * baseLatencyMs);
}

/** Base latency of a card (the LLM's depends on tokens per call; workers' on processing time). */
export function baseLatencyOf(c: Components, id: ComponentId): number {
  if (id === 'llm') return (c.llm.settings.latencyPer1kMs * c.llm.settings.tokensPerCall) / 1000;
  if (id === 'workers') return c.workers.settings.processingMs;
  return c[id].baseLatencyMs;
}

export function defaultAutoscale(min: number, max: number): AutoscaleConfig {
  return {
    enabled: false,
    targetUtil: null,
    min,
    max,
    scaleUpDelayS: 120,
    evalEveryS: 10,
    dampening: { enabled: true, sustainS: 60, cooldownS: 300, outAbove: 0.7, inBelow: 0.4 },
  };
}

const shedding = (): Shedding => ({ enabled: false, thresholdUtil: 0.85 });
const bulkheads = (): Bulkheads => ({ enabled: false, threadsPerNode: 200 });

function comp<S>(
  enabled: boolean,
  nodes: number,
  capacityPerNode: number | null,
  baseLatencyMs: number,
  zones: 1 | 3,
  settings: S,
): ComponentConfig<S> {
  return { enabled, nodes, capacityPerNode, baseLatencyMs, zones, settings };
}

/** All 24 components with spec defaults. Enabled set = Blank (clients, gateway, app, primaryDb). */
export function defaultComponents(): Components {
  const s: SettingsMap = {
    clients: { loginShare: 0, retry: defaultRetry() },
    edgeNetwork: { wafBlockRate: 0 },
    cdn: { cacheableShare: 0.3, edgeHitRate: 0.9, origin: 'app', gbpsPerNode: 40 },
    waitingRoom: { admitRate: 200, maxQueue: 500_000 },
    rtEdge: {
      concurrentShare: 0.1,
      msgsPerConnPerSec: 0.02,
      mbpsPerConn: 0.01,
      gbpsPerNode: 10,
      memPerConnKB: 20,
      avgSessionS: 1800,
    },
    gateway: {
      authOn: true,
      authLatencyMs: 3,
      rateLimit: {
        enabled: true,
        perUserLimitPerMin: 600,
        heavyUserShare: 0.01,
        heavyMultiplier: 10,
        activeShare: 0.1,
        globalLimitRps: null,
        globalBurst: null,
      },
      shedding: shedding(),
      gbpsPerNode: 10,
    },
    app: {
      cpuMsPerRequest: 2,
      memPerRequestKB: 256,
      nodeMemGB: 8,
      jobsPerRequest: 0,
      jobsPerWrite: 0,
      writesViaQueueShare: 0,
      indexWriteShare: 0,
      auditPerWrite: 0,
      eventsPerRequest: 0,
      blobShare: 0,
      metadataKB: 1,
      syncCalls: {},
      profileCallsPerLogin: 0,
      slotHoldsInCache: false,
      holdConfirmShare: 0.3,
      shedding: shedding(),
      bulkheads: bulkheads(),
    },
    queue: { maxSize: 1_000_000, retentionH: 168, kafkaMode: false, partitions: 12, msgKB: 1 },
    workers: { processingMs: 5, batchSize: 1, readsPerMsg: 0, primaryWriteShare: 1, primaryWritesPerJob: 0, indexUpdatesPerMsg: 0, callsPerJob: {}, callsPerRealtime: {}, bulkheads: bulkheads() },
    cache: { mode: 'cacheAside', writeThrough: false, nodeMemGB: 64, itemKB: null, items: null, hotShare: 0.2, ttlS: 300 },
    primaryDb: {
      readCapacityPerNode: 5000,
      primaryReadShare: 0,
      storagePerNodeTB: 10,
      poolSize: 100,
      hotRowFactor: 1,
      retention: null,
      failoverDelayS: 30,
    },
    replicas: { replicationLagMs: 50 },
    objectStore: { storageClass: 'standard', retention: null },
    auditLog: { entryKB: 1, retention: { value: 7, unit: 'years' } },
    analytics: { ingestDelayS: 30, eventKB: 0.5, retention: { value: 1, unit: 'years' } },
    observability: { samplingRate: 0.1, eventsPerRequest: 1, eventKB: 0.5 },
    identity: { limitPerSec: 300, baselineLimitPerSec: 300, errorRate: 0, burstS: 1, sessionLengthMin: 30 },
    profileApi: { limitPerSec: 200, baselineLimitPerSec: 200, errorRate: 0, burstS: 1, fieldsPerCall: 10 },
    partnerGateway: { limitPerSec: 500, baselineLimitPerSec: 500, errorRate: 0, burstS: 1, quotaPerClient: 500 },
    partnerApis: { limitPerSec: 100, baselineLimitPerSec: 100, errorRate: 0, burstS: 1, count: 3, mode: 'batch' },
    push: { limitPerSec: 1000, baselineLimitPerSec: 1000, errorRate: 0, burstS: 1, deliveryDelayS: 2, optInShare: 0.6 },
    smsEmail: { limitPerSec: 500, baselineLimitPerSec: 500, errorRate: 0, burstS: 1, deliveryRate: 0.98 },
    payments: { limitPerSec: 280, baselineLimitPerSec: 280, errorRate: 0, burstS: 1, settlementDelayS: 86400 },
    llm: {
      limitPerSec: 50,
      baselineLimitPerSec: 50,
      errorRate: 0,
      burstS: 1,
      tokensPerCall: 1500,
      tokensPerMinute: 2_000_000,
      latencyPer1kMs: 800,
    },
  };

  const c: Components = {
    clients: comp(true, 1, null, 0, 1, s.clients),
    cdn: comp(false, 1, 50_000, 5, 1, s.cdn), // R12: zones = 3 only for gateway, app, cache, replicas, queue, workers, rtEdge
    waitingRoom: comp(false, 1, null, 1, 1, s.waitingRoom),
    rtEdge: comp(false, 1, 50_000, 2, 3, s.rtEdge),
    gateway: comp(true, 1, 10_000, 2, 3, s.gateway),
    app: comp(true, 4, 500, 20, 3, s.app),
    queue: comp(false, 1, 10_000, 2, 3, s.queue),
    workers: comp(false, 1, 200, 5, 3, s.workers),
    cache: comp(false, 1, 100_000, 1, 3, s.cache),
    primaryDb: comp(true, 1, 3000, 10, 1, s.primaryDb),
    replicas: comp(false, 1, 5000, 5, 3, s.replicas),
    objectStore: comp(false, 1, null, 30, 1, s.objectStore),
    auditLog: comp(false, 1, 5000, 5, 1, s.auditLog),
    analytics: comp(false, 1, 20_000, 10, 1, s.analytics),
    observability: comp(false, 1, null, 0, 1, s.observability),
    // Externals: nodes fixed at 1; the limit lives in settings.limitPerSec (capacityPerNode = null).
    edgeNetwork: comp(false, 1, null, 0, 1, s.edgeNetwork),
    identity: comp(false, 1, null, 100, 1, s.identity),
    profileApi: comp(false, 1, null, 80, 1, s.profileApi),
    partnerGateway: comp(false, 1, null, 20, 1, s.partnerGateway),
    partnerApis: comp(false, 1, null, 150, 1, s.partnerApis),
    push: comp(false, 1, null, 50, 1, s.push),
    smsEmail: comp(false, 1, null, 200, 1, s.smsEmail),
    payments: comp(false, 1, null, 80, 1, s.payments),
    llm: comp(false, 1, null, 1200, 1, s.llm),
  };
  // A disabled autoscale object on every scalable card, so the drawer always has one to edit.
  for (const id of AUTOSCALABLE_IDS) c[id].autoscale = defaultAutoscale(1, 1000);
  syncLinkedCapacity(c);
  return c;
}

/** Cards that can be scaled (and autoscaled). Externals and managed services cannot. */
export const AUTOSCALABLE_IDS = [
  'cdn', 'rtEdge', 'gateway', 'app', 'queue', 'workers', 'cache', 'primaryDb', 'replicas', 'auditLog', 'analytics',
] as const satisfies readonly ComponentId[];

/** Linked field (DESIGN §3): app capacity = 1000 ÷ cpuMs. */
export function appCapacityPerNode(cpuMsPerRequest: number): number {
  return 1000 / cpuMsPerRequest;
}

/** Linked field (DESIGN §3): workers capacity = 1000 × batch ÷ processingMs. */
export function workersCapacityPerNode(processingMs: number, batchSize: number): number {
  return (1000 * batchSize) / processingMs;
}

/**
 * cpuMsPerRequest and processingMs/batchSize are the single source of truth for app and workers
 * capacity. This writes the derived value into capacityPerNode so the stored scenario reads
 * consistently; the calc and engine never read the stored value for these two cards.
 */
export function syncLinkedCapacity(c: Components): void {
  c.app.capacityPerNode = appCapacityPerNode(c.app.settings.cpuMsPerRequest);
  c.workers.capacityPerNode = workersCapacityPerNode(c.workers.settings.processingMs, c.workers.settings.batchSize);
}

/** Editing capacity writes back the linked setting (used by the UI). */
export function setLinkedCapacity(c: Components, id: 'app' | 'workers', capacityPerNode: number): void {
  if (id === 'app') c.app.settings.cpuMsPerRequest = 1000 / capacityPerNode;
  else c.workers.settings.processingMs = (1000 * c.workers.settings.batchSize) / capacityPerNode;
  syncLinkedCapacity(c);
}

/** Raising an external limit above the provider baseline needs a justification note. */
export function quotaRaised(c: Components, id: CallableExternalId): boolean {
  const st = c[id].settings;
  return st.limitPerSec > st.baselineLimitPerSec;
}

type EdgeSpec = [id: string, from: NodeId, to: NodeId, kind: EdgeKind, classes: RequestClass[], path: string];

const ALL_CLIENT: RequestClass[] = ['staticRead', 'dynamicRead', 'write', 'login', 'realtime', 'handshake'];
const SESSION: RequestClass[] = ['staticRead', 'dynamicRead', 'write', 'login'];
const RW: RequestClass[] = ['staticRead', 'dynamicRead', 'write'];

/**
 * Edges from the superset SVG (DESIGN §2 edge table) plus: clients→edgeNetwork (R15), the edge
 * network's outputs, clients→gateway (the direct path when CDN, waiting room and RT edge are all
 * off or skipped), and workers→delivered. Paths marked "provisional" are placeholders until the
 * canvas milestone lays them out.
 */
const EDGE_SPECS: EdgeSpec[] = [
  ['clients-edge', 'clients', 'edgeNetwork', 'rw', ALL_CLIENT, 'M504 84H546'],
  ['clients-gw', 'clients', 'gateway', 'rw', SESSION, 'M190 104V224'], // provisional
  ['clients-cdn', 'clients', 'cdn', 'read', ['staticRead'], 'M110 104V148'],
  ['clients-wr', 'clients', 'waitingRoom', 'login', SESSION, 'M272 104V148'],
  ['clients-rt', 'clients', 'rtEdge', 'realtime', ['realtime', 'handshake'], 'M434 104V148'],
  ['edge-cdn', 'edgeNetwork', 'cdn', 'read', ['staticRead'], 'M642 104V112H110V148'], // provisional
  ['edge-wr', 'edgeNetwork', 'waitingRoom', 'login', SESSION, 'M642 104V112H272V148'], // provisional
  ['edge-rt', 'edgeNetwork', 'rtEdge', 'realtime', ['realtime', 'handshake'], 'M642 104V112H434V148'], // provisional
  ['edge-gw', 'edgeNetwork', 'gateway', 'rw', SESSION, 'M642 104V112H520V246H504'], // provisional
  ['cdn-gw', 'cdn', 'gateway', 'read', ['staticRead'], 'M110 194V224'],
  ['wr-gw', 'waitingRoom', 'gateway', 'login', SESSION, 'M272 194V224'],
  ['rt-gw', 'rtEdge', 'gateway', 'realtime', ['handshake'], 'M434 194V224'],
  ['gw-app', 'gateway', 'app', 'rw', RW, 'M110 266V296'],
  ['gw-identity', 'gateway', 'identity', 'login', ['login'], 'M504 246H524V168H546'],
  ['app-queue', 'app', 'queue', 'async', ['job', 'write'], 'M180 320H200'],
  ['queue-workers', 'queue', 'workers', 'async', ['job', 'write', 'realtime'], 'M342 320H362'],
  ['app-cache', 'app', 'cache', 'read', ['staticRead', 'dynamicRead', 'write'], 'M110 342V372'],
  ['app-primary', 'app', 'primaryDb', 'write', ['write'], 'M150 342V358H232V372'],
  ['app-replicas', 'app', 'replicas', 'read', ['staticRead', 'dynamicRead'], 'M170 342V350H404V372'],
  ['workers-primary', 'workers', 'primaryDb', 'write', ['write'], 'M384 342V366H312V372'],
  ['workers-replicas', 'workers', 'replicas', 'read', ['job'], 'M464 342V372'],
  ['primary-replicas', 'primaryDb', 'replicas', 'replication', ['write'], 'M342 396H362'],
  ['workers-profileApi', 'workers', 'profileApi', 'call', ['job', 'realtime'], 'M504 320H536V214H546'],
  ['workers-partnerGateway', 'workers', 'partnerGateway', 'call', ['job', 'realtime'], 'M504 320H536V260H546'],
  ['workers-push', 'workers', 'push', 'call', ['job', 'realtime'], 'M504 320H536V306H546'],
  ['workers-smsEmail', 'workers', 'smsEmail', 'call', ['job', 'realtime'], 'M504 320H536V352H546'],
  ['workers-payments', 'workers', 'payments', 'call', ['job', 'realtime'], 'M504 320H536V398H546'],
  ['workers-llm', 'workers', 'llm', 'call', ['job', 'realtime'], 'M504 320H536V444H546'],
  ['workers-delivered', 'workers', 'delivered', 'realtime', ['realtime'], 'M434 298V290H520'], // provisional
  ['rt-queue', 'rtEdge', 'queue', 'realtime', ['realtime'], 'M504 186H514V284H272V296'],
  ['app-object', 'app', 'objectStore', 'rw', ['staticRead', 'write'], 'M40 330H32V460H38'],
  ['app-audit', 'app', 'auditLog', 'write', ['write'], 'M180 336H192V460H200'],
  ['app-analytics', 'app', 'analytics', 'event', ['staticRead', 'dynamicRead', 'write'], 'M40 338H28V490H434V484'],
  ['workers-analytics', 'workers', 'analytics', 'event', ['job'], 'M504 336H512V460H506'],
  ['app-profileApi', 'app', 'profileApi', 'call', ['dynamicRead', 'write', 'login'], 'M150 298V284H530V208H546'],
  ['app-partnerGateway', 'app', 'partnerGateway', 'call', ['dynamicRead', 'write'], 'M150 298V284H530V254H546'],
  ['app-llm', 'app', 'llm', 'call', ['dynamicRead', 'write'], 'M150 298V284H530V438H546'],
  ['app-identity', 'app', 'identity', 'call', ['dynamicRead', 'write'], 'M150 298V284H530V180H546'],
  ['app-push', 'app', 'push', 'call', ['dynamicRead', 'write'], 'M150 298V284H530V300H546'],
  ['app-smsEmail', 'app', 'smsEmail', 'call', ['dynamicRead', 'write'], 'M150 298V284H530V346H546'],
  ['app-payments', 'app', 'payments', 'call', ['dynamicRead', 'write'], 'M150 298V284H530V392H546'],
  // partnerApis is drawn as a badge inside the partner gateway card; the edge carries no path.
  ['pgw-papis', 'partnerGateway', 'partnerApis', 'call', ['job', 'realtime', 'dynamicRead', 'write'], ''],
];

export function defaultEdges(components: Components = defaultComponents()): EdgeConfig[] {
  return EDGE_SPECS.map(([id, from, to, kind, classes, path]) => ({
    id,
    from,
    to,
    kind,
    classes: [...classes],
    path,
    resilience: defaultResilience(to, to !== 'rejected' && to !== 'delivered' ? baseLatencyOf(components, to) : 0),
  }));
}

export function defaultTraffic(): TrafficConfig {
  return {
    shape: 'flat',
    startTimeS: 0,
    daily: { troughX: 0.3, troughHour: 4, peakHour: 20 },
    spike: { atS: 8 * 3600, rampS: 30, decayS: 3600, repeatEveryS: null },
    ramp: { startAtS: 0, durationS: 7200, fromX: 0.5 },
    custom: {
      points: [
        [0, 1],
        [86400, 1],
      ],
      repeatEveryS: null,
    },
  };
}

export function defaultPrices(): UnitPrices {
  return {
    nodeHour: {
      gateway: 0.2,
      app: 0.1,
      queue: 0.25,
      workers: 0.1,
      cache: 0.35,
      primaryDb: 1.0,
      replicas: 0.8,
      analytics: 0.5,
      rtEdge: 0.3,
    },
    cdnEgressPerGB: 0.02,
    objectStorePerGBMonth: 0.023,
    objectStoreEgressPerGB: 0.09,
    auditPerGBMonth: 0.03,
    smsPerMsg: 0.0075,
    paymentsPerTx: 0.01,
    identityPerLogin: 0.001,
    llmPer1kTokens: 0.002,
  };
}

export function defaultScenario(): Scenario {
  return {
    schemaVersion: 2,
    id: 'default',
    name: 'Custom',
    presetId: 'blank',
    seed: 1,
    inputs: { ...DEFAULT_INPUTS, retention: { ...DEFAULT_INPUTS.retention } },
    components: defaultComponents(),
    edges: defaultEdges(),
    traffic: defaultTraffic(),
    failures: [],
    prices: defaultPrices(),
  };
}

/** Deep copy for safe mutation in presets and tests. */
export function cloneScenario(s: Scenario): Scenario {
  return structuredClone(s);
}
