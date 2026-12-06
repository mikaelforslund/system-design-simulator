// Data stores (DESIGN §4): replicas, primary (util = W·hot/(nodes·cap) + R/(nodes·readCap), failover),
// object store (unlimited), audit log and analytics. Endpoints off count unserved; analytics
// unserved never touches the success rate (R7), audit unserved does.
import { IDX, RIDX, failUnits, reject, serveUnits, type Sim } from '../state';

export function replicas(sim: Sim): void {
  const { c, st, f } = sim;
  const i = IDX.replicas;
  const allUnit = f.cacheMisses;
  const all = allUnit + f.workerReads;
  if (!c.on[i]) {
    st.inRps[i] = all;
    st.reads[i] = all;
    st.pass[i] = all;
    f.replicaPass = all;
    f.replicaUnitPass = allUnit;
    f.primaryDirectReads = 0;
    f.appPrimaryReads = 0;
    f.workerPrimaryReads = 0;
    return;
  }
  // read-your-writes: this share goes straight to the primary
  const share = sim.s.components.primaryDb.settings.primaryReadShare;
  f.appPrimaryReads = allUnit * share;
  f.workerPrimaryReads = f.workerReads * share;
  f.primaryDirectReads = all * share;
  const unitReads = allUnit * (1 - share);
  const reads = all * (1 - share);
  st.inRps[i] = reads;
  st.reads[i] = reads;
  const cap = st.nodesActive[i]! * c.capPerNode[i]!;
  const u = cap > 0 ? reads / cap : reads > 0 ? Infinity : 0;
  const a = u > 1 ? 1 / u : 1;
  reject(sim, i, RIDX.overloaded, reads * (1 - a), unitReads * (1 - a), true);
  serveUnits(sim, unitReads * a);
  f.replicaPass = f.primaryDirectReads;
  f.replicaUnitPass = f.appPrimaryReads;
  st.served[i] = reads * a;
  st.cap[i] = cap;
  st.demandUtil[i] = u;
  st.util[i] = Math.min(u, 1);
  st.satBy[i] = 0;
}

export function primaryDb(sim: Sim): void {
  const { c, st, f, s, dt } = sim;
  const i = IDX.primaryDb;
  const p = s.components.primaryDb.settings;
  const unitWrites = f.writesDirect + f.workerWrites;
  const writes = unitWrites + f.jobPrimaryWrites; // job writes are follow-up work, not request units
  const reads = f.replicaPass;
  const unitReads = f.replicaUnitPass;
  f.primaryWrites = writes;
  f.primaryReads = reads;
  st.inRps[i] = writes + reads;
  st.writes[i] = writes;
  st.reads[i] = reads;
  if (!c.on[i]) {
    st.unserved[i] = writes + reads;
    reject(sim, i, RIDX.unserved, writes + reads, unitWrites + unitReads, false);
    return;
  }
  const nodes = st.nodesActive[i]!;
  const cap = c.capPerNode[i]!;
  const hot = f.holds ? 1 : p.hotRowFactor;
  const failingOver = st.failoverUntil > st.t || nodes <= 0;
  let a: number;
  let util: number;
  if (failingOver) {
    a = 0;
    util = Infinity;
  } else {
    util = (writes * hot) / (nodes * cap) + reads / (nodes * p.readCapacityPerNode);
    a = util > 1 ? 1 / util : 1;
  }
  reject(sim, i, RIDX.overloaded, (writes + reads) * (1 - a), (unitWrites + unitReads) * (1 - a), true);
  const sw = writes * a;
  serveUnits(sim, unitWrites * a + unitReads * a);
  st.served[i] = sw + reads * a;
  st.cap[i] = nodes * cap;
  st.demandUtil[i] = util;
  st.util[i] = Math.min(util, 1);
  st.satBy[i] = 0;
  const bytes = sw * c.primaryKBPerWrite * 1000 * s.inputs.copies * dt;
  st.stores.primaryDb.add(st.t, st.t + dt, bytes);
  st.conns[i] = Math.min(p.poolSize * nodes, (st.served[i]! * st.p50[i]!) / 1000); // display only (R12)
}

export function objectStore(sim: Sim): void {
  const { c, st, f, s, dt } = sim;
  const i = IDX.objectStore;
  const blob = s.components.app.settings.blobShare;
  const blobWrites = c.on[IDX.app] ? f.appW * blob : f.appW * blob;
  f.blobWrites = blobWrites;
  const reads = f.objReads;
  st.inRps[i] = reads + blobWrites;
  st.reads[i] = reads;
  st.writes[i] = blobWrites;
  st.mbpsOut[i] = (reads * s.inputs.readKB * 8) / 1000;
  st.mbpsIn[i] = (blobWrites * s.inputs.writeKB * 8) / 1000;
  if (!c.on[i]) {
    st.unserved[i] = reads + blobWrites;
    reject(sim, i, RIDX.unserved, reads + blobWrites, reads, false);
    failUnits(sim, blobWrites, RIDX.unserved); // the write needed its blob
    return;
  }
  serveUnits(sim, reads);
  st.served[i] = reads + blobWrites;
  st.stores.objectStore.add(st.t, st.t + dt, blobWrites * s.inputs.writeKB * 1000 * dt);
}

export function auditLog(sim: Sim): void {
  const { c, st, f, s, dt } = sim;
  const i = IDX.auditLog;
  const w = f.audit;
  st.inRps[i] = w;
  st.writes[i] = w;
  if (!c.on[i]) {
    st.unserved[i] = w;
    reject(sim, i, RIDX.unserved, w, 0, false);
    failUnits(sim, w, RIDX.unserved); // R7: audit unserved counts against the success rate
    return;
  }
  const cap = st.nodesActive[i]! * c.capPerNode[i]!;
  const u = cap > 0 ? w / cap : w > 0 ? Infinity : 0;
  const a = u > 1 ? 1 / u : 1;
  reject(sim, i, RIDX.overloaded, w * (1 - a), 0, true);
  failUnits(sim, w * (1 - a), RIDX.overloaded);
  st.served[i] = w * a;
  st.cap[i] = cap;
  st.demandUtil[i] = u;
  st.util[i] = Math.min(u, 1);
  st.satBy[i] = 0;
  st.stores.auditLog.add(st.t, st.t + dt, w * a * s.components.auditLog.settings.entryKB * 1000 * dt);
}

export function analytics(sim: Sim): void {
  const { c, st, f, s, dt } = sim;
  const i = IDX.analytics;
  const e = f.events + f.indexWrites + f.workerIndex;
  st.inRps[i] = e;
  st.writes[i] = e;
  if (!c.on[i]) {
    st.unserved[i] = e;
    reject(sim, i, RIDX.unserved, e, 0, false); // own card only (R7)
    return;
  }
  const cap = st.nodesActive[i]! * c.capPerNode[i]!;
  const u = cap > 0 ? e / cap : e > 0 ? Infinity : 0;
  const a = u > 1 ? 1 / u : 1;
  reject(sim, i, RIDX.overloaded, e * (1 - a), 0, true);
  st.served[i] = e * a;
  st.cap[i] = cap;
  st.demandUtil[i] = u;
  st.util[i] = Math.min(u, 1);
  st.satBy[i] = 0;
  st.stores.analytics.add(st.t, st.t + dt, e * a * s.components.analytics.settings.eventKB * 1000 * dt);
}
