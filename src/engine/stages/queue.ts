// Queue (DESIGN §4, R12, R17): FIFO of 1 s cohorts {write, job, rt}. In-rate above the queue's
// capacity is Overloaded; arrivals beyond maxSize are QueueFull and the producer is "throttled";
// messages older than retentionH expire as TimedOut. Workers PULL: the drain bound already holds
// every worker limit — capacity (consumers × per-worker rate), the thread pool (threads ÷ hold time
// per message, using the previous tick's latencies) and the external limits for the queue's mix —
// so the workers process all they pull and the excess waits in the queue.
// Kafka mode: consumers = min(workers, partitions).
import { CALLABLE_EXTERNALS } from '../../model/ids';
import { workerConsumers } from '../../calc/loads';
import { heldMs } from '../resilience/timeout';
import { DRAIN_BY_POOL, IDX, RIDX, reject, type Sim } from '../state';
import { W_CALLS } from './workerCalls';

export function queue(sim: Sim): void {
  const { c, st, f, s, dt } = sim;
  const i = IDX.queue;
  const q = s.components.queue.settings;
  const share = s.components.app.settings.writesViaQueueShare;
  f.qW = f.writesOut * share;
  f.writesDirect = f.writesOut - f.qW;
  f.qJ = f.jobs;
  f.qR = f.RT;
  const inRate = f.qW + f.qJ + f.qR;
  st.inRps[i] = inRate;
  st.writes[i] = f.qW;
  if (!c.on[i]) {
    st.pass[i] = inRate;
    f.wW = f.qW;
    f.wJ = f.qJ;
    f.wR = f.qR;
    f.drainRate = inRate;
    return;
  }
  const cap = st.nodesActive[i]! * c.capPerNode[i]!;
  const u = cap > 0 ? inRate / cap : inRate > 0 ? Infinity : 0;
  const a = u > 1 ? 1 / u : 1;
  if (a < 1) reject(sim, i, RIDX.overloaded, inRate * (1 - a), inRate * (1 - a), true);
  let w = f.qW * a * dt;
  let j = f.qJ * a * dt;
  let r = f.qR * a * dt;
  const enq = w + j + r;
  const space = Math.max(0, q.maxSize - st.queue.depth);
  if (enq > space + 1e-12) {
    const k = space / enq;
    const excess = (enq - space) / dt;
    reject(sim, i, RIDX.queueFull, excess, excess, true);
    w *= k;
    j *= k;
    r *= k;
    if (f.qJ + f.qW > 0) st.throttled[IDX.app] = 1;
    if (f.qR > 0) st.throttled[IDX.rtEdge] = 1;
  }
  st.queue.push(st.t, w, j, r);
  // expiry (R12): older than retentionH → TimedOut
  const expired = st.queue.expire(st.t, q.retentionH * 3600);
  if (expired > 0) reject(sim, i, RIDX.timedOut, expired / dt, expired / dt, true);

  // drain bound
  let bound = Infinity;
  st.drainLimiter = -1;
  if (c.on[IDX.workers]) {
    bound = workerConsumers(s, st.nodesActive[IDX.workers]!) * c.capPerNode[IDX.workers]!;
    st.drainLimiter = IDX.workers;
  }
  const depth = st.queue.depth;
  if (depth > 0) {
    const jobShare = st.queue.depthB / depth;
    const rtShare = st.queue.depthC / depth;
    const wk = s.components.workers.settings;
    if (c.on[IDX.workers]) {
      // thread pool: messages/s ≤ threads ÷ seconds each message holds a thread (bulkheads: per share)
      const threads = st.nodesActive[IDX.workers]! * wk.bulkheads.threadsPerNode;
      const coreS = wk.processingMs / 1000 / wk.batchSize;
      let shared = coreS;
      let active = 0;
      const depS: number[] = [];
      for (const [id, target] of W_CALLS) {
        const ce = c.callEdgeById.get(id)!;
        const per = jobShare * (wk.callsPerJob[target] ?? 0) + rtShare * (wk.callsPerRealtime[target] ?? 0);
        const lat = c.on[ce.target] ? st.p50[ce.target]! : 0;
        const hold = ce.res.retry.max > 0 && !ce.res.retry.backoff ? st.edge(id).prevAmp : 1;
        const sec = (per * hold * heldMs(lat, ce.res.timeoutMs)) / 1000;
        if (sec > 0) active++;
        depS.push(sec);
        shared += sec;
      }
      let poolBound = Infinity;
      if (wk.bulkheads.enabled) {
        const share = threads / (active + 1);
        poolBound = coreS > 0 ? share / coreS : Infinity;
        for (const sec of depS) if (sec > 0) poolBound = Math.min(poolBound, share / sec);
      } else if (shared > 0) poolBound = threads / shared;
      if (poolBound < bound) {
        bound = poolBound;
        st.drainLimiter = DRAIN_BY_POOL;
      }
    }
    for (const x of CALLABLE_EXTERNALS) {
      const xi = IDX[x];
      if (!c.on[xi] || x === 'identity' || x === 'partnerApis') continue;
      const per = jobShare * (wk.callsPerJob[x] ?? 0) + rtShare * (wk.callsPerRealtime[x] ?? 0);
      if (per > 0 && c.extLimit[xi]! / per < bound) {
        bound = c.extLimit[xi]! / per;
        st.drainLimiter = xi;
      }
    }
  }
  const drained = st.queue.dequeue(Math.min(depth, bound * dt));
  f.wW = st.queue.outA / dt;
  f.wJ = st.queue.outB / dt;
  f.wR = st.queue.outC / dt;
  f.drainRate = Math.min(bound, Number.isFinite(bound) ? bound : drained / dt);
  st.served[i] = inRate * a;
  st.out[i] = drained / dt;
  st.cap[i] = cap;
  const fill = q.maxSize > 0 ? st.queue.depth / q.maxSize : 0;
  st.demandUtil[i] = Math.max(u, fill);
  st.util[i] = Math.min(Math.max(u, fill), 1);
  st.satBy[i] = 0;
  st.memGB[i] = (st.queue.depth * q.msgKB) / 1e6;
}
