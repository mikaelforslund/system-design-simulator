// API gateway (DESIGN §4, B6): per-user limit → global token bucket → shedding → capacity
// (requests and bandwidth, R6). Handshakes terminate here; with the gateway off they pass through
// and complete with no load (documented, matches calc/loads.ts).
import { perUserRejected } from '../resilience/rateLimit';
import { shed } from '../resilience/shedding';
import { IDX, RIDX, reject, serveUnits, type Sim } from '../state';

export function gateway(sim: Sim): void {
  const { c, st, f, s, dt } = sim;
  const i = IDX.gateway;
  const g = s.components.gateway.settings;
  // classes arriving: static misses, dynamic reads, writes, logins, handshakes
  let sS = f.cdnMisses;
  let sD = f.Dy;
  let sW = f.W;
  let sL = f.L;
  let sH = f.H;
  const total = sS + sD + sW + sL + sH;
  st.inRps[i] = total;
  st.reads[i] = sS + sD + sL;
  st.writes[i] = sW;
  st.offeredHigh[i] = sW + sL + sH;
  st.offeredLow[i] = sS + sD;
  const shedOut = st.gwShed;
  const mbpsOf = (reads: number, writes: number) => ((reads * s.inputs.readKB + writes * s.inputs.writeKB) * 8) / 1000;
  st.mbpsIn[i] = mbpsOf(sS + sD, sW);

  if (!c.on[i] || total <= 0) {
    if (!c.on[i]) st.pass[i] = total;
    f.gwS = sS;
    f.gwD = sD;
    f.gwW = sW;
    f.gwL = sL;
    f.gwH = sH;
    serveUnits(sim, sH); // handshakes complete at the gateway position
    st.out[i] = sS + sD + sW + sL;
    return;
  }

  let scale = 1;
  const RL = RIDX.rateLimited;
  if (g.rateLimit.enabled) {
    const rl = g.rateLimit;
    if (rl.perUserLimitPerMin !== null) {
      const rej = perUserRejected(total, s.inputs.dau * rl.activeShare, rl.heavyUserShare, rl.heavyMultiplier, rl.perUserLimitPerMin);
      reject(sim, i, RL, rej, rej, true);
      scale *= 1 - rej / total;
    }
    if (rl.globalLimitRps !== null) {
      st.gatewayGlobal.configure(rl.globalLimitRps, rl.globalBurst ?? rl.globalLimitRps);
      const want = total * scale;
      const allowed = st.gatewayGlobal.take(want, dt);
      reject(sim, i, RL, want - allowed, want - allowed, true);
      scale *= want > 0 ? allowed / want : 1;
    }
  }
  sS *= scale;
  sD *= scale;
  sW *= scale;
  sL *= scale;
  sH *= scale;

  const cap = st.nodesActive[i]! * c.capPerNode[i]!;
  const bwCap = st.nodesActive[i]! * g.gbpsPerNode * 1000;
  let high = sW + sL + sH;
  let low = sS + sD;
  // shedding: low priority first
  st.shedding[i] = 0;
  if (g.shedding.enabled && cap > 0) {
    shed(high, low, cap, g.shedding.thresholdUtil, shedOut);
    if (shedOut.shed > 1e-9) {
      reject(sim, i, RIDX.overloaded, shedOut.shed, shedOut.shed, true);
      st.shedding[i] = 1;
    }
    const hs = high > 0 ? shedOut.high / high : 1;
    const ls = low > 0 ? shedOut.low / low : 1;
    sW *= hs;
    sL *= hs;
    sH *= hs;
    sS *= ls;
    sD *= ls;
    high = shedOut.high;
    low = shedOut.low;
  }
  // capacity: requests and bandwidth
  const offered = high + low;
  const mbps = mbpsOf(sS + sD, sW);
  const reqU = cap > 0 ? offered / cap : Infinity;
  const bwU = bwCap > 0 ? mbps / bwCap : mbps > 0 ? Infinity : 0;
  const u = Math.max(reqU, bwU);
  const a = u > 1 ? 1 / u : 1;
  if (a < 1) {
    const over = offered * (1 - a);
    reject(sim, i, RIDX.overloaded, over, over, true);
  }
  f.gwS = sS * a;
  f.gwD = sD * a;
  f.gwW = sW * a;
  f.gwL = sL * a;
  f.gwH = sH * a;
  serveUnits(sim, f.gwH);
  st.servedHigh[i] = (sW + sL + sH) * a;
  st.servedLow[i] = (sS + sD) * a;
  const served = offered * a;
  st.served[i] = served;
  st.out[i] = served - f.gwH;
  st.cap[i] = cap;
  const totalBw = mbpsOf(f.cdnMisses + f.Dy, f.W);
  st.demandUtil[i] = Math.max(cap > 0 ? total / cap : Infinity, bwCap > 0 ? totalBw / bwCap : 0);
  st.util[i] = Math.max(cap > 0 ? served / cap : 0, bwCap > 0 ? (mbps * a) / bwCap : 0);
  st.satBy[i] = bwU > reqU ? 3 : 0;
  st.mbpsOut[i] = mbps * a;
  st.hitRate[i] = st.gatewayGlobal.fill;
}
