// Compare runs (DESIGN §8.6): a RunRecord keeps a scenario and a summary; two runs are shown side
// by side with Δ and a settings diff. Re-simulating a run headless is deferred (R17).
import type { SimSnapshot } from '../engine/types';
import { COMPONENT_IDS, REJECT_REASONS, type ComponentId, type RejectReason } from '../model/ids';
import type { Scenario } from '../model/types';
import { costBreakdown, totalMonthly } from './cost';

export interface RunSummary {
  /** simulated seconds when recorded */
  t: number;
  peakP99Ms: number;
  successRate: number;
  dropsByReason: Record<RejectReason, number>;
  nodes: Partial<Record<ComponentId, number>>;
  storageGB: number;
  peakQueue: number;
  monthlyCost: number;
}

export interface RunRecord {
  id: string;
  name: string;
  savedAt: string;
  scenario: Scenario;
  summary: RunSummary;
}

/** Summarise a snapshot; `peakQueue` and `peakP99Ms` should be maxima the caller tracked over the run. */
export function summarize(s: Scenario, snap: SimSnapshot, extra: { peakP99Ms?: number; peakQueue?: number; avgNodes?: Partial<Record<ComponentId, number>> | undefined } = {}): RunSummary {
  const nodes: Partial<Record<ComponentId, number>> = {};
  let storageGB = 0;
  for (const id of COMPONENT_IDS) {
    const m = snap.components[id];
    if (!s.components[id].enabled) continue;
    nodes[id] = m.nodes;
    storageGB += m.storageGB;
  }
  const dropsByReason = Object.fromEntries(REJECT_REASONS.map((r) => [r, snap.rejectedTotals[r] ?? 0])) as Record<RejectReason, number>;
  return {
    t: snap.t,
    peakP99Ms: Math.max(extra.peakP99Ms ?? 0, snap.headlineLive.p99),
    successRate: snap.headlineLive.successRateCum,
    dropsByReason,
    nodes,
    storageGB,
    peakQueue: Math.max(extra.peakQueue ?? 0, snap.components.queue.queueDepth ?? 0),
    monthlyCost: totalMonthly(costBreakdown(s, extra.avgNodes ? { avgNodes: extra.avgNodes } : {})),
  };
}

export interface SettingDiff {
  path: string;
  a: unknown;
  b: unknown;
}

/** Leaf-level differences between two scenarios (ids, names and seeds are ignored). */
export function diffScenarios(a: Scenario, b: Scenario): SettingDiff[] {
  const out: SettingDiff[] = [];
  const skip = new Set(['id', 'name', 'seed', 'schemaVersion']);
  const walk = (x: unknown, y: unknown, path: string) => {
    if (x === y) return;
    const ox = x !== null && typeof x === 'object';
    const oy = y !== null && typeof y === 'object';
    if (ox && oy && Array.isArray(x) === Array.isArray(y)) {
      if (Array.isArray(x) && Array.isArray(y)) {
        // edges and failures: match by id when present, else by index
        const key = (v: unknown, i: number) => (v && typeof v === 'object' && 'id' in v ? String((v as { id: unknown }).id) : String(i));
        const mx = new Map(x.map((v, i) => [key(v, i), v]));
        const my = new Map(y.map((v, i) => [key(v, i), v]));
        for (const k of new Set([...mx.keys(), ...my.keys()])) walk(mx.get(k), my.get(k), `${path}[${k}]`);
        return;
      }
      const keys = new Set([...Object.keys(x as object), ...Object.keys(y as object)]);
      for (const k of keys) {
        if (!path && skip.has(k)) continue;
        walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
      }
      return;
    }
    out.push({ path, a: x, b: y });
  };
  walk(a, b, '');
  return out;
}

export interface SummaryRow {
  label: string;
  a: number;
  b: number;
  delta: number;
  /** true when a higher value is better (success rate) */
  higherIsBetter: boolean;
}

export function compareSummaries(a: RunSummary, b: RunSummary): SummaryRow[] {
  const drops = (s: RunSummary) => Object.values(s.dropsByReason).reduce((x, y) => x + y, 0);
  const nodes = (s: RunSummary) => Object.values(s.nodes).reduce((x, y) => x + (y ?? 0), 0);
  const rows: Array<[string, number, number, boolean]> = [
    ['Success rate', a.successRate, b.successRate, true],
    ['Peak p99 (ms)', a.peakP99Ms, b.peakP99Ms, false],
    ['Requests dropped', drops(a), drops(b), false],
    ['Total nodes', nodes(a), nodes(b), false],
    ['Storage (GB)', a.storageGB, b.storageGB, false],
    ['Peak queue depth', a.peakQueue, b.peakQueue, false],
    ['Monthly cost ($)', a.monthlyCost, b.monthlyCost, false],
  ];
  return rows.map(([label, x, y, hib]) => ({ label, a: x, b: y, delta: y - x, higherIsBetter: hib }));
}
