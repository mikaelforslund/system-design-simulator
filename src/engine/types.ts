// Snapshot types sent from the engine to the UI (DESIGN §2 "SimState ... snapshot").
import type { ComponentId, EdgeId, RejectReason } from '../model/ids';

export type Health = 'off' | 'idle' | 'green' | 'amber' | 'red';
export type SaturatedBy = 'throughput' | 'memory' | 'connections' | 'bandwidth' | 'externalLimit' | 'pool';
export type Badge = 'throttled' | 'scaling' | 'flapping' | 'shedding' | 'failover' | 'killed' | 'slow';
export type BreakerStateName = 'closed' | 'open' | 'halfOpen';

export interface ComponentMetrics {
  enabled: boolean;
  passThroughRps: number;
  /** offered (arriving) rate */
  inRps: number;
  outRps: number;
  servedRps: number;
  readRps: number;
  writeRps: number;
  /** served ÷ capacity */
  util: number;
  /** offered ÷ capacity (max over limiting dimensions) */
  demandUtil: number;
  saturatedBy: SaturatedBy | null;
  memGB: number;
  memCapGB: number;
  storageGB: number;
  mbpsIn: number;
  mbpsOut: number;
  p50: number;
  p99: number;
  droppedRps: number;
  rejectedByReason: Record<RejectReason, number>;
  queueDepth?: number;
  oldestAgeS?: number;
  fillPct?: number;
  waitS?: number;
  hitRate?: number;
  connections?: number;
  poolFill?: Record<string, number>;
  nodes: number;
  nodesPending: number;
  nodesRecommended: number;
  recommendedDriver?: string;
  health: Health;
  badges: Badge[];
  /** served high / low priority after shedding */
  servedByPriority?: { high: number; low: number };
  /** workers behind a queue: the queue's backlog they are draining */
  backlog?: number;
  /** cache: share of the hot set that fits in memory, the hit rate if it all fit, memory needed (GB) */
  memFit?: number;
  baseHitRate?: number;
  memNeededGB?: number;
  /** externals: calls/s wanted by every caller (demand) */
  wantedRps?: number;
  /** externals: the effective limit (calls/s) */
  limitRps?: number;
  /** analytics, search: events/s by source */
  analyticsBySource?: { requests: number; indexWrites: number; workers: number };
  /** offered (before shedding) high / low priority, and the share of high priority served — shedding banner */
  offeredByPriority?: { high: number; low: number };
  highSuccess?: number;
  bucketFill?: number;
}

export interface EdgeMetrics {
  rate: number;
  /** calls/s the caller wanted; above `rate` when a limit or a pull-based drain caps the edge */
  wanted?: number;
  attempts: number;
  amplification: number;
  timedOutRps: number;
  breaker?: BreakerStateName;
}

export interface Bottleneck {
  id: ComponentId;
  saturatedBy: SaturatedBy | null;
  demandUtil: number;
  /** true when nothing is saturated yet and this is only the highest card above 0.9 */
  warning: boolean;
  fixes: [string, string];
  /** queue bottleneck: messages waiting, and what limits the drain */
  backlog?: number;
  drainLimiter?: ComponentId | 'pool' | null;
}

export interface SimSnapshot {
  t: number;
  tickCount: number;
  status: 'stopped' | 'running' | 'paused';
  actualSpeed: number;
  components: Record<ComponentId, ComponentMetrics>;
  edges: Record<EdgeId, EdgeMetrics>;
  rejectedEdges: Partial<Record<ComponentId, number>>;
  /** cumulative rejected counts by reason (component level, what the Rejected sink shows) */
  rejectedTotals: Record<RejectReason, number>;
  /** current rejected rate by reason (component level) */
  rejectedRps: Record<RejectReason, number>;
  headlineLive: {
    throughputRps: number;
    successRate: number;
    successRateCum: number;
    pending: number;
    p50: number;
    p99: number;
  };
  /** request-level unit accounting behind the success rate */
  units: {
    servedRps: number;
    rejectedRps: number;
    servedTotal: number;
    rejectedTotal: number;
    rejectedTotalByReason: Record<RejectReason, number>;
  };
  bottleneck: Bottleneck | null;
  intervalMax: { demandUtil: Record<ComponentId, number>; p99: number; dropsRps: number };
}

export type EngineEventKind =
  | 'failure'
  | 'restore'
  | 'breaker'
  | 'autoscale'
  | 'failover'
  | 'flapping'
  | 'queueFull'
  | 'info';

export interface EngineEvent {
  t: number;
  kind: EngineEventKind;
  componentId?: ComponentId;
  edgeId?: EdgeId;
  message: string;
}
