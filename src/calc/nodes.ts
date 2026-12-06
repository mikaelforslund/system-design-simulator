// Node sizing (spec "Nodes and utilisation", DESIGN §3).
//   nodes needed = ceil(peak load ÷ (per-node capacity × target utilisation))
// Multi-dimension cards take the max and report which dimension drove it. Each driver's number is
// computed together with its substituted expression, so the formula text cannot drift.
import type { ComponentId } from '../model/ids';
import type { Scenario } from '../model/types';
import { formatPlain } from '../model/units';
import { mbps } from './bandwidth';
import { capacityPerNode } from './capacity';
import { computeStaticLoads, type StaticLoads } from './loads';
import { storeTotalB } from './stores';

export function nodesNeeded(load: number, capPerNode: number, targetUtil: number): number {
  if (load <= 0) return 0;
  return Math.ceil(load / (capPerNode * targetUtil) - 1e-9);
}

export function utilisation(served: number, nodes: number, capPerNode: number): number {
  const cap = nodes * capPerNode;
  return cap > 0 ? served / cap : served > 0 ? Infinity : 0;
}

export type NodesDriver = 'throughput' | 'memory' | 'connections' | 'bandwidth' | 'storage';

export interface NodeRecommendation {
  id: ComponentId;
  enabled: boolean;
  needed: number;
  has: number;
  driver: NodesDriver;
  byDriver: Partial<Record<NodesDriver, number>>;
  /** substituted expression per driver, e.g. "ceil(3,000 ÷ (500 × 0.6))" */
  exprByDriver: Partial<Record<NodesDriver, string>>;
}

export const SCALABLE_IDS = [
  'cdn', 'rtEdge', 'gateway', 'app', 'queue', 'workers', 'cache', 'primaryDb', 'replicas', 'auditLog', 'analytics',
] as const satisfies readonly ComponentId[];
export type ScalableId = (typeof SCALABLE_IDS)[number];

const n = (v: number, d = 4): string => (Number.isFinite(v) ? formatPlain(v, d) : '∞');

interface Term {
  nodes: number;
  expr: string;
}

function ceilTerm(load: number, cap: number, u: number, loadUnit = '', capUnit = ''): Term {
  return {
    nodes: nodesNeeded(load, cap, u),
    expr: `ceil(${n(load, 2)}${loadUnit} ÷ (${n(cap)}${capUnit} × ${n(u)}))`,
  };
}

function recommendation(s: Scenario, id: ScalableId, terms: Partial<Record<NodesDriver, Term>>): NodeRecommendation {
  let driver: NodesDriver = 'throughput';
  let needed = -1;
  const byDriver: Partial<Record<NodesDriver, number>> = {};
  const exprByDriver: Partial<Record<NodesDriver, string>> = {};
  for (const [d, t] of Object.entries(terms) as Array<[NodesDriver, Term]>) {
    byDriver[d] = t.nodes;
    exprByDriver[d] = t.expr;
    if (t.nodes > needed) {
      needed = t.nodes;
      driver = d;
    }
  }
  return {
    id,
    enabled: s.components[id].enabled,
    needed: Math.max(0, needed),
    has: s.components[id].nodes,
    driver,
    byDriver,
    exprByDriver,
  };
}

/** Primary storage needed, one copy per primary (amendment R11). */
export function primaryStorageB(s: Scenario): number {
  return storeTotalB(s, 'primaryDb', { copies: 1 });
}

export function recommendNode(s: Scenario, id: ScalableId, loads: StaticLoads = computeStaticLoads(s)): NodeRecommendation {
  const u = s.inputs.targetUtil;
  const c = s.components;
  const l = loads.components[id];
  const cap = capacityPerNode(s, id) ?? Infinity;
  const tp = ceilTerm(l.offered, cap, u);
  switch (id) {
    case 'cdn':
      return recommendation(s, id, {
        throughput: tp,
        bandwidth: ceilTerm(mbps(loads.demand.S, s.inputs.readKB), c.cdn.settings.gbpsPerNode * 1000, u, ' Mbps', ' Mbps'),
      });
    case 'gateway':
      return recommendation(s, id, {
        throughput: tp,
        bandwidth: ceilTerm(l.mbps ?? 0, c.gateway.settings.gbpsPerNode * 1000, u, ' Mbps', ' Mbps'),
      });
    case 'rtEdge': {
      const r = c.rtEdge.settings;
      return recommendation(s, id, {
        connections: ceilTerm(l.offered, cap, u, ' conns'),
        bandwidth: ceilTerm(loads.demand.conns * r.mbpsPerConn, r.gbpsPerNode * 1000, u, ' Mbps', ' Mbps'),
      });
    }
    case 'workers': {
      // Kafka mode: consumers beyond the partition count add nothing; capacity per consumer is linked.
      return recommendation(s, id, { throughput: tp });
    }
    case 'cache': {
      const z = loads.cache;
      const perNodeGB = c.cache.settings.nodeMemGB * 0.75;
      return recommendation(s, id, {
        throughput: tp,
        memory: { nodes: z.nodesByMem, expr: `ceil(${n(z.memNeededB / 1e9, 3)} GB ÷ ${n(perNodeGB, 3)} GB)` },
      });
    }
    case 'primaryDb': {
      const p = c.primaryDb.settings;
      const hot = loads.holds ? 1 : p.hotRowFactor;
      const W = loads.primaryWrites;
      const Rp = loads.primaryReads;
      const perNodeUtil = (W * hot) / cap + Rp / p.readCapacityPerNode;
      const byLoad = perNodeUtil <= 0 ? 0 : Math.ceil(perNodeUtil / u - 1e-9);
      const store = primaryStorageB(s);
      const perNodeTB = p.storagePerNodeTB;
      const byStorage = store <= 0 ? 0 : Math.ceil(store / (perNodeTB * 1e12) - 1e-9);
      return recommendation(s, id, {
        throughput: {
          nodes: byLoad,
          expr: `ceil((${n(W, 2)} × ${n(hot)} ÷ ${n(cap)} + ${n(Rp, 2)} ÷ ${n(p.readCapacityPerNode)}) ÷ ${n(u)})`,
        },
        storage: { nodes: byStorage, expr: `ceil(${n(store / 1e12, 3)} TB ÷ ${n(perNodeTB)} TB)` },
      });
    }
    default:
      return recommendation(s, id, { throughput: tp });
  }
}

export function recommendNodes(
  s: Scenario,
  loads: StaticLoads = computeStaticLoads(s),
): Record<ScalableId, NodeRecommendation> {
  const out = {} as Record<ScalableId, NodeRecommendation>;
  for (const id of SCALABLE_IDS) out[id] = recommendNode(s, id, loads);
  return out;
}

