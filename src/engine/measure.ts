import { nameOf } from '../content/names';
// Measure (DESIGN §4 step 5): latency, health, success rate, bottleneck, autoscaling, interval maxima.
import { AUTOSCALABLE_IDS } from '../model/defaults';
import { CALLABLE_EXTERNALS, COMPONENT_IDS, type ComponentId } from '../model/ids';
import { hopP50, p99Factor } from './latency';
import { DRAIN_BY_POOL, EPS_REJECT, EXEMPT, IDX, N, NR, RIDX, SAT, type Sim } from './state';
import type { Bottleneck, Health } from './types';
import type { NodesDriver } from '../calc/nodes';

const SAT_POOL = 5;
/** utilisation used for the latency of a hop that is shedding its excess */
const SHED_UTIL = 0.9;
const isExternalIdx = new Uint8Array(N);
for (const id of ['identity', 'profileApi', 'partnerGateway', 'partnerApis', 'push', 'smsEmail', 'payments', 'llm'] as const) {
  isExternalIdx[IDX[id]] = 1;
}

export function measureLatency(sim: Sim): void {
  const { c, st, s, f } = sim;
  for (let i = 0; i < N; i++) {
    if (isExternalIdx[i]) continue; // set by the external stage
    if (!c.on[i] || i === IDX.clients) {
      st.p50[i] = 0;
      st.p99[i] = 0;
      continue;
    }
    let base = c.baseLatency[i]!;
    if (i === IDX.gateway && s.components.gateway.settings.authOn) base += s.components.gateway.settings.authLatencyMs;
    // A hop that sheds its excess (own rejections) is not queueing it: its latency follows the load it
    // serves, held just below saturation, rather than the demand it turns away.
    const u = st.rejOwn[i]! >= EPS_REJECT ? Math.min(st.util[i]!, SHED_UTIL) : st.util[i]!;
    let p50 = hopP50(base, u);
    if (i === IDX.queue) p50 = base + (f.drainRate > 0 ? (st.queue.depth / f.drainRate) * 1000 : st.queue.depth > 0 ? 1e9 : 0);
    st.p50[i] = p50;
    st.p99[i] = p99Factor(u) * p50;
  }
  // path latency, rate-weighted across classes (a teaching approximation)
  const on = (id: ComponentId) => c.on[IDX[id]] === 1;
  const p50 = (id: ComponentId) => (on(id) ? st.p50[IDX[id]]! : 0);
  const tail = (id: ComponentId) => (on(id) ? st.p99[IDX[id]]! - st.p50[IDX[id]]! : 0);
  const hitC = on('cache') ? st.hitRate[IDX.cache]! : 0;
  const dataRead = p50('cache') + (1 - hitC) * (on('replicas') ? p50('replicas') : p50('primaryDb'));
  const front = p50('gateway') + p50('app');
  const a = s.components.app.settings;
  let sync = 0;
  let syncTail = 0;
  for (const x of CALLABLE_EXTERNALS) {
    const per = a.syncCalls[x] ?? 0;
    if (per > 0 && on(x)) {
      sync += Math.min(1, per) * p50(x);
      syncTail = Math.max(syncTail, tail(x));
    }
  }
  // Writes through the queue are acknowledged once enqueued: the synchronous path pays only the
  // queue's enqueue latency, not its depth/drain time, the workers or the primary. The write path
  // weights queued and direct writes by the app's writes-via-queue share.
  const qShare = on('queue') ? s.components.app.settings.writesViaQueueShare : 0;
  const writePath = front + sync + qShare * c.baseLatency[IDX.queue]! + (1 - qShare) * p50('primaryDb');
  const dynPath = front + sync + dataRead;
  const hitE = on('cdn') ? st.hitRate[IDX.cdn]! : 0;
  const staticPath = p50('cdn') + (1 - hitE) * dynPath;
  const loginPath = p50('gateway') + p50('identity');
  const wS = f.S;
  const wD = f.Dy;
  const wW = f.W;
  const wL = f.L;
  const tot = wS + wD + wW + wL;
  const maxTail = Math.max(tail('gateway'), tail('app'), tail('cache'), tail('replicas'), tail('primaryDb'), tail('cdn'), syncTail);
  if (tot > 0) {
    st.pathP50 = (wS * staticPath + wD * dynPath + wW * writePath + wL * loginPath) / tot;
    st.pathP99 = st.pathP50 + Math.max(maxTail, wL > 0 ? tail('identity') : 0);
  } else {
    st.pathP50 = 0;
    st.pathP99 = 0;
  }
}

