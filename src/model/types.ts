// Scenario data model (DESIGN §2 with amendments B2, B5, B6).
import type { CallableExternalId, ComponentId, EdgeId, ExternalId, NodeId, PresetId, RequestClass } from './ids';

/** Retention with a unit switch (amendment B5). Fractional values allowed; minimum 1 h unless 0. */
export type RetentionUnit = 'years' | 'days' | 'hours';
export interface Retention {
  value: number;
  unit: RetentionUnit;
}

export interface GlobalInputs {
  dau: number;
  reqPerUser: number;
  readWriteRatio: number;
  /** KB = 1000 B */
  readKB: number;
  writeKB: number;
  peakFactor: number;
  burstFactor: number;
  secondsPerDay: 100000 | 86400;
  /** Global retention; per-store retention may override it. 0 = data expires immediately. */
  retention: Retention;
  copies: number;
  /** 0..0.99 */
  cacheHitRate: number;
  /** 0.3..0.9 */
  targetUtil: number;
  /** 0..3 */
  connsPerUser: number;
}

export interface AutoscaleDampening {
  enabled: boolean;
  sustainS: number;
  cooldownS: number;
  outAbove: number;
  inBelow: number;
}
export interface AutoscaleConfig {
  enabled: boolean;
  /** null = use the global target utilisation */
  targetUtil: number | null;
  min: number;
  max: number;
  scaleUpDelayS: number;
  evalEveryS: number;
  dampening: AutoscaleDampening;
}

export interface Shedding {
  enabled: boolean;
  thresholdUtil: number;
}
export interface Bulkheads {
  enabled: boolean;
  threadsPerNode: number;
}

export interface ComponentConfig<S> {
  enabled: boolean;
  nodes: number;
  /**
   * null = unlimited (or, for externals, the limit lives in settings.limitPerSec).
   * For app and workers this is DERIVED (linked fields): app = 1000 ÷ cpuMsPerRequest,
   * workers = 1000 × batchSize ÷ processingMs. Use calc `capacityPerNode()`; the stored value is
   * kept in sync for display only (see `syncLinkedCapacity`).
   */
  capacityPerNode: number | null;
  baseLatencyMs: number;
  zones: 1 | 3;
  settings: S;
  autoscale?: AutoscaleConfig;
  /** quota-raise justification, required when an external limit is raised */
  note?: string;
}

export interface RetryPolicy {
  /** 0..5 */
  max: number;
  backoff: boolean;
  baseMs: number;
  multiplier: number;
  jitter: boolean;
  maxDelayMs: number;
}

export interface BreakerConfig {
  enabled: boolean;
  errorThreshold: number;
  windowS: number;
  openS: number;
  halfOpenS: number;
  probeShare: number;
  minCalls: number;
}

/** Externals: nodes fixed at 1; raising the quota requires a note. */
export interface ExternalBase {
  limitPerSec: number;
  /** The provider's default limit. Raising limitPerSec above it requires a note on the card. */
  baselineLimitPerSec: number;
  errorRate: number;
  burstS: number;
}

/** Per-user and global rate limiting at the gateway, with an explicit switch (amendment B6). */
export interface GatewayRateLimit {
  enabled: boolean;
  perUserLimitPerMin: number | null;
  heavyUserShare: number;
  heavyMultiplier: number;
  activeShare: number;
  globalLimitRps: number | null;
  /** null = same as globalLimitRps */
  globalBurst: number | null;
}

export interface Fanout {
  avgFollowers: number;
  celebShare: number;
  celebFollowers: number;
  hybrid: boolean;
}

/** App services can call any callable external synchronously (partner APIs via the partner gateway). */
export type SyncCallTarget = CallableExternalId;

