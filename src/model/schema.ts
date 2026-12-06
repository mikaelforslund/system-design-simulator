// zod validation for imported scenarios (DESIGN §9). The schema is typed against Scenario so the
// two cannot drift apart silently.
import { z } from 'zod';
import { CALLABLE_EXTERNALS, COMPONENT_IDS, PRESET_IDS } from './ids';
import type { ComponentConfig, Scenario, SettingsMap } from './types';
import { isValidRetention } from './units';

const num = z.number().finite();
const nonneg = num.nonnegative();
const share = num.min(0).max(1);
const positive = num.positive();

const retention = z
  .object({ value: nonneg, unit: z.enum(['years', 'days', 'hours']) })
  .refine(isValidRetention, { message: 'retention must be 0 or at least 1 hour' });

const retry = z.object({
  max: z.number().int().min(0).max(5),
  backoff: z.boolean(),
  baseMs: nonneg,
  multiplier: num.min(1),
  jitter: z.boolean(),
  maxDelayMs: nonneg,
});

const breaker = z.object({
  enabled: z.boolean(),
  errorThreshold: share,
  windowS: positive,
  openS: nonneg,
  halfOpenS: nonneg,
  probeShare: share,
  minCalls: nonneg,
});

const shedding = z.object({ enabled: z.boolean(), thresholdUtil: share });
const bulkheads = z.object({ enabled: z.boolean(), threadsPerNode: positive });

const autoscale = z.object({
  enabled: z.boolean(),
  targetUtil: share.nullable(),
  min: z.number().int().min(0),
  max: z.number().int().min(0),
  scaleUpDelayS: nonneg,
  evalEveryS: positive,
  dampening: z.object({
    enabled: z.boolean(),
    sustainS: nonneg,
    cooldownS: nonneg,
    outAbove: share,
    inBelow: share,
  }),
});

const externalBase = { limitPerSec: nonneg, baselineLimitPerSec: nonneg, errorRate: share, burstS: nonneg };
const callMap = z.partialRecord(z.enum(CALLABLE_EXTERNALS), nonneg);

const settings = {
  clients: z.object({ loginShare: share, retry }),
  edgeNetwork: z.object({ wafBlockRate: share }),
  cdn: z.object({
    cacheableShare: share,
    edgeHitRate: share,
    origin: z.enum(['app', 'objectStore']),
    gbpsPerNode: positive,
  }),
  waitingRoom: z.object({ admitRate: nonneg, maxQueue: nonneg }),
  rtEdge: z.object({
    concurrentShare: share,
    msgsPerConnPerSec: nonneg,
    mbpsPerConn: nonneg,
    gbpsPerNode: positive,
    memPerConnKB: nonneg,
    avgSessionS: positive,
  }),
  gateway: z.object({
    authOn: z.boolean(),
    authLatencyMs: nonneg,
    rateLimit: z.object({
      enabled: z.boolean(),
      perUserLimitPerMin: positive.nullable(),
      heavyUserShare: share,
      heavyMultiplier: num.min(1),
      activeShare: share,
      globalLimitRps: positive.nullable(),
      globalBurst: nonneg.nullable(),
    }),
    shedding,
    gbpsPerNode: positive,
  }),
  app: z.object({
    cpuMsPerRequest: positive,
    memPerRequestKB: nonneg,
    nodeMemGB: positive,
    jobsPerRequest: nonneg,
    jobsPerWrite: nonneg,
    writesViaQueueShare: share,
    indexWriteShare: share,
    auditPerWrite: nonneg,
    eventsPerRequest: nonneg,
    blobShare: share,
    metadataKB: nonneg,
    syncCalls: z.partialRecord(z.enum(CALLABLE_EXTERNALS), nonneg),
    profileCallsPerLogin: nonneg,
    fanout: z
      .object({ avgFollowers: nonneg, celebShare: share, celebFollowers: nonneg, hybrid: z.boolean() })
      .optional(),
    slotHoldsInCache: z.boolean(),
    holdConfirmShare: share,
    shedding,
    bulkheads,
  }),
  queue: z.object({
    maxSize: nonneg,
    retentionH: nonneg,
    kafkaMode: z.boolean(),
    partitions: z.number().int().positive(),
    msgKB: nonneg,
  }),
  workers: z.object({
    processingMs: positive,
    batchSize: positive,
    readsPerMsg: nonneg,
    primaryWriteShare: share,
    primaryWritesPerJob: nonneg,
    indexUpdatesPerMsg: nonneg,
    callsPerJob: callMap,
    callsPerRealtime: callMap,
    bulkheads,
  }),
  cache: z.object({
    mode: z.enum(['cacheAside', 'store']),
    writeThrough: z.boolean(),
    nodeMemGB: positive,
    itemKB: positive.nullable(),
    items: nonneg.nullable(),
    hotShare: share,
    ttlS: nonneg,
  }),
  primaryDb: z.object({
    readCapacityPerNode: positive,
    primaryReadShare: share,
    storagePerNodeTB: positive,
    poolSize: nonneg,
    hotRowFactor: num.min(1),
    retention: retention.nullable(),
    failoverDelayS: nonneg,
  }),
  replicas: z.object({ replicationLagMs: nonneg }),
  objectStore: z.object({ storageClass: z.enum(['standard', 'infrequent']), retention: retention.nullable() }),
  auditLog: z.object({ entryKB: nonneg, retention }),
  analytics: z.object({ ingestDelayS: nonneg, eventKB: nonneg, retention }),
  observability: z.object({ samplingRate: share, eventsPerRequest: nonneg, eventKB: nonneg }),
  identity: z.object({ ...externalBase, sessionLengthMin: nonneg }),
  profileApi: z.object({ ...externalBase, fieldsPerCall: nonneg }),
  partnerGateway: z.object({ ...externalBase, quotaPerClient: nonneg }),
  partnerApis: z.object({ ...externalBase, count: z.number().int().min(0), mode: z.enum(['batch', 'realtime']) }),
  push: z.object({ ...externalBase, deliveryDelayS: nonneg, optInShare: share }),
  smsEmail: z.object({ ...externalBase, deliveryRate: share }),
  payments: z.object({ ...externalBase, settlementDelayS: nonneg }),
  llm: z.object({
    ...externalBase,
    tokensPerCall: positive,
    tokensPerMinute: nonneg,
    latencyPer1kMs: nonneg,
  }),
} satisfies { [K in keyof SettingsMap]: z.ZodType<SettingsMap[K]> };