export function health(sim: Sim, i: number): Health {
  const { c, st, s } = sim;
  if (!c.on[i]) return 'off';
  if (st.inRps[i]! < 1e-9 && st.rejOwn[i]! < EPS_REJECT) return 'idle';
  if (i === IDX.workers && c.on[IDX.queue] && st.rejOwn[i]! < EPS_REJECT) {
    // pulling consumers: busy draining a backlog is amber, never red
    return st.demandUtil[i]! >= s.inputs.targetUtil ? 'amber' : 'green';
  }
  if (st.rejOwn[i]! >= EPS_REJECT || st.demandUtil[i]! > 0.9 + 1e-9) return 'red';
  if (st.demandUtil[i]! >= s.inputs.targetUtil) return 'amber';
  // drops attributed to this card (timeouts, open breaker) without its own rejections: amber
  let attributed = 0;
  for (let r = 0; r < NR; r++) attributed += st.rej[i * NR + r]!;
  if (attributed >= EPS_REJECT) return 'amber';
  return 'green';
}

/** Clamp tiny rejections, accumulate totals, compute the success rate and interval maxima. */
export function measureTotals(sim: Sim): void {
  const { st, dt } = sim;
  let drops = 0;
  for (let k = 0; k < N * NR; k++) {
    if (st.rej[k]! < EPS_REJECT) st.rej[k] = 0;
    st.rejTotal[k]! += st.rej[k]! * dt;
    if (!(EXEMPT[(k / NR) | 0] && k % NR === RIDX.unserved)) drops += st.rej[k]!;
  }
  for (let i = 0; i < N; i++) {
    if (st.rejOwn[i]! < EPS_REJECT) st.rejOwn[i] = 0;
    const du = Number.isFinite(st.demandUtil[i]!) ? st.demandUtil[i]! : 1e9;
    if (du > st.maxDemandUtil[i]!) st.maxDemandUtil[i] = du;
  }
  let rej = 0;
  for (let r = 0; r < NR; r++) {
    if (st.uRej[r]! < EPS_REJECT) st.uRej[r] = 0;
    rej += st.uRej[r]!;
    st.uRejTotal[r]! += st.uRej[r]! * dt;
  }
  const served = Math.max(0, st.uServed);
  st.uServedTotal += served * dt;
  st.successRate = served + rej > 0 ? served / (served + rej) : 1;
  st.throughput = served;
  if (st.pathP99 > st.maxP99) st.maxP99 = st.pathP99;
  if (drops > st.maxDrops) st.maxDrops = drops;
  // client feedback: EWMA of the request-level failure share (DESIGN §4)
  const fNow = served + rej > 0 ? rej / (served + rej) : 0;
  st.fClient = 0.5 * fNow + 0.5 * st.fClient;
}

export function measureStorage(sim: Sim): void {
  const { st } = sim;
  const t = st.t + sim.dt;
  st.storageB[IDX.primaryDb] = st.stores.primaryDb.stored(t);
  st.storageB[IDX.objectStore] = st.stores.objectStore.stored(t);
  st.storageB[IDX.auditLog] = st.stores.auditLog.stored(t);
  st.storageB[IDX.analytics] = st.stores.analytics.stored(t);
}

export function measureAutoscale(sim: Sim): void {
  const { st, s } = sim;
  const t = st.t;
  for (const id of AUTOSCALABLE_IDS) {
    const i = IDX[id];
    const a = st.autoscalers[i];
    const cfg = s.components[id].autoscale;
    if (!a || !cfg?.enabled) continue;
    const du = Number.isFinite(st.demandUtil[i]!) ? st.demandUtil[i]! : 10;
    // demand utilisation against the autoscaler's node count (killed nodes still count as wanted)
    const active = st.nodesActive[i]!;
    const duTarget = a.nodes > 0 ? (du * active) / a.nodes : du;
    const wasFlapping = a.flapping;
    const act = a.step(t, duTarget, s.inputs.targetUtil, cfg);
    if (act) st.log({ t, kind: 'autoscale', componentId: id, message: `${nameOf(id)}: scale ${act.kind} ${act.from} → ${act.to}` });
    if (a.flapping && !wasFlapping) st.log({ t, kind: 'flapping', componentId: id, message: `${nameOf(id)} is flapping` });
  }
}

const ceilPos = (x: number) => (x > 0 && Number.isFinite(x) ? Math.ceil(x - 1e-9) : 0);

