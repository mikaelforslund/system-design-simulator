// Edge stages (DESIGN §4): edge network (WAF), waiting room, CDN and real-time edge.
import { RIDX, IDX, reject, serveUnits, type Sim } from '../state';

const RL = RIDX.rateLimited;
const OV = RIDX.overloaded;
const QF = RIDX.queueFull;

export function edgeNetwork(sim: Sim): void {
  const { c, st, f, s } = sim;
  const i = IDX.edgeNetwork;
  st.inRps[i] = f.clientDemand;
  if (c.on[i]) {
    const waf = s.components.edgeNetwork.settings.wafBlockRate;
    f.keep = 1 - waf;
    const blocked = f.clientDemand * waf;
    reject(sim, i, RL, blocked, blocked, true);
    st.served[i] = f.clientDemand - blocked;
    st.out[i] = st.served[i]!;
  } else {
    f.keep = 1;
    st.pass[i] = f.clientDemand;
  }
  f.D1 = f.D0 * f.keep;
  f.RT1 = f.RT0 * f.keep;
  f.H1 = f.H0 * f.keep;
  f.conns1 = f.conns0 * f.keep;
}

/**
 * Waiting room: L users/s arrive and are admitted FIFO at min(depth + L·dt, admitRate·dt). Users
 * beyond maxQueue are QueueFull (their requests = users ÷ loginShare). Session classes downstream are
 * scaled by admitted ÷ L, so deferred users' requests are conserved. loginShare 0 passes (R12).
 */
export function waitingRoom(sim: Sim): void {
  const { c, st, f, s, dt } = sim;
  const i = IDX.waitingRoom;
  const R = s.inputs.readWriteRatio;
  const loginShare = s.components.clients.settings.loginShare;
  const Rd1 = f.D1 - f.D1 / (R + 1);
  const Lr = Math.min(Rd1, f.D1 * loginShare);
  f.loginsArriving = Lr;
  st.inRps[i] = Lr;
  let D = f.D1;
  const wr = s.components.waitingRoom.settings;
  if (c.on[i] && loginShare > 0 && (Lr > 0 || st.wr.depth > 0)) {
    const arriving = Lr * dt;
    const space = Math.max(0, wr.maxQueue - st.wr.depth);
    const enq = Math.min(arriving, space);
    const overflowUsers = arriving - enq;
    if (overflowUsers > 0) {
      const reqRate = overflowUsers / loginShare / dt;
      reject(sim, i, QF, reqRate, reqRate, true);
    }
    st.wr.push(st.t, enq);
    const admitted = st.wr.dequeue(Math.min(st.wr.depth, wr.admitRate * dt)) / dt;
    D = Lr > 0 ? (f.D1 * admitted) / Lr : admitted / loginShare;
    st.served[i] = admitted;
    st.out[i] = admitted;
    st.cap[i] = wr.admitRate;
    st.util[i] = wr.admitRate > 0 ? admitted / wr.admitRate : 0;
    // A waiting room's job is to queue: health follows its fill, not arrivals vs admit rate.
    st.demandUtil[i] = wr.maxQueue > 0 ? st.wr.depth / wr.maxQueue : 0;
  } else if (!c.on[i]) {
    st.pass[i] = Lr;
  } else {
    st.served[i] = Lr;
  }
  f.D = D;
  f.W = D / (R + 1);
  f.Rd = D - f.W;
  f.L = Math.min(f.Rd, D * loginShare);
  f.S = (f.Rd - f.L) * s.components.cdn.settings.cacheableShare;
  f.Dy = f.Rd - f.L - f.S;
}

export function cdn(sim: Sim): void {
  const { c, st, f, s } = sim;
  const i = IDX.cdn;
  const cs = s.components.cdn.settings;
  const S = f.S;
  st.inRps[i] = S;
  st.reads[i] = S;
  const mbps = (S * s.inputs.readKB * 8) / 1000;
  st.mbpsOut[i] = mbps;
  if (c.on[i]) {
    const cap = st.nodesActive[i]! * c.capPerNode[i]!;
    const bwCap = st.nodesActive[i]! * cs.gbpsPerNode * 1000;
    const reqU = cap > 0 ? S / cap : S > 0 ? Infinity : 0;
    const bwU = bwCap > 0 ? mbps / bwCap : mbps > 0 ? Infinity : 0;
    const dem = Math.max(reqU, bwU);
    const a = dem > 1 ? 1 / dem : 1;
    const served = S * a;
    reject(sim, i, OV, S - served, S - served, true);
    const hit = cs.edgeHitRate * st.residency[i]!;
    f.cdnHits = served * hit;
    f.cdnMisses = served - f.cdnHits;
    serveUnits(sim, f.cdnHits);
    st.served[i] = served;
    st.out[i] = f.cdnMisses;
    st.cap[i] = cap;
    st.demandUtil[i] = dem;
    st.util[i] = Math.min(dem, 1);
    st.satBy[i] = dem <= 0 ? -1 : bwU > reqU ? 3 : 0;
    st.hitRate[i] = hit;
  } else {
    f.cdnHits = 0;
    f.cdnMisses = S;
    st.pass[i] = S;
  }
}

/** Real-time edge: accepted share a = min(1, connCap/conns, bwCap/bw); refused traffic is Overloaded. */
export function rtEdge(sim: Sim): void {
  const { c, st, f, s } = sim;
  const i = IDX.rtEdge;
  const r = s.components.rtEdge.settings;
  st.inRps[i] = f.conns1;
  const bw = f.conns1 * r.mbpsPerConn;
  if (c.on[i] && f.conns1 > 0) {
    const cap = st.nodesActive[i]! * c.capPerNode[i]!;
    const bwCap = st.nodesActive[i]! * r.gbpsPerNode * 1000;
    const cu = cap > 0 ? f.conns1 / cap : Infinity;
    const bu = bwCap > 0 ? bw / bwCap : bw > 0 ? Infinity : 0;
    const dem = Math.max(cu, bu);
    const a = dem > 1 ? 1 / dem : 1;
    const refused = (f.RT1 + f.H1) * (1 - a);
    reject(sim, i, OV, refused, refused, true);
    f.RT = f.RT1 * a;
    f.H = f.H1 * a;
    f.conns = f.conns1 * a;
    st.served[i] = f.conns;
    st.cap[i] = cap;
    st.demandUtil[i] = dem;
    st.util[i] = Math.min(dem, 1);
    st.satBy[i] = bu > cu ? 3 : 2;
    st.memGB[i] = (f.conns * r.memPerConnKB) / 1e6;
    st.mbpsOut[i] = bw * a;
    st.conns[i] = f.conns;
    st.out[i] = f.RT + f.H;
  } else {
    f.RT = f.RT1;
    f.H = f.H1;
    f.conns = f.conns1;
    if (!c.on[i]) st.pass[i] = f.conns1;
    st.conns[i] = f.conns;
  }
}
