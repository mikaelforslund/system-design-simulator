// Formula descriptors for the "i" popovers, the drawer and the challenge reveal (DESIGN §3).
// Each evaluates the same calc functions the headline uses and renders the formula with the
// current values substituted, ending in "= <formatted value>".
import type { Scenario } from '../model/types';
import {
  formatPlain,
  formatQuantity,
  formatRetention,
  q,
  retentionDays,
  type Basis,
  type Quantity,
  type Unit,
} from '../model/units';
import { egressMbps, ingressMbps } from './bandwidth';
import { cacheSizing } from './cache';
import { computeStaticLoads } from './loads';
import { recommendNode, SCALABLE_IDS, type NodesDriver, type ScalableId } from './nodes';
import { storagePerDayB, storageTotalB } from './storage';
import { throughput } from './throughput';

export type FormulaId =
  | 'avgRps'
  | 'peakRps'
  | 'writesAvg'
  | 'writesPeak'
  | 'readsAvg'
  | 'readsPeak'
  | 'egress'
  | 'ingress'
  | 'storagePerDay'
  | 'storageTotal'
  | 'storageTotalCopies'
  | 'cacheMemory'
  | `nodes.${ScalableId}`;

export interface FormulaResult {
  value: number;
  unit: Unit;
  quantity: Quantity;
  /** formula with values substituted, ending in "= <formatted value>" */
  substituted: string;
  note?: string;
}

export interface FormulaDescriptor {
  id: FormulaId;
  label: string;
  basis: Basis;
  template: string;
  evaluate(s: Scenario): FormulaResult;
}

const n = (v: number, digits = 4): string => formatPlain(v, digits);

function result(value: number, unit: Unit, basis: Basis, expr: string, note?: string): FormulaResult {
  const quantity = q(value, unit, basis);
  const out: FormulaResult = { value, unit, quantity, substituted: `${expr} = ${formatQuantity(quantity)}` };
  if (note !== undefined) out.note = note;
  return out;
}

const avgExpr = (s: Scenario): string =>
  `${n(s.inputs.dau)} × ${n(s.inputs.reqPerUser)} ÷ ${n(s.inputs.secondsPerDay)}`;

const DESCRIPTORS: FormulaDescriptor[] = [
  {
    id: 'avgRps',
    label: 'Average req/s',
    basis: 'avg',
    template: 'avg req/s = DAU × requests per user ÷ seconds per day',
    evaluate: (s) => result(throughput(s.inputs).avg, 'req/s', 'avg', avgExpr(s)),
  },
  {
    id: 'peakRps',
    label: 'Peak req/s',
    basis: 'peak',
    template: 'peak = avg × peak factor × burst factor',
    evaluate: (s) => {
      const t = throughput(s.inputs);
      return result(t.peak, 'req/s', 'peak', `${n(t.avg)} × ${n(s.inputs.peakFactor)} × ${n(s.inputs.burstFactor)}`);
    },
  },
  {
    id: 'writesAvg',
    label: 'Writes/s (avg)',
    basis: 'avg',
    template: 'writes/s = total req/s ÷ (R + 1)',
    evaluate: (s) => {
      const t = throughput(s.inputs);
      return result(t.writesAvg, 'req/s', 'avg', `${n(t.avg)} ÷ (${n(s.inputs.readWriteRatio)} + 1)`);
    },
  },
  {
    id: 'writesPeak',
    label: 'Writes/s (peak)',
    basis: 'peak',
    template: 'writes/s = peak req/s ÷ (R + 1)',
    evaluate: (s) => {
      const t = throughput(s.inputs);
      return result(t.writesPeak, 'req/s', 'peak', `${n(t.peak)} ÷ (${n(s.inputs.readWriteRatio)} + 1)`);
    },
  },
  {
    id: 'readsAvg',
    label: 'Reads/s (avg)',
    basis: 'avg',
    template: 'reads/s = total req/s − writes/s',
    evaluate: (s) => {
      const t = throughput(s.inputs);
      return result(t.readsAvg, 'req/s', 'avg', `${n(t.avg)} − ${n(t.writesAvg)}`);
    },
  },
  {
    id: 'readsPeak',
    label: 'Reads/s (peak)',
    basis: 'peak',
    template: 'reads/s = peak req/s − writes/s',
    evaluate: (s) => {
      const t = throughput(s.inputs);
      return result(t.readsPeak, 'req/s', 'peak', `${n(t.peak)} − ${n(t.writesPeak)}`);
    },
  },
  {
    id: 'egress',
    label: 'Egress (peak)',
    basis: 'peak',
    template: 'egress Mbps = reads/s × read KB × 8 ÷ 1000',
    evaluate: (s) => {
      const t = throughput(s.inputs);
      return result(egressMbps(s.inputs), 'Mbps', 'peak', `${n(t.readsPeak)} × ${n(s.inputs.readKB)} × 8 ÷ 1000`);
    },
  },
  {
    id: 'ingress',
    label: 'Ingress (peak)',
    basis: 'peak',
    template: 'ingress Mbps = writes/s × write KB × 8 ÷ 1000',
    evaluate: (s) => {
      const t = throughput(s.inputs);
      return result(ingressMbps(s.inputs), 'Mbps', 'peak', `${n(t.writesPeak)} × ${n(s.inputs.writeKB)} × 8 ÷ 1000`);
    },
  },
  {
    id: 'storagePerDay',
    label: 'Storage per day (avg, 1 copy)',
    basis: 'avg',
    template: 'storage/day = avg writes/s × seconds per day × write KB',
    evaluate: (s) => {
      const t = throughput(s.inputs);
      return result(
        storagePerDayB(s.inputs),
        'B',
        'avg',
        `${n(t.writesAvg)} × ${n(s.inputs.secondsPerDay)} × ${n(s.inputs.writeKB)} KB`,
      );
    },
  },
  {
    id: 'storageTotal',
    label: 'Total storage (1 copy)',
    basis: 'total',
    template: 'storage = avg writes/s × seconds per day × 365 × years × write KB',
    evaluate: (s) => {
      const i = s.inputs;
      const t = throughput(i);
      return result(
        storageTotalB(i, 1),
        'B',
        'total',
        `${n(t.writesAvg)} × ${n(i.secondsPerDay)} × ${retentionExpr(s)} × ${n(i.writeKB)} KB`,
        napkinStorageNote(s),
      );
    },
  },
  {
    id: 'storageTotalCopies',
    label: 'Total storage (× copies)',
    basis: 'total',
    template: 'storage = avg writes/s × seconds per day × 365 × years × write KB × copies',
    evaluate: (s) => {
      const i = s.inputs;
      const t = throughput(i);
      return result(
        storageTotalB(i, i.copies),
        'B',
        'total',
        `${n(t.writesAvg)} × ${n(i.secondsPerDay)} × ${retentionExpr(s)} × ${n(i.writeKB)} KB × ${n(i.copies)}`,
      );
    },
  },
  {
    id: 'cacheMemory',
    label: 'Cache memory needed',
    basis: 'total',
    template: 'cache memory = items × hot share × item KB × 1.5',
    evaluate: (s) => {
      const c = cacheSizing(s);
      const usable = q(c.usableB, 'B', 'total');
      const note =
        c.memFit < 1
          ? `${formatQuantity(q(c.memNeededB, 'B', 'total'))} needed, ${formatQuantity(usable)} usable: memFit = ${n(c.memFit, 3)}, so the hit rate falls from ${n(c.baseHitRate * 100, 3)}% to ${n(c.hitRate * 100, 2)}%; needs ${c.nodesByMem} (memory).`
          : `memFit = min(1, ${formatQuantity(usable)} ÷ needed) = 1: the hot set fits.`;
      return result(
        c.memNeededB,
        'B',
        'total',
        `${n(c.items)} × ${n(c.hotShare)} × ${n(c.itemKB)} KB × 1.5`,
        note,
      );
    },
  },
  ...SCALABLE_IDS.map(nodesDescriptor),
];