export interface SettingsMap {
  clients: { loginShare: number; retry: RetryPolicy };
  edgeNetwork: { wafBlockRate: number };
  cdn: { cacheableShare: number; edgeHitRate: number; origin: 'app' | 'objectStore'; gbpsPerNode: number };
  waitingRoom: { admitRate: number; maxQueue: number };
  rtEdge: {
    concurrentShare: number;
    msgsPerConnPerSec: number;
    mbpsPerConn: number;
    gbpsPerNode: number;
    memPerConnKB: number;
    avgSessionS: number;
  };
  gateway: {
    authOn: boolean;
    authLatencyMs: number;
    rateLimit: GatewayRateLimit;
    shedding: Shedding;
    gbpsPerNode: number;
  };
  app: {
    cpuMsPerRequest: number;
    memPerRequestKB: number;
    nodeMemGB: number;
    jobsPerRequest: number;
    jobsPerWrite: number;
    /** share of writes (0–1) sent app → queue → workers → primary, acknowledged at enqueue; the rest go straight to the primary */
    writesViaQueueShare: number;
    /** share (0–1) of writes that send a synchronous search-index update to analytics */
    indexWriteShare: number;
    auditPerWrite: number;
    eventsPerRequest: number;
    blobShare: number;
    metadataKB: number;
    syncCalls: Partial<Record<SyncCallTarget, number>>;
    profileCallsPerLogin: number;
    fanout?: Fanout;
    slotHoldsInCache: boolean;
    holdConfirmShare: number;
    shedding: Shedding;
    bulkheads: Bulkheads;
  };
  queue: { maxSize: number; retentionH: number; kafkaMode: boolean; partitions: number; msgKB: number };
  workers: {
    processingMs: number;
    batchSize: number;
    readsPerMsg: number;
    /** share (0–1) of queued writes the workers write to the primary; the rest need no primary write */
    primaryWriteShare: number;
    /** primary writes per async job message (default 0) */
    primaryWritesPerJob: number;
    /** events sent to analytics, search per drained message (async indexing) */
    indexUpdatesPerMsg: number;
    callsPerJob: Partial<Record<CallableExternalId, number>>;
    callsPerRealtime: Partial<Record<CallableExternalId, number>>;
    bulkheads: Bulkheads;
  };
  cache: {
    mode: 'cacheAside' | 'store';
    writeThrough: boolean;
    nodeMemGB: number;
    /** null = readKB */
    itemKB: number | null;
    /** null = avg reads/s × secondsPerDay */
    items: number | null;
    hotShare: number;
    ttlS: number;
  };
  primaryDb: {
    readCapacityPerNode: number;
    /** share (0–1) of DB-tier reads that must go to the primary (read-your-writes); replicas off = all */
    primaryReadShare: number;
    storagePerNodeTB: number;
    poolSize: number;
    hotRowFactor: number;
    /** null = global retention */
    retention: Retention | null;
    failoverDelayS: number;
  };
  replicas: { replicationLagMs: number };
  objectStore: { storageClass: 'standard' | 'infrequent'; retention: Retention | null };
  auditLog: { entryKB: number; retention: Retention };
  analytics: { ingestDelayS: number; eventKB: number; retention: Retention };
  observability: { samplingRate: number; eventsPerRequest: number; eventKB: number };
  identity: ExternalBase & { sessionLengthMin: number };
  profileApi: ExternalBase & { fieldsPerCall: number };
  partnerGateway: ExternalBase & { quotaPerClient: number };
  /** Effective limit = count × limitPerSec (limitPerSec is per partner API). */
  partnerApis: ExternalBase & { count: number; mode: 'batch' | 'realtime' };
  push: ExternalBase & { deliveryDelayS: number; optInShare: number };
  /** Cost per message lives in prices.smsPerMsg (single source). */
  smsEmail: ExternalBase & { deliveryRate: number };
  payments: ExternalBase & { settlementDelayS: number };
  /** Cost per 1K tokens lives in prices.llmPer1kTokens (single source). */
  llm: ExternalBase & { tokensPerCall: number; tokensPerMinute: number; latencyPer1kMs: number };
}

export type Components = { [K in ComponentId]: ComponentConfig<SettingsMap[K]> };

export type EdgeKind = 'read' | 'write' | 'rw' | 'async' | 'login' | 'realtime' | 'call' | 'replication' | 'event';

export interface EdgeResilience {
  /** null = no timeout and no latency cap (amendment B2: internal edges) */
  timeoutMs: number | null;
  retry: RetryPolicy;
  breaker: BreakerConfig;
}

export interface EdgeConfig {
  id: EdgeId;
  from: NodeId;
  to: NodeId;
  kind: EdgeKind;
  /** Request classes that can travel this edge (hop → edge lookup for the engine and canvas). */
  classes: RequestClass[];
  /** SVG path in superset-architecture.svg coordinates */
  path: string;
  resilience?: EdgeResilience;
}

export type ShapeKind = 'flat' | 'daily' | 'spike' | 'ramp' | 'custom';
export interface TrafficConfig {
  shape: ShapeKind;
  startTimeS: number;
  daily: { troughX: number; troughHour: number; peakHour: number };
  spike: { atS: number; rampS: number; decayS: number; repeatEveryS: number | null };
  ramp: { startAtS: number; durationS: number; fromX: number };
  custom: { points: Array<[number, number]>; repeatEveryS: number | null };
}

export type FailureKind = 'killNode' | 'killZone' | 'slowDependency' | 'cacheFlush' | 'retryStorm';
export interface FailureEvent {
  id: string;
  atS: number;
  componentId: ComponentId;
  kind: FailureKind;
  durationS: number | null;
  /** true for injections made from the UI while running (cleared by Stop, R9) */
  manual?: boolean;
}

export interface UnitPrices {
  /** $ per node-hour */
  nodeHour: Partial<Record<ComponentId, number>>;
  cdnEgressPerGB: number;
  objectStorePerGBMonth: number;
  objectStoreEgressPerGB: number;
  auditPerGBMonth: number;
  smsPerMsg: number;
  paymentsPerTx: number;
  identityPerLogin: number;
  llmPer1kTokens: number;
}

export interface Scenario {
  schemaVersion: 2;
  id: string;
  name: string;
  presetId: PresetId | null;
  seed: number;
  inputs: GlobalInputs;
  components: Components;
  edges: EdgeConfig[];
  traffic: TrafficConfig;
  failures: FailureEvent[];
  prices: UnitPrices;
  challengeId?: string;
}

export type { CallableExternalId, ComponentId, EdgeId, ExternalId, NodeId, PresetId, RequestClass };