/**
 * Nodes needed now, by the same drivers as calc/nodes.ts (throughput, memory, connections,
 * bandwidth, storage) but on live load. Queue fill is not a driver: a full queue needs more
 * drain, not more brokers.
 */
export function liveRecommendation(sim: Sim, id: ComponentId): { nodes: number; driver: NodesDriver } {
  const { c, st, s } = sim;
  const i = IDX[id];
  const u = s.inputs.targetUtil;
  const capN = c.capPerNode[i]!;
  const by: Partial<Record<NodesDriver, number>> = {};
  const load = id === 'queue' || id === 'workers' ? st.inRps[i]! : st.inRps[i]!;
  if (id === 'rtEdge') by.connections = ceilPos(st.conns[i]! / (capN * u));
  else if (id === 'workers') {
    const per = c.capPerNode[i]!;
    by.throughput = ceilPos(load / (per * u));
  } else by.throughput = ceilPos(load / (capN * u));
  const cc = s.components;
  if (id === 'cdn' || id === 'gateway' || id === 'rtEdge') {
    const g = (id === 'cdn' ? cc.cdn : id === 'gateway' ? cc.gateway : cc.rtEdge).settings.gbpsPerNode * 1000;
    by.bandwidth = ceilPos(Math.max(st.mbpsIn[i]!, st.mbpsOut[i]!) / (g * u));
  }
  if (id === 'cache') by.memory = ceilPos(st.memNeedGB / (cc.cache.settings.nodeMemGB * 0.75)); // the whole hot set, not what fits
  if (id === 'primaryDb') {
    const copies = Math.max(1, s.inputs.copies);
    by.storage = ceilPos(st.storageB[i]! / copies / (cc.primaryDb.settings.storagePerNodeTB * 1e12));
  }
  let nodes = 0;
  let driver: NodesDriver = id === 'rtEdge' ? 'connections' : 'throughput';
  for (const [k, v] of Object.entries(by) as Array<[NodesDriver, number]>) {
    if (v > nodes) {
      nodes = v;
      driver = k;
    }
  }
  return { nodes, driver };
}

// ---- Bottleneck finder (DESIGN §8.3) ----

const ROUTES: Record<string, ComponentId[]> = {
  staticRead: ['edgeNetwork', 'waitingRoom', 'cdn', 'gateway', 'app', 'cache', 'replicas', 'primaryDb', 'objectStore'],
  dynamicRead: ['edgeNetwork', 'waitingRoom', 'gateway', 'app', 'cache', 'replicas', 'primaryDb'],
  write: ['edgeNetwork', 'waitingRoom', 'gateway', 'app', 'queue', 'workers', 'primaryDb', 'objectStore', 'auditLog'],
  login: ['edgeNetwork', 'waitingRoom', 'gateway', 'identity', 'profileApi'],
  job: ['app', 'queue', 'workers', 'profileApi', 'partnerGateway', 'partnerApis', 'push', 'smsEmail', 'payments', 'llm', 'primaryDb'],
  realtime: ['edgeNetwork', 'rtEdge', 'queue', 'workers', 'push', 'llm', 'partnerGateway', 'partnerApis'],
};

const FIX_TEXT: Partial<Record<ComponentId, string>> = {
  replicas: 'turn on the cache, or raise the hit rate',
  primaryDb: 'add replicas for reads, or a cache; shard or batch writes',
  identity: 'put a waiting room in front of login',
  cache: 'add cache nodes (memory and ops)',
  queue: 'add workers so the queue can drain',
  workers: 'add workers, or batch messages',
  rtEdge: 'size the real-time edge by connections and bandwidth',
  cdn: 'add CDN capacity (bandwidth), or cache more at the edge',
  gateway: 'add gateway nodes, or rate limit per user',
  app: 'add app nodes, or shed low-priority traffic',
  payments: 'queue payments and pace them at the limit',
  llm: 'queue LLM calls, cache answers, or raise the token quota',
  waitingRoom: 'raise the admit rate or the max queue length',
};

