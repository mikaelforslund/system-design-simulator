// One tick of dt = 0.1 s simulated (DESIGN §4 "Per-tick order"):
// 0 events → 1 generate → 2 route and serve in DAG order → 3 drain (inside queue / waiting room)
// → 4 accumulate → 5 measure.
import { CALLABLE_EXTERNALS } from '../model/ids';
import { measureAutoscale, measureLatency, measureStorage, measureTotals } from './measure';
import { runEvents, type ZoneLedger } from './events';
import { app } from './stages/app';
import { cache } from './stages/cache';
import { analytics, auditLog, objectStore, primaryDb, replicas } from './stages/datastores';
import { cdn, edgeNetwork, rtEdge, waitingRoom } from './stages/edge';
import { external, observability } from './stages/externals';
import { gateway } from './stages/gateway';
import { clientRetryPolicy, generate } from './stages/generate';
import { queue } from './stages/queue';
import { workers } from './stages/workers';
import { IDX, NR, serveUnits, type Sim } from './state';

export const DT = 0.1;

const LATE_EXTERNALS = CALLABLE_EXTERNALS.filter((x) => x !== 'identity');

function resetTick(sim: Sim): void {
  const st = sim.st;
  st.inRps.fill(0);
  st.served.fill(0);
  st.out.fill(0);
  st.reads.fill(0);
  st.writes.fill(0);
  st.pass.fill(0);
  st.unserved.fill(0);
  st.cap.fill(0);
  st.util.fill(0);
  st.demandUtil.fill(0);
  st.satBy.fill(-1);
  st.memGB.fill(0);
  st.memCapGB.fill(0);
  st.mbpsIn.fill(0);
  st.mbpsOut.fill(0);
  st.rej.fill(0);
  st.rejOwn.fill(0);
  st.throttled.fill(0);
  st.edgeRate.fill(0);
  st.uServed = 0;
  st.uRej.fill(0);
  sim.f.reset();
  st.clientRetry.advance();
  for (const e of st.edges.values()) e.retry.advance();
}

export function tick(sim: Sim, zones: ZoneLedger): void {
  resetTick(sim);
  runEvents(sim, zones);
  generate(sim);
  edgeNetwork(sim);
  waitingRoom(sim);
  cdn(sim);
  rtEdge(sim);
  gateway(sim);
  // logins reach identity through the gw-identity call edge; they complete there
  const gi = sim.st.edge('gw-identity');
  gi.base = sim.f.gwL;
  gi.wanted = gi.base;
  gi.unitsPerCall = 1;
  serveUnits(sim, sim.f.gwL);
  external(sim, 'identity');
  app(sim);
  cache(sim);
  queue(sim);
  workers(sim);
  replicas(sim);
  primaryDb(sim);
  objectStore(sim);
  auditLog(sim);
  analytics(sim);
  for (const x of LATE_EXTERNALS) external(sim, x);
  observability(sim);
  measureStorage(sim);
  measureLatency(sim);
  measureTotals(sim);
  measureAutoscale(sim);
  edgeRates(sim);
  clientRetries(sim);
  sim.st.t = Math.round((sim.st.t + sim.dt) * 1e6) / 1e6;
  sim.st.tick++;
}

/** Client retries with backoff: failed requests come back later (DESIGN §4 retries). */
function clientRetries(sim: Sim): void {
  const { st, f, dt } = sim;
  const pol = clientRetryPolicy(sim);
  if (pol.max <= 0 || !pol.backoff) return;
  let rej = 0;
  for (let r = 0; r < NR; r++) rej += st.uRej[r]!;
  const tot = rej + Math.max(0, st.uServed);
  if (tot <= 0) return;
  const fNow = rej / tot;
  st.clientRetry.schedule(1, f.clientBase * fNow * dt, pol, dt);
  for (let l = 0; l + 1 < pol.max; l++) st.clientRetry.schedule(l + 2, st.clientRetry.due[l]! * fNow, pol, dt);
}

function edgeRates(sim: Sim): void {
  const { c, st, f } = sim;
  const set = (id: string, v: number) => {
    const k = c.edgeIndex.get(id);
    if (k !== undefined) st.edgeRate[k] = v;
  };
  const edgeOn = c.on[IDX.edgeNetwork] === 1;
  set('clients-edge', edgeOn ? f.clientDemand : 0);
  const first = edgeOn ? 'edge' : 'clients';
  set(`${first}-cdn`, c.on[IDX.cdn] ? f.S : 0);
  set(`${first}-wr`, c.on[IDX.waitingRoom] ? f.D1 : 0);
  set(`${first}-rt`, c.on[IDX.rtEdge] ? f.RT1 + f.H1 : 0);
  const viaCdn = c.on[IDX.cdn] ? f.S : 0;
  set(`${first}-gw`, c.on[IDX.waitingRoom] ? 0 : f.D - viaCdn);
  set('cdn-gw', c.on[IDX.cdn] ? f.cdnMisses : 0);
  set('wr-gw', c.on[IDX.waitingRoom] ? f.D - viaCdn : 0);
  set('rt-gw', f.H);
  set('gw-app', f.gwS + f.gwD + f.gwW);
  set('app-queue', f.qJ + f.qW);
  set('rt-queue', f.qR);
  set('queue-workers', f.wW + f.wJ + f.wR);
  set('app-cache', st.inRps[IDX.cache]!);
  set('app-replicas', f.cacheMisses - f.appPrimaryReads);
  set('app-primary', f.writesDirect + f.appPrimaryReads); // writes + read-your-writes reads
  set('workers-primary', f.workerWrites + f.jobPrimaryWrites + f.workerPrimaryReads);
  set('workers-replicas', f.workerReads - f.workerPrimaryReads);
  set('primary-replicas', c.on[IDX.replicas] ? st.served[IDX.primaryDb]! - f.primaryReads : 0);
  set('workers-delivered', f.rtServed);
  set('app-object', f.objReads + f.blobWrites);
  set('app-audit', f.audit);
  set('app-analytics', f.events + f.indexWrites);
  set('workers-analytics', f.workerIndex);
  for (const ce of c.callEdges) set(ce.id, st.edge(ce.id).base);
}