function retentionExpr(s: Scenario): string {
  const r = s.inputs.retention;
  return r.unit === 'years' ? `365 × ${n(r.value)}` : `${n(retentionDays(r))} days`;
}

/** The cheat-sheet napkin working (writes ≈ total ÷ R), shown next to the exact formula (R1). */
function napkinStorageNote(s: Scenario): string {
  const i = s.inputs;
  const t = throughput(i);
  const napkinWrites = t.avg / i.readWriteRatio;
  const napkinB = napkinWrites * i.secondsPerDay * retentionDays(i.retention) * i.writeKB * 1000;
  return (
    `Napkin shortcut (writes ≈ total ÷ R = ${n(t.avg)} ÷ ${n(i.readWriteRatio)} = ${n(napkinWrites)}/s): ` +
    `${n(napkinWrites)} × ${n(i.secondsPerDay)} × ${retentionExpr(s)} × ${n(i.writeKB)} KB = ` +
    `${formatQuantity(q(napkinB, 'B', 'total'))}. The exact formula uses total ÷ (R + 1); retention ${formatRetention(i.retention)}.`
  );
}

const DRIVER_LABEL: Record<NodesDriver, string> = {
  throughput: 'throughput',
  memory: 'memory',
  connections: 'connections',
  bandwidth: 'bandwidth',
  storage: 'storage',
};

function nodesDescriptor(id: ScalableId): FormulaDescriptor {
  return {
    id: `nodes.${id}`,
    label: `Nodes needed: ${id}`,
    basis: 'peak',
    template:
      id === 'primaryDb'
        ? 'nodes = max(ceil((writes × hotRow ÷ write cap + reads ÷ read cap) ÷ target), ceil(storage ÷ storage per node))'
        : 'nodes needed = ceil(peak load ÷ (per-node capacity × target utilisation))',
    evaluate: (s) => {
      const rec = recommendNode(s, id, computeStaticLoads(s));
      const terms = Object.entries(rec.exprByDriver) as Array<[NodesDriver, string]>;
      const expr =
        terms.length > 1
          ? `max(${terms.map(([d, e]) => `${DRIVER_LABEL[d]} ${e} = ${rec.byDriver[d]}`).join(', ')})`
          : (terms[0]?.[1] ?? '0');
      return result(rec.needed, 'nodes', 'peak', expr, `driver: ${DRIVER_LABEL[rec.driver]}; has ${rec.has}`);
    },
  };
}

export const FORMULAS: Readonly<Record<FormulaId, FormulaDescriptor>> = Object.fromEntries(
  DESCRIPTORS.map((d) => [d.id, d]),
) as Record<FormulaId, FormulaDescriptor>;

export function formula(id: FormulaId): FormulaDescriptor {
  return FORMULAS[id];
}

export function evaluateFormula(id: FormulaId, s: Scenario): FormulaResult {
  return FORMULAS[id].evaluate(s);
}

export const FORMULA_IDS: readonly FormulaId[] = DESCRIPTORS.map((d) => d.id);
