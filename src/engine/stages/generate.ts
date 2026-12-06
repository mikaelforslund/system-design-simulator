// Generate (DESIGN §4 "Demand split"): D = avg·m(t)·clientRetryAmp; conns scale with m ÷ P.
import { RETRY_STORM_POLICY } from '../failures';
import { sameTickAmplification } from '../resilience/retry';
import { IDX, type Sim } from '../state';

export function clientRetryPolicy(sim: Sim) {
  return sim.st.retryStormUntil > sim.st.t ? RETRY_STORM_POLICY : sim.s.components.clients.settings.retry;
}

export function generate(sim: Sim): void {
  const { c, st, f, s, dt } = sim;
  const m = c.shape(st.t);
  f.m = m;
  const on = c.on[IDX.clients] === 1;
  const base = on ? c.avg * m : 0;
  f.clientBase = base;
  const pol = clientRetryPolicy(sim);
  let D = base;
  if (pol.max > 0 && !pol.backoff) D = base * sameTickAmplification(st.fClient, pol.max);
  else if (pol.max > 0) D = base + st.clientRetry.dueTotal / dt;
  f.D0 = D;
  const rt = s.components.rtEdge.settings;
  f.conns0 = on ? (c.peakConns * m) / c.P : 0;
  f.RT0 = f.conns0 * rt.msgsPerConnPerSec;
  f.H0 = rt.avgSessionS > 0 ? f.conns0 / rt.avgSessionS : 0;
  f.clientDemand = D + f.RT0 + f.H0;
  const i = IDX.clients;
  st.inRps[i] = f.clientDemand;
  st.served[i] = f.clientDemand;
  st.out[i] = f.clientDemand;
  st.writes[i] = D / (s.inputs.readWriteRatio + 1);
  st.reads[i] = D - st.writes[i]!;
}
