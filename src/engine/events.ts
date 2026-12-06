import { FAILURE_TEXT, nameOf } from '../content/names';
// Events phase (DESIGN §4 step 0): failures and restores due, autoscaled nodes landing, primary
// failover, residency recovery after a cache flush.
import { AUTOSCALABLE_IDS } from '../model/defaults';
import { COMPONENT_IDS, type ComponentId } from '../model/ids';
import type { FailureEvent } from '../model/types';
import { failureDuration, ZONE_SHARE } from './failures';
import { Autoscaler } from './resilience/autoscale';
import { IDX, type Sim } from './state';

const due = (at: number, t: number, dt: number) => at >= t - 1e-9 && at < t + dt - 1e-9;

/** Nodes removed by each killZone event, so a restore gives back exactly what it took. */
export type ZoneLedger = Map<string, Float64Array>;

export function applyFailure(sim: Sim, f: FailureEvent, zones: ZoneLedger): void {
  const { st, s } = sim;
  const i = IDX[f.componentId];
  const t = st.t;
  const dur = failureDuration(f);
  switch (f.kind) {
    case 'killNode': {
      st.killed[i]! += 1;
      if (f.componentId === 'primaryDb' && s.components.primaryDb.nodes - st.killed[i]! <= 0) {
        st.failoverUntil = t + s.components.primaryDb.settings.failoverDelayS;
        st.log({ t, kind: 'failover', componentId: 'primaryDb', message: `Primary down: writes fail for ${s.components.primaryDb.settings.failoverDelayS} s until a replica is promoted` });
      }
      break;
    }
    case 'killZone': {
      const taken = new Float64Array(COMPONENT_IDS.length);
      for (const id of COMPONENT_IDS) {
        const c = s.components[id];
        if (!c.enabled || c.zones !== 3) continue;
        const k = Math.round(c.nodes * ZONE_SHARE);
        taken[IDX[id]] = k;
        st.killed[IDX[id]]! += k;
      }
      zones.set(f.id, taken);
      break;
    }
    case 'slowDependency':
      st.slowUntil[i] = dur === null ? Infinity : t + dur;
      break;
    case 'cacheFlush':
      st.residency[i] = 0;
      st.residencySince[i] = t;
      break;
    case 'retryStorm':
      st.retryStormUntil = dur === null ? Infinity : t + dur;
      break;
  }
  st.log({ t, kind: 'failure', componentId: f.componentId, message: `${FAILURE_TEXT[f.kind] ?? f.kind} on ${nameOf(f.componentId)}` });
}

export function undoFailure(sim: Sim, f: FailureEvent, zones: ZoneLedger): void {
  const { st } = sim;
  const i = IDX[f.componentId];
  switch (f.kind) {
    case 'killNode':
      st.killed[i] = Math.max(0, st.killed[i]! - 1);
      break;
    case 'killZone': {
      const taken = zones.get(f.id);
      if (taken) for (let k = 0; k < taken.length; k++) st.killed[k] = Math.max(0, st.killed[k]! - taken[k]!);
      zones.delete(f.id);
      break;
    }
    case 'slowDependency':
      st.slowUntil[i] = -1;
      break;
    case 'retryStorm':
      st.retryStormUntil = -1;
      break;
    case 'cacheFlush':
      break;
  }
  st.log({ t: st.t, kind: 'restore', componentId: f.componentId, message: `${FAILURE_TEXT[f.kind] ?? f.kind} on ${nameOf(f.componentId)} ended` });
}

/** Restore a card by hand: clears kills, slowness and the retry storm on it. */
export function restoreComponent(sim: Sim, id: ComponentId): void {
  const { st } = sim;
  const i = IDX[id];
  st.killed[i] = 0;
  st.slowUntil[i] = -1;
  st.residency[i] = 1;
  st.residencySince[i] = -1;
  if (id === 'clients') st.retryStormUntil = -1;
  if (id === 'primaryDb') st.failoverUntil = -1;
  st.log({ t: st.t, kind: 'restore', componentId: id, message: `${nameOf(id)} restored` });
}

export function runEvents(sim: Sim, zones: ZoneLedger): void {
  const { st, s, dt } = sim;
  const t = st.t;
  for (const f of s.failures) {
    if (due(f.atS, t, dt)) applyFailure(sim, f, zones);
    const dur = failureDuration(f);
    if (dur !== null && f.kind !== 'cacheFlush' && f.kind !== 'slowDependency' && f.kind !== 'retryStorm' && due(f.atS + dur, t, dt)) {
      undoFailure(sim, f, zones);
    }
  }
  // primary failover completes: a replica is promoted
  if (st.failoverUntil > 0 && t >= st.failoverUntil - 1e-9) {
    const p = IDX.primaryDb;
    st.killed[p] = Math.max(0, st.killed[p]! - 1);
    if (s.components.replicas.enabled && s.components.replicas.nodes - st.killed[IDX.replicas]! > 0) st.killed[IDX.replicas]! += 1;
    st.failoverUntil = -1;
    st.log({ t, kind: 'failover', componentId: 'primaryDb', message: 'Replica promoted to primary' });
  }
  // cache flush recovery: residency rises linearly back over the TTL
  const ttl = Math.max(1, s.components.cache.settings.ttlS);
  for (const id of ['cache', 'cdn'] as const) {
    const i = IDX[id];
    if (st.residencySince[i]! >= 0) {
      st.residency[i] = Math.min(1, (t - st.residencySince[i]!) / ttl);
      if (st.residency[i]! >= 1) st.residencySince[i] = -1;
    }
  }
  // autoscaled nodes landing, then active node counts
  for (const id of AUTOSCALABLE_IDS) {
    const i = IDX[id];
    const cfg = s.components[id].autoscale;
    let a = st.autoscalers[i] ?? null;
    if (cfg?.enabled && s.components[id].enabled) {
      if (!a) {
        a = new Autoscaler(s.components[id].nodes);
        st.autoscalers[i] = a;
      }
      const act = a.land(t);
      if (act) st.log({ t, kind: 'autoscale', componentId: id, message: `${nameOf(id)}: ${act.from} → ${act.to} nodes (landed)` });
    } else if (a) {
      st.autoscalers[i] = null;
    }
  }
  for (const id of COMPONENT_IDS) {
    const i = IDX[id];
    const base = st.autoscalers[i]?.nodes ?? s.components[id].nodes;
    st.nodesActive[i] = Math.max(0, base - st.killed[i]!);
  }
}
