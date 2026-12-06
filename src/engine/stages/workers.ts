// Workers (DESIGN §4): writes go to the primary (+ readsPerMsg to replicas); jobs and realtime
// messages go to their call targets; realtime counts as delivered. With the queue off, overflow is
// Overloaded. Workers off pass jobs to their targets with no processing limit.
import { workerConsumers } from '../../calc/loads';
import { computePool } from '../resilience/bulkhead';
import { heldMs } from '../resilience/timeout';
import { DRAIN_BY_POOL, IDX, RIDX, reject, serveUnits, type Sim } from '../state';

import { W_CALLS } from './workerCalls';
export const WORKER_CALLS = W_CALLS.map(([id]) => id);

export function workers(sim: Sim): void {
  const { c, st, f, s } = sim;
  const i = IDX.workers;
  const deps = st.workerDeps;
  const pool = st.workerPool;
  const wk = s.components.workers.settings;
  let w = f.wW;
  let j = f.wJ;
  let r = f.wR;
  const offered = w + j + r;
  st.inRps[i] = offered;
  st.writes[i] = w;
  st.poolExhausted[i] = 0;
  // Behind an enabled queue the workers pull only what they can process (the drain bound holds
  // capacity, pool and external limits): they never reject; the excess waits in the queue.
  const pulled = c.on[IDX.queue] === 1;
  if (c.on[i]) {
    const nodes = st.nodesActive[i]!;
    const cap = workerConsumers(s, nodes) * c.capPerNode[i]!;
    const u = cap > 0 ? offered / cap : offered > 0 ? Infinity : 0;
    let k = u > 1 && !pulled ? 1 / u : 1;
    if (k < 1) reject(sim, i, RIDX.overloaded, offered * (1 - k), offered * (1 - k), true);
    // bulkheads / pool
    for (let d = 0; d < W_CALLS.length; d++) {
      const [id, target] = W_CALLS[d]!;
      const ce = c.callEdgeById.get(id)!;
      const calls = (j * (wk.callsPerJob[target] ?? 0) + r * (wk.callsPerRealtime[target] ?? 0)) * k;
      const lat = c.on[ce.target] ? st.p50[ce.target]! : 0;
      const hold = ce.res.retry.max > 0 && !ce.res.retry.backoff ? st.edge(id).prevAmp : 1; // R2
      deps[d] = (calls * hold * heldMs(lat, ce.res.timeoutMs)) / 1000;
    }
    const core = (offered * k * wk.processingMs) / 1000 / wk.batchSize;
    computePool(core, deps, nodes * wk.bulkheads.threadsPerNode, wk.bulkheads.enabled, pool);
    if (pulled) {
      // the drain already respected the pool: keep the fill for the drawer, drop nothing
      pool.coreScale = 1;
      pool.exhausted = false;
      for (let d = 0; d < W_CALLS.length; d++) pool.depScale[d] = 1;
    }
    if (pool.coreScale < 1) {
      const lost = offered * k * (1 - pool.coreScale);
      reject(sim, i, RIDX.overloaded, lost, lost, true);
      k *= pool.coreScale;
      st.poolExhausted[i] = 1;
    }
    w *= k;
    j *= k;
    r *= k;
    st.served[i] = w + j + r;
    st.cap[i] = cap;
    // behind a queue: drained ÷ capacity (≤ 1); a pool-limited drain counts as a full pool
    const poolLimited = pulled && st.drainLimiter === DRAIN_BY_POOL && st.queue.depth > 1e-6;
    st.demandUtil[i] = pulled ? (poolLimited ? 1 : cap > 0 ? Math.min(1, offered / cap) : 0) : u;
    st.util[i] = poolLimited ? 1 : cap > 0 ? Math.min(1, (w + j + r) / cap) : 0;
    st.satBy[i] = st.poolExhausted[i] || poolLimited ? 5 : 0;
  } else {
    st.pass[i] = offered;
    f.workerIndex = offered * wk.indexUpdatesPerMsg; // off: pass through at the arrival rate
    for (let d = 0; d < W_CALLS.length; d++) pool.depScale[d] = 1;
  }
  // queued writes: primaryWriteShare are written to the primary; the rest complete here
  f.workerWrites = w * wk.primaryWriteShare;
  f.jobPrimaryWrites = j * wk.primaryWritesPerJob;
  if (c.on[i]) f.workerIndex = (w + j + r) * wk.indexUpdatesPerMsg;
  f.workerReads = (w + j + r) * wk.readsPerMsg;
  f.jobsServed = j;
  f.rtServed = r;
  serveUnits(sim, j + r + w * (1 - wk.primaryWriteShare)); // jobs complete here (call failures move them later); realtime is delivered
  for (let d = 0; d < W_CALLS.length; d++) {
    const [id, target] = W_CALLS[d]!;
    const per = wk.callsPerJob[target] ?? 0;
    const perRt = wk.callsPerRealtime[target] ?? 0;
    const es = st.edge(id);
    const ds = c.on[i] ? pool.depScale[d]! : 1;
    if (ds < 1) {
      const need = j * Math.min(1, per) + r * Math.min(1, perRt);
      reject(sim, i, RIDX.overloaded, need * (1 - ds), 0, true);
    }
    es.base = (j * per + r * perRt) * ds;
    // wanted: messages ARRIVING (queue inflow, not the drained amount) × calls per message
    es.wanted = f.qJ * per + f.qR * perRt;
    es.unitsPerCall = 1 / Math.max(1, per + perRt > 0 ? Math.max(per, perRt) : 1);
  }
  st.out[i] = w + j + r;
}
