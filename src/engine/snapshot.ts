// Build the UI snapshot from the struct-of-arrays state (only when asked, ≤ 30 Hz).
import { AUTOSCALABLE_IDS } from '../model/defaults';
import { COMPONENT_IDS, isExternal, REJECT_REASONS, type ComponentId, type RejectReason } from '../model/ids';
import { APP_TARGETS } from './stages/app';
import { findBottleneck, health, liveRecommendation } from './measure';
import { EXEMPT, IDX, NR, RIDX, SAT, type Sim } from './state';
import type { Badge, ComponentMetrics, EdgeMetrics, SimSnapshot } from './types';

const scalable = new Set<ComponentId>(AUTOSCALABLE_IDS);

function reasons(arr: Float64Array, offset: number): Record<RejectReason, number> {
  const out = {} as Record<RejectReason, number>;
  for (let r = 0; r < NR; r++) out[REJECT_REASONS[r]!] = arr[offset + r]!;
  return out;
}

export function buildSnapshot(sim: Sim, status: SimSnapshot['status'], actualSpeed: number, resetInterval = true): SimSnapshot {
  const { c, st, s, f } = sim;
  const components = {} as Record<ComponentId, ComponentMetrics>;
  const rejectedEdges: Partial<Record<ComponentId, number>> = {};
  const rejectedRps = {} as Record<RejectReason, number>;
  const rejectedTotals = {} as Record<RejectReason, number>;
  for (const r of REJECT_REASONS) {
    rejectedRps[r] = 0;
    rejectedTotals[r] = 0;
  }
  const maxDU = {} as Record<ComponentId, number>;
  for (const id of COMPONENT_IDS) {
    const i = IDX[id];
    const byReason = reasons(st.rej, i * NR);
    let dropped = 0;
    for (let r = 0; r < NR; r++) {
      // R7: analytics / observability unserved is counted on their own card only, not in the sink
      if (EXEMPT[i] && r === RIDX.unserved) continue;
      const v = st.rej[i * NR + r]!;
      dropped += v;
      rejectedRps[REJECT_REASONS[r]!] += v;
      rejectedTotals[REJECT_REASONS[r]!] += st.rejTotal[i * NR + r]!;
    }
    if (dropped > 0) rejectedEdges[id] = dropped;
    const badges: Badge[] = [];
    if (st.throttled[i]) badges.push('throttled');
    const a = st.autoscalers[i];
    if (a && a.pending > 0) badges.push('scaling');
    if (a?.flapping) badges.push('flapping');
    if (st.shedding[i]) badges.push('shedding');
    if (id === 'primaryDb' && st.failoverUntil > st.t) badges.push('failover');
    if (st.killed[i]! > 0) badges.push('killed');
    if (st.slowUntil[i]! > st.t) badges.push('slow');
    const du = st.demandUtil[i]!;
    const sb = st.satBy[i]!;
    const m: ComponentMetrics = {
      enabled: c.on[i] === 1,
      passThroughRps: st.pass[i]!,
      inRps: st.inRps[i]!,
      outRps: st.out[i]!,
      servedRps: st.served[i]!,
      readRps: st.reads[i]!,
      writeRps: st.writes[i]!,
      util: st.util[i]!,
      demandUtil: du,
      saturatedBy: sb >= 0 && du > 0 ? SAT[sb]! : null,
      memGB: st.memGB[i]!,
      memCapGB: st.memCapGB[i]!,
      storageGB: st.storageB[i]! / 1e9,
      mbpsIn: st.mbpsIn[i]!,
      mbpsOut: st.mbpsOut[i]!,
      p50: st.p50[i]!,
      p99: st.p99[i]!,
      droppedRps: dropped,
      rejectedByReason: byReason,
      nodes: st.nodesActive[i]!,
      nodesPending: a?.pending ?? 0,
      nodesRecommended: 0,
      health: health(sim, i),
      badges,
    };
    if (scalable.has(id) && c.on[i]) {
      const r = liveRecommendation(sim, id);
      m.nodesRecommended = r.nodes;
      m.recommendedDriver = r.driver;
    }
    if (id === 'queue') {
      m.queueDepth = st.queue.depth;
      m.oldestAgeS = st.queue.oldestAge(st.t);
      m.fillPct = s.components.queue.settings.maxSize > 0 ? (100 * st.queue.depth) / s.components.queue.settings.maxSize : 0;
      m.waitS = f.drainRate > 0 ? st.queue.depth / f.drainRate : st.queue.depth > 0 ? Infinity : 0;
    }
    if (id === 'workers' && c.on[IDX.queue] && c.on[i] && st.queue.depth > 1e-6) m.backlog = st.queue.depth;
    if (isExternal(id) && c.on[i] && id !== 'edgeNetwork') {
      m.wantedRps = st.wantedRps[i]!;
      m.limitRps = c.extLimit[i]!;
    }
    if (id === 'analytics') m.analyticsBySource = { requests: f.events, indexWrites: f.indexWrites, workers: f.workerIndex };
    if (id === 'waitingRoom') {
      const w = s.components.waitingRoom.settings;
      m.queueDepth = st.wr.depth;
      m.oldestAgeS = st.wr.oldestAge(st.t);
      m.fillPct = w.maxQueue > 0 ? (100 * st.wr.depth) / w.maxQueue : 0;
      m.waitS = w.admitRate > 0 ? st.wr.depth / w.admitRate : 0;
    }
    if (id === 'cache' || id === 'cdn') m.hitRate = st.hitRate[i]!;
    if (id === 'cache' && c.on[i]) {
      m.memFit = st.cacheMemFit;
      m.baseHitRate = st.cacheBaseHit;
      m.memNeededGB = st.memNeedGB;
    }
    if (id === 'rtEdge' || id === 'primaryDb') m.connections = st.conns[i]!;
    if (id === 'gateway' || id === 'app') {
      m.servedByPriority = { high: st.servedHigh[i]!, low: st.servedLow[i]! };
      const oh = st.offeredHigh[i]!;
      m.highSuccess = oh > 0 ? Math.min(1, st.servedHigh[i]! / oh) : 1;
      m.offeredByPriority = { high: oh, low: st.offeredLow[i]! };
    }
    if (id === 'gateway') {
      const rl = s.components.gateway.settings.rateLimit;
      if (rl.enabled && rl.globalLimitRps !== null && rl.globalLimitRps > 0) m.bucketFill = st.gatewayGlobal.fill;
    }
    if (c.callEdgesByTarget[i]!.length > 0) m.bucketFill = st.buckets[i]!.fill;
    if (id === 'app') {
      const fill = st.appPool.depFill;
      m.poolFill = Object.fromEntries(APP_TARGETS.map((t, k) => [t, fill[k]!]));
    }
    if (id === 'workers') {
      const fill = st.workerPool.depFill;
      m.poolFill = { profileApi: fill[0]!, partnerGateway: fill[1]!, push: fill[2]!, smsEmail: fill[3]!, payments: fill[4]!, llm: fill[5]! };
    }
    components[id] = m;
    maxDU[id] = st.maxDemandUtil[i]!;
  }
  const edges: Record<string, EdgeMetrics> = {};
  // client retries (e.g. during a client retry storm) amplify what leaves the clients
  const clientAmp = f.clientBase > 0 ? f.D0 / f.clientBase : 1;
  c.edgeIds.forEach((id, k) => {
    const ce = c.callEdgeById.get(id);
    if (ce) {
      const es = st.edge(id);
      edges[id] = {
        rate: es.base,
        wanted: Math.max(es.wanted, es.base),
        attempts: es.attempts,
        amplification: es.pass > 0 ? es.attempts / es.pass : 1,
        timedOutRps: es.timedOut,
        breaker: ce.res.breaker.enabled ? es.breaker.state : undefined,
      };
    } else {
      const fromClients = s.edges[k]!.from === 'clients';
      edges[id] = { rate: st.edgeRate[k]!, attempts: st.edgeRate[k]!, amplification: fromClients ? clientAmp : 1, timedOutRps: 0 };
    }
  });
  let uRej = 0;
  let uRejTot = 0;
  const byReasonTotal = {} as Record<RejectReason, number>;
  for (let r = 0; r < NR; r++) {
    uRej += st.uRej[r]!;
    uRejTot += st.uRejTotal[r]!;
    byReasonTotal[REJECT_REASONS[r]!] = st.uRejTotal[r]!;
  }
  const cumDen = st.uServedTotal + uRejTot;
  const snap: SimSnapshot = {
    t: st.t,
    tickCount: st.tick,
    status,
    actualSpeed,
    components,
    edges,
    rejectedEdges,
    rejectedTotals,
    rejectedRps,
    headlineLive: {
      throughputRps: st.throughput,
      successRate: st.successRate,
      successRateCum: cumDen > 0 ? st.uServedTotal / cumDen : 1,
      pending: pendingUnits(sim),
      p50: st.pathP50,
      p99: st.pathP99,
    },
    units: {
      servedRps: Math.max(0, st.uServed),
      rejectedRps: uRej,
      servedTotal: st.uServedTotal,
      rejectedTotal: uRejTot,
      rejectedTotalByReason: byReasonTotal,
    },
    bottleneck: findBottleneck(sim),
    intervalMax: { demandUtil: maxDU, p99: st.maxP99, dropsRps: st.maxDrops },
  };
  if (resetInterval) {
    st.maxDemandUtil.fill(0);
    st.maxP99 = 0;
    st.maxDrops = 0;
  }
  return snap;
}

export function pendingUnits(sim: Sim): number {
  const { st, s } = sim;
  const ls = s.components.clients.settings.loginShare;
  let p = st.queue.depth + (ls > 0 ? st.wr.depth / ls : 0) + st.clientRetry.pending();
  for (const e of st.edges.values()) p += e.retry.pending();
  return p;
}
