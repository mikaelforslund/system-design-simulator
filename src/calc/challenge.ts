// Challenge mode check (DESIGN §8.1): mark typed estimates against the real values.
// ✓ within tolerance, ~ within 2 × tolerance, ✗ otherwise (or unparseable).
import type { Scenario } from '../model/types';
import { parseQuantity, type Unit } from '../model/units';
import { evaluateFormula, type FormulaId } from './formulas';
import type { ScalableId } from './nodes';

export type ChallengeKey =
  | 'avgRps'
  | 'peakRps'
  | 'writesPeak'
  | 'readsPeak'
  | 'egress'
  | 'storageTotal'
  | 'storageTotalCopies'
  | `nodes.${ScalableId}`;

export type Tolerance = 0.05 | 0.1 | 0.25;
export const DEFAULT_TOLERANCE: Tolerance = 0.1;

export type Mark = '✓' | '~' | '✗';

export interface EstimateCheck {
  key: ChallengeKey;
  input: string;
  /** parsed estimate in the actual value's unit; null when unparseable */
  estimate: number | null;
  actual: number;
  unit: Unit;
  /** signed relative error (estimate − actual) ÷ actual; null when unparseable */
  errorPct: number | null;
  mark: Mark;
  /** the formula with values substituted */
  formula: string;
  note?: string;
  parseError?: string;
}

/** How a bare number is read for each key (e.g. "18" for storage means 18 TB). */
const DEFAULT_INPUT_UNIT: Record<string, Unit> = {
  avgRps: 'req/s',
  peakRps: 'req/s',
  writesPeak: 'req/s',
  readsPeak: 'req/s',
  egress: 'Mbps',
  storageTotal: 'TB',
  storageTotalCopies: 'TB',
};

function defaultUnitFor(key: ChallengeKey): Unit {
  return key.startsWith('nodes.') ? 'nodes' : (DEFAULT_INPUT_UNIT[key] ?? 'req/s');
}

export function markFor(errorPct: number, tolerance: number): Mark {
  const e = Math.abs(errorPct);
  if (e <= tolerance + 1e-12) return '✓';
  if (e <= 2 * tolerance + 1e-12) return '~';
  return '✗';
}

export function checkEstimates(
  s: Scenario,
  estimates: Partial<Record<ChallengeKey, string | number>>,
  tolerance: number = DEFAULT_TOLERANCE,
): EstimateCheck[] {
  const out: EstimateCheck[] = [];
  for (const [k, raw] of Object.entries(estimates) as Array<[ChallengeKey, string | number | undefined]>) {
    if (raw === undefined) continue;
    const f = evaluateFormula(k as FormulaId, s);
    const input = String(raw);
    // Numbers and strings are read the same way: a bare 18 for storage means 18 TB, not 18 bytes.
    const parsed = parseQuantity(input, defaultUnitFor(k), f.unit);
    const base: Omit<EstimateCheck, 'estimate' | 'errorPct' | 'mark'> = {
      key: k,
      input,
      actual: f.value,
      unit: f.unit,
      formula: f.substituted,
    };
    if (f.note !== undefined) base.note = f.note;
    if (!parsed.ok) {
      out.push({ ...base, estimate: null, errorPct: null, mark: '✗', parseError: parsed.error });
      continue;
    }
    const errorPct =
      f.value === 0 ? (parsed.value === 0 ? 0 : Math.sign(parsed.value)) : (parsed.value - f.value) / f.value;
    out.push({ ...base, estimate: parsed.value, errorPct, mark: markFor(errorPct, tolerance) });
  }
  return out;
}