function fixesFor(sim: Sim, id: ComponentId): [string, string] {
  const { st } = sim;
  const i = IDX[id];
  const du = st.demandUtil[i]!;
  const ext = isExternalIdx[i] === 1;
  let first: string;
  if (id === 'queue') {
    // a full queue needs more drain, not more brokers: point at what limits the drain
    const lim = st.drainLimiter === DRAIN_BY_POOL ? 'pool' : st.drainLimiter >= 0 ? COMPONENT_IDS[st.drainLimiter]! : 'workers';
    first =
      lim === 'workers'
        ? `the drain is limited by worker capacity: add workers (need ${liveRecommendation(sim, 'workers').nodes || st.nodesActive[IDX.workers]! + 1})`
        : lim === 'pool'
          ? "the drain is limited by the workers' thread pool (slow external calls hold threads): add workers or threads, shorten timeouts, or turn on a breaker"
          : `the drain is limited by ${nameOf(lim)}'s rate limit: raise its quota or reduce calls per message`;
  } else if (id === 'cache' && st.satBy[i] === 1) {
    const r = liveRecommendation(sim, id);
    const has = st.nodesActive[i]!;
    const need = Math.max(r.nodes, has + 1);
    first = `add ${need - has} cache node${need - has === 1 ? '' : 's'} (memory): the hot set needs ${need}, so only ${Math.round(st.cacheMemFit * 100)}% of it fits and the hit rate falls`;
  } else if (st.satBy[i] === SAT_POOL) {
    first = `${nameOf(id)}'s thread pool is full of calls waiting on a slow dependency: turn on bulkheads, shorten the timeout or add a breaker`;
  } else if (ext) {
    first = `${nameOf(id)} at ${Math.round(du * 100)}% of its external limit: call it less (cache, batch, a queue or waiting room)`;
  } else {
    const r = liveRecommendation(sim, id);
    const need = Math.max(r.nodes, st.nodesActive[i]! + 1);
    first = `add nodes: ${nameOf(id)} needs ${need} by ${r.driver} (has ${st.nodesActive[i]})`;
  }
  if (id === 'cache' && st.satBy[i] === 1) return [first, 'lower the hot share or the item size (a smaller hot set fits in memory)'];
  const second = FIX_TEXT[id] ?? (ext ? 'raise the quota, with a note explaining why' : 'reduce the load reaching it');
  return [first, second];
}

export function findBottleneck(sim: Sim): Bottleneck | null {
  const { c, st, f } = sim;
  const saturated = (id: ComponentId) => {
    const i = IDX[id];
    if (c.on[i] !== 1) return false;
    // workers behind a queue reject nothing: the queue's growing backlog is the bottleneck
    if (id === 'workers' && c.on[IDX.queue]) return st.rejOwn[i]! >= EPS_REJECT;
    return st.demandUtil[i]! >= 1 || st.rejOwn[i]! >= EPS_REJECT;
  };
  /** a growing backlog drops nothing, so it ranks after every card that is saturated or rejecting */
  const backlogGrowing = c.on[IDX.queue] === 1 && st.queue.depth > 1e-6 && st.inRps[IDX.queue]! > st.out[IDX.queue]! + 1e-6;
  const rates: Array<[string, number]> = [
    ['staticRead', f.S],
    ['dynamicRead', f.Dy],
    ['write', f.W],
    ['login', f.L],
    ['job', f.jobs],
    ['realtime', f.RT],
  ];
  rates.sort((a, b) => b[1] - a[1]);
  const pick = (id: ComponentId, warning: boolean): Bottleneck => {
    const i = IDX[id];
    const sb = st.satBy[i]!;
    const b: Bottleneck = {
      id,
      saturatedBy: sb >= 0 ? SAT[sb]! : null,
      demandUtil: st.demandUtil[i]!,
      warning,
      fixes: fixesFor(sim, id),
    };
    if (id === 'queue' && st.queue.depth > 1e-6) {
      b.backlog = st.queue.depth;
      b.drainLimiter = st.drainLimiter === DRAIN_BY_POOL ? 'pool' : st.drainLimiter >= 0 ? COMPONENT_IDS[st.drainLimiter]! : null;
      b.saturatedBy = null;
    }
    return b;
  };
  for (const [cls, rate] of rates) {
    if (rate <= 0) break;
    for (const id of ROUTES[cls]!) if (saturated(id)) return pick(id, false);
  }
  for (const id of COMPONENT_IDS) if (id !== 'clients' && saturated(id)) return pick(id, false);
  if (backlogGrowing) return pick('queue', false);
  let best: ComponentId | null = null;
  let bestU = 0.9;
  for (const id of COMPONENT_IDS) {
    const i = IDX[id];
    if (c.on[i] && st.demandUtil[i]! > bestU) {
      bestU = st.demandUtil[i]!;
      best = id;
    }
  }
  return best ? pick(best, true) : null;
}