function component<S>(s: z.ZodType<S>): z.ZodType<ComponentConfig<S>> {
  return z.object({
    enabled: z.boolean(),
    nodes: z.number().int().min(0),
    capacityPerNode: positive.nullable(),
    baseLatencyMs: nonneg,
    zones: z.union([z.literal(1), z.literal(3)]),
    settings: s,
    autoscale: autoscale.optional(),
    note: z.string().optional(),
  }) as z.ZodType<ComponentConfig<S>>;
}

const components = z.object(
  Object.fromEntries(COMPONENT_IDS.map((id) => [id, component(settings[id] as z.ZodType<unknown>)])) as {
    [K in keyof SettingsMap]: z.ZodType<ComponentConfig<SettingsMap[K]>>;
  },
);

const nodeId = z.enum([...COMPONENT_IDS, 'rejected', 'delivered']);

const edge = z.object({
  id: z.string(),
  from: nodeId,
  to: nodeId,
  kind: z.enum(['read', 'write', 'rw', 'async', 'login', 'realtime', 'call', 'replication', 'event']),
  classes: z.array(z.enum(['staticRead', 'dynamicRead', 'write', 'login', 'job', 'realtime', 'handshake'])),
  path: z.string(),
  resilience: z.object({ timeoutMs: positive.nullable(), retry, breaker }).optional(),
});

const traffic = z.object({
  shape: z.enum(['flat', 'daily', 'spike', 'ramp', 'custom']),
  startTimeS: nonneg,
  daily: z.object({ troughX: nonneg, troughHour: num.min(0).max(24), peakHour: num.min(0).max(24) }),
  spike: z.object({ atS: nonneg, rampS: nonneg, decayS: nonneg, repeatEveryS: positive.nullable() }),
  ramp: z.object({ startAtS: nonneg, durationS: positive, fromX: nonneg }),
  custom: z.object({ points: z.array(z.tuple([nonneg, nonneg])), repeatEveryS: positive.nullable() }),
});

const failure = z.object({
  id: z.string(),
  atS: nonneg,
  componentId: z.enum(COMPONENT_IDS),
  kind: z.enum(['killNode', 'killZone', 'slowDependency', 'cacheFlush', 'retryStorm']),
  durationS: nonneg.nullable(),
  manual: z.boolean().optional(),
});

const prices = z.object({
  nodeHour: z.partialRecord(z.enum(COMPONENT_IDS), nonneg),
  cdnEgressPerGB: nonneg,
  objectStorePerGBMonth: nonneg,
  objectStoreEgressPerGB: nonneg,
  auditPerGBMonth: nonneg,
  smsPerMsg: nonneg,
  paymentsPerTx: nonneg,
  identityPerLogin: nonneg,
  llmPer1kTokens: nonneg,
});

const inputs = z.object({
  dau: num.min(1000).max(1e9),
  reqPerUser: num.min(0).max(1000),
  readWriteRatio: num.min(1).max(10000),
  readKB: num.min(0.01).max(10000),
  writeKB: num.min(0.01).max(100000),
  peakFactor: num.min(1).max(20),
  burstFactor: num.min(1).max(5),
  secondsPerDay: z.union([z.literal(100000), z.literal(86400)]),
  retention,
  copies: z.number().int().min(1).max(5),
  cacheHitRate: num.min(0).max(0.99),
  targetUtil: num.min(0.3).max(0.9),
  connsPerUser: num.min(0).max(3),
});

export const scenarioSchema: z.ZodType<Scenario> = z.object({
  schemaVersion: z.literal(2),
  id: z.string(),
  name: z.string(),
  presetId: z.enum(PRESET_IDS).nullable(),
  seed: num,
  inputs,
  components,
  edges: z.array(edge),
  traffic,
  failures: z.array(failure),
  prices,
  challengeId: z.string().optional(),
});

/** The JSON export envelope (DESIGN §9). */
export const exportFileSchema = z.object({
  schemaVersion: z.number().int(),
  scenario: z.unknown(),
});

export type ValidationResult = { ok: true; scenario: Scenario } | { ok: false; errors: string[] };

export function validateScenario(raw: unknown): ValidationResult {
  const r = scenarioSchema.safeParse(raw);
  if (r.success) return { ok: true, scenario: r.data };
  return { ok: false, errors: r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) };
}
