// App services (DESIGN §4): capacity, shedding, thread pool / bulkheads; forwards reads and writes;
// creates jobs, audit writes, events and sync calls. App off forwards without side effects.
import { computePool } from '../resilience/bulkhead';
import { shed } from '../resilience/shedding';
import { heldMs } from '../resilience/timeout';
import { IDX, RIDX, reject, type Sim } from '../state';

export const APP_TARGETS = ['profileApi', 'partnerGateway', 'llm', 'identity', 'push', 'smsEmail', 'payments'] as const;
export const APP_CALLS = APP_TARGETS.map((t) => `app-${t}`);

export function app(sim: Sim): void {
  const { c, st, f, s } = sim;
  const i = IDX.app;
  const shedOut = st.appShed;
  const deps = st.appDeps;
  const demandCalls = st.appDemandCalls;
  const callsPerReq = st.appCallsPerReq;
  const pool = st.appPool;
  const a = s.components.app.settings;
  let rS = f.gwS;
  let rD = f.gwD;
  let w = f.gwW;
  const offered = rS + rD + w;
  st.inRps[i] = offered;
  st.offeredHigh[i] = w;
  st.offeredLow[i] = rS + rD;
  st.reads[i] = rS + rD;
  st.writes[i] = w;
  for (const id of APP_CALLS) {
    const es0 = st.edge(id);
    es0.base = 0;
    es0.wanted = 0;
  }
  st.poolExhausted[i] = 0;
  st.shedding[i] = 0;

  if (!c.on[i]) {
    st.pass[i] = offered;
    f.appS = rS;
    f.appD = rD;
    f.appW = w;
    f.appServed = offered;
    f.jobs = 0;
    f.audit = 0;
    f.events = 0;
    f.indexWrites = 0;
    return;
  }

  const cap = st.nodesActive[i]! * c.capPerNode[i]!;
  // shedding (writes are high priority, reads low)
  if (a.shedding.enabled && cap > 0) {
    shed(w, rS + rD, cap, a.shedding.thresholdUtil, shedOut);
    if (shedOut.shed > 1e-9) {
      reject(sim, i, RIDX.overloaded, shedOut.shed, shedOut.shed, true);
      st.shedding[i] = 1;
    }
    const ls = rS + rD > 0 ? shedOut.low / (rS + rD) : 1;
    w = shedOut.high;
    rS *= ls;
    rD *= ls;
  }
  // capacity
  const afterShed = rS + rD + w;
  const u = cap > 0 ? afterShed / cap : Infinity;
  const k = u > 1 ? 1 / u : 1;
  if (k < 1) reject(sim, i, RIDX.overloaded, afterShed * (1 - k), afterShed * (1 - k), true);
  rS *= k;
  rD *= k;
  w *= k;
  let served = rS + rD + w;

  // thread pool / bulkheads: C_d = demand calls × previous amplification × min(latency, timeout)
  const logins = f.gwL;
  for (let d = 0; d < APP_CALLS.length; d++) {
    const target = APP_TARGETS[d]!;
    const per = a.syncCalls[target] ?? 0;
    callsPerReq[d] = per;
    let calls = served * per;
    if (target === 'profileApi') calls += logins * a.profileCallsPerLogin;
    demandCalls[d] = calls;
    const ce = c.callEdgeById.get(APP_CALLS[d]!)!;
    const es = st.edge(ce.id);
    const lat = c.on[ce.target] ? st.p50[ce.target]! : 0;
    // R2: only synchronous retries without backoff hold the caller's thread across attempts
    const hold = ce.res.retry.max > 0 && !ce.res.retry.backoff ? es.prevAmp : 1;
    deps[d] = (calls * hold * heldMs(lat, ce.res.timeoutMs)) / 1000;
  }
  const core = (served * a.cpuMsPerRequest) / 1000;
  const poolSize = st.nodesActive[i]! * a.bulkheads.threadsPerNode;
  computePool(core, deps, poolSize, a.bulkheads.enabled, pool);
  if (pool.coreScale < 1) {
    const lost = served * (1 - pool.coreScale);
    reject(sim, i, RIDX.overloaded, lost, lost, true);
    rS *= pool.coreScale;
    rD *= pool.coreScale;
    w *= pool.coreScale;
    served *= pool.coreScale;
    for (let d = 0; d < APP_CALLS.length; d++) demandCalls[d]! *= pool.coreScale;
    st.poolExhausted[i] = 1;
  }
  for (let d = 0; d < APP_CALLS.length; d++) {
    const ds = pool.depScale[d]!;
    if (ds < 1) {
      // only the requests needing this dependency fail (bulkheads on)
      const need = Math.min(1, callsPerReq[d]!);
      const lost = served * need * (1 - ds);
      reject(sim, i, RIDX.overloaded, lost, lost, true);
      const keep = 1 - (lost / Math.max(served, 1e-12));
      rS *= keep;
      rD *= keep;
      w *= keep;
      served -= lost;
      st.poolExhausted[i] = 1;
    }
    const es = st.edge(APP_CALLS[d]!);
    es.base = demandCalls[d]! * ds;
    es.wanted = demandCalls[d]!;
    es.unitsPerCall = 1 / Math.max(1, callsPerReq[d]!);
  }

  f.appS = rS;
  f.appD = rD;
  f.appW = w;
  f.appServed = served;
  f.jobs = served * a.jobsPerRequest + w * c.jobsPerWrite;
  f.audit = w * a.auditPerWrite;
  f.events = served * a.eventsPerRequest;
  f.indexWrites = w * a.indexWriteShare; // search-index update on write (follow-up work, like audit)
  st.served[i] = served;
  st.out[i] = served;
  st.cap[i] = cap;
  // When the thread pool is what runs out, utilisation shows the pool's demand (threads wanted ÷
  // threads available), so the bar and the bottleneck reflect the real limit.
  let poolU = 0;
  if (st.poolExhausted[i] && poolSize > 0) {
    let want = core;
    for (let d = 0; d < APP_CALLS.length; d++) want += deps[d]!;
    poolU = want / poolSize;
  }
  const thrU = cap > 0 ? offered / cap : Infinity;
  st.demandUtil[i] = Math.max(thrU, poolU);
  st.util[i] = Math.min(1, Math.max(cap > 0 ? served / cap : 0, poolU > 1 ? 1 : poolU));
  st.satBy[i] = st.poolExhausted[i] && poolU >= thrU ? 5 : 0;
  st.servedHigh[i] = w;
  st.servedLow[i] = rS + rD;
  // memory in flight: rate × latency × memPerRequest
  st.memGB[i] = (served * (st.p50[i]! / 1000) * a.memPerRequestKB) / 1e6;
  st.memCapGB[i] = st.nodesActive[i]! * a.nodeMemGB;
}
