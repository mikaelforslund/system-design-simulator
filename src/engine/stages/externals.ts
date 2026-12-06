import { BREAKER_TEXT, edgeName } from '../../content/names';
// Externals (DESIGN §4, B2): each caller edge applies its breaker, then retries (same tick without
// backoff, a delay ring with backoff); the shared token bucket (rate = limit, burst = limit × burstS)
// rejects the excess as 429; errorRate becomes DependencyError (502); calls slower than the edge's
// timeout fail as 504 against the caller. Final call failures fail the caller's units.
import type { CallableExternalId } from '../../model/ids';
import { SLOW_ERROR_RATE, SLOW_LATENCY_MULT } from '../failures';
import { p99Factor } from '../latency';
import { sameTickAmplification } from '../resilience/retry';
import { timedOutShare } from '../resilience/timeout';
import type { BreakerState } from '../resilience/breaker';
import { IDX, RETRY_BUDGET, RIDX, failUnits, reject, type Sim } from '../state';

const RL = RIDX.rateLimited;
const DE = RIDX.dependencyError;
const TO = RIDX.timedOut;
const CO = RIDX.circuitOpen;
const UN = RIDX.unserved;

export function external(sim: Sim, x: CallableExternalId): void {
  const { c, st, s, dt } = sim;
  const xi = IDX[x];
  const edges = c.callEdgesByTarget[xi]!;
  const enabled = c.on[xi] === 1;
  const t = st.t;
  let arriving = 0;

  for (const ce of edges) {
    const es = st.edge(ce.id);
    const pol = ce.res.retry;
    const brk = ce.res.breaker;
    const gate = enabled
      ? es.breaker.gate(t, brk, (to: BreakerState) =>
          st.log({ t, kind: 'breaker', edgeId: ce.id, componentId: ce.targetId, message: `Breaker ${edgeName(ce.id)}: ${BREAKER_TEXT[to]}` }),
        )
      : 1;
    let due = 0;
    if (pol.max > 0 && pol.backoff) due = es.retry.dueTotal / dt;
    es.gate = gate;
    es.fastFail = (es.base + due) * (1 - gate);
    es.pass = es.base * gate;
    const dueGated = due * gate;
    if (pol.max > 0 && !pol.backoff) es.attempts = es.pass * sameTickAmplification(es.fEwma, pol.max);
    else es.attempts = es.pass + dueGated;
    arriving += es.attempts;
  }
  st.inRps[xi] = arriving;

  if (!enabled) {
    st.p50[xi] = 0;
    st.p99[xi] = 0;
    if (arriving > 0 || edges.some((e) => st.edge(e.id).base > 0)) {
      st.unserved[xi] = arriving;
      reject(sim, xi, UN, arriving, 0, false);
    }
    for (const ce of edges) {
      const es = st.edge(ce.id);
      es.finalFail = es.base;
      es.successes = 0;
      es.timedOut = 0;
      es.lastF = 1;
      failUnits(sim, es.base * es.unitsPerCall, UN);
    }
    return;
  }

  const base = s.components[x].settings;
  const limit = c.extLimit[xi]!;
  const bucket = st.buckets[xi]!;
  bucket.configure(limit, limit * base.burstS);
  const allowed = bucket.take(arriving, dt);
  const rl = arriving > 0 ? Math.max(0, 1 - allowed / arriving) : 0;
  const slow = st.slowUntil[xi]! > t;
  const err = Math.min(1, base.errorRate + (slow ? SLOW_ERROR_RATE : 0));
  const u = limit > 0 ? allowed / limit : allowed > 0 ? 1 : 0;
  // An external is a token bucket: the excess is rejected (429), not queued, so its quota utilisation
  // does not inflate latency. Only a slow-dependency failure does (×10).
  const p50raw = c.baseLatency[xi]! * (slow ? SLOW_LATENCY_MULT : 1);
  const k = p99Factor(Math.min(u, 0.7));
  reject(sim, xi, RL, arriving * rl, 0, true);
  reject(sim, xi, DE, allowed * err, 0, true);

  let cardCap = Infinity;
  let successes = 0;
  for (const ce of edges) {
    const es = st.edge(ce.id);
    const pol = ce.res.retry;
    const T = ce.res.timeoutMs;
    if (T !== null) cardCap = Math.min(cardCap, T);
    const p50 = T !== null ? Math.min(p50raw, T) : p50raw;
    const tau = timedOutShare(T, p50, k * p50);
    const fe = Math.min(1, rl + (1 - rl) * (err + (1 - err) * tau));
    es.timedOut = es.attempts * (1 - rl) * (1 - err) * tau;
    if (es.timedOut > 0) reject(sim, ce.caller, TO, es.timedOut, 0, false); // 504 against the caller
    let finalFail: number;
    if (pol.max <= 0) finalFail = es.attempts * fe;
    else if (!pol.backoff) finalFail = es.pass * fe ** (pol.max + 1);
    else {
      // Retry budget: retries scheduled per tick ≤ RETRY_BUDGET × that tick's new calls (no carry, so a
      // quiet spell can't release a burst later). The excess fails at once instead of being retried.
      es.winNew = RETRY_BUDGET * es.pass * dt;
      let budget = es.winNew;
      // level 0 = new calls; due[l] = retry number l + 1
      const gate = es.gate;
      finalFail = 0;
      es.budgetDropped = 0;
      const want0 = es.pass * fe * dt;
      const ok0 = Math.min(want0, budget);
      budget -= ok0;
      es.retry.schedule(1, ok0, pol, dt);
      finalFail += (want0 - ok0) / dt;
      es.budgetDropped += (want0 - ok0) / dt;
      for (let l = 0; l < pol.max; l++) {
        const att = (es.retry.due[l]! / dt) * gate;
        if (l + 1 < pol.max) {
          const want = att * fe * dt;
          const ok = Math.min(want, budget);
          budget -= ok;
          es.retry.schedule(l + 2, ok, pol, dt);
          finalFail += (want - ok) / dt;
          es.budgetDropped += (want - ok) / dt;
        } else finalFail += att * fe;
      }
      es.winNew = budget;
    }
    es.finalFail = finalFail + es.fastFail;
    es.successes = es.attempts * (1 - fe);
    successes += es.successes;
    if (es.fastFail > 0) reject(sim, ce.caller, CO, es.fastFail, 0, false);
    // move failed units of the caller, split by reason
    const units = es.unitsPerCall;
    failUnits(sim, es.fastFail * units, CO);
    if (finalFail > 0 && fe > 0) {
      const sRl = rl / fe;
      const sDe = ((1 - rl) * err) / fe;
      const sTo = Math.max(0, 1 - sRl - sDe);
      failUnits(sim, finalFail * units * sRl, RL);
      failUnits(sim, finalFail * units * sDe, DE);
      failUnits(sim, finalFail * units * sTo, TO);
    }
    es.lastF = fe;
    es.fEwma = 0.5 * fe + 0.5 * es.fEwma;
    es.prevAmp = es.pass > 0 ? es.attempts / es.pass : 1;
    es.breaker.record(t, es.attempts * dt, es.attempts * fe * dt, ce.res.breaker, (to: BreakerState) =>
      st.log({ t, kind: 'breaker', edgeId: ce.id, componentId: ce.targetId, message: `Breaker ${edgeName(ce.id)}: ${BREAKER_TEXT[to]}` }),
    );
  }
  st.served[xi] = allowed * (1 - err);
  st.out[xi] = successes;
  st.cap[xi] = limit;
  // demand uses what callers WANT (a pulling drain only sends what the limit allows)
  let unsent = 0;
  for (const ce of edges) {
    const es = st.edge(ce.id);
    unsent += Math.max(0, es.wanted - es.base);
  }
  st.wantedRps[xi] = arriving + unsent;
  st.demandUtil[xi] = limit > 0 ? (arriving + unsent) / limit : arriving + unsent > 0 ? Infinity : 0;
  st.util[xi] = Math.min(u, 1);
  st.satBy[xi] = 4;
  st.p50[xi] = Math.min(p50raw, cardCap);
  st.p99[xi] = k * st.p50[xi]!;
  st.hitRate[xi] = bucket.fill;

  // the partner gateway forwards its successful calls to the partner APIs
  if (x === 'partnerGateway') {
    const pe = st.edge('pgw-papis');
    const direct =
      sim.f.jobsServed * (s.components.workers.settings.callsPerJob.partnerApis ?? 0) +
      sim.f.rtServed * (s.components.workers.settings.callsPerRealtime.partnerApis ?? 0) +
      (c.on[IDX.app] ? sim.f.appServed * (s.components.app.settings.syncCalls.partnerApis ?? 0) : 0); // app → partner APIs via the gateway
    pe.base = successes + direct;
    pe.wanted = pe.base;
    pe.unitsPerCall = 1;
  }
}

/** Observability: Σ served × eventsPerRequest × sampling; unlimited; off counts on its own card only. */
export function observability(sim: Sim): void {
  const { c, st, s } = sim;
  const i = IDX.observability;
  let served = 0;
  for (let k = 0; k < st.inRps.length; k++) {
    if (k === IDX.clients || k === i || k === IDX.edgeNetwork || k === IDX.rtEdge || k === IDX.waitingRoom) continue;
    if (c.on[k]) served += st.inRps[k]!;
  }
  const o = s.components.observability.settings;
  const ev = served * o.eventsPerRequest * o.samplingRate;
  st.inRps[i] = ev;
  if (c.on[i]) st.served[i] = ev;
  else {
    st.unserved[i] = ev;
    reject(sim, i, UN, ev, 0, false);
  }
}
