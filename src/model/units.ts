// Units guard: every number carries a unit and a basis (DESIGN §3, §8.10).
// Decimal units throughout: KB = 1,000 B, MB = 1e6, GB = 1e9, TB = 1e12; Mbps = 1e6 bit/s.
import type { Retention, RetentionUnit } from './types';

export type Basis = 'avg' | 'peak' | 'total';

export type Dimension = 'rate' | 'bytes' | 'bitrate' | 'time' | 'count' | 'ratio';

export const UNITS = {
  // rate (base: per second)
  'req/s': { dim: 'rate', factor: 1 },
  'users/s': { dim: 'rate', factor: 1 },
  'msgs/s': { dim: 'rate', factor: 1 },
  'events/s': { dim: 'rate', factor: 1 },
  'calls/s': { dim: 'rate', factor: 1 },
  // bytes (base: B)
  B: { dim: 'bytes', factor: 1 },
  KB: { dim: 'bytes', factor: 1e3 },
  MB: { dim: 'bytes', factor: 1e6 },
  GB: { dim: 'bytes', factor: 1e9 },
  TB: { dim: 'bytes', factor: 1e12 },
  PB: { dim: 'bytes', factor: 1e15 },
  // bitrate (base: bit/s)
  bps: { dim: 'bitrate', factor: 1 },
  Kbps: { dim: 'bitrate', factor: 1e3 },
  Mbps: { dim: 'bitrate', factor: 1e6 },
  Gbps: { dim: 'bitrate', factor: 1e9 },
  Tbps: { dim: 'bitrate', factor: 1e12 },
  // time (base: s)
  ms: { dim: 'time', factor: 1e-3 },
  s: { dim: 'time', factor: 1 },
  min: { dim: 'time', factor: 60 },
  h: { dim: 'time', factor: 3600 },
  d: { dim: 'time', factor: 86400 },
  // counts (base: 1)
  nodes: { dim: 'count', factor: 1 },
  conns: { dim: 'count', factor: 1 },
  items: { dim: 'count', factor: 1 },
  users: { dim: 'count', factor: 1 },
  msgs: { dim: 'count', factor: 1 },
  // ratio (base: fraction)
  '%': { dim: 'ratio', factor: 0.01 },
  '×': { dim: 'ratio', factor: 1 },
} as const satisfies Record<string, { dim: Dimension; factor: number }>;

export type Unit = keyof typeof UNITS;

export interface Quantity {
  value: number;
  unit: Unit;
  basis: Basis;
}

export function q(value: number, unit: Unit, basis: Basis): Quantity {
  return { value, unit, basis };
}

export function dimensionOf(unit: Unit): Dimension {
  return UNITS[unit].dim;
}

export function toBase(value: number, unit: Unit): number {
  return value * UNITS[unit].factor;
}

export function fromBase(base: number, unit: Unit): number {
  return base / UNITS[unit].factor;
}

export function convert(value: number, from: Unit, to: Unit): number {
  if (dimensionOf(from) !== dimensionOf(to)) {
    throw new Error(`Cannot convert ${from} to ${to}`);
  }
  return fromBase(toBase(value, from), to);
}

// ---------- Number formatting ----------

const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/**
 * Teaching-friendly rounding: ≥ 100 → integer with separators (237.6 → "238", 2970.3 → "2,970");
 * 10..100 → 1 decimal ("29.7", "18.1"); 1..10 → 2 decimals ("9.90"); below 1 → 3 significant digits.
 */
export function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : v < 0 ? '−∞' : '–';
  if (v === 0) return '0';
  const sign = v < 0 ? '−' : '';
  // Round first, then pick the bracket of the ROUNDED value, so 99.96 → "100" (not "100.0")
  // and 9.996 → "10.0".
  let a = Math.abs(v);
  for (let pass = 0; pass < 3; pass++) {
    const d = decimalsFor(a);
    const r = d === null ? Number(a.toPrecision(3)) : Math.round(a * 10 ** d) / 10 ** d;
    if (decimalsFor(r) === d || pass === 2) {
      if (d === 0) return sign + intFmt.format(r);
      if (d === null) return sign + r.toPrecision(3);
      return sign + r.toFixed(d);
    }
    a = r;
  }
  return sign + String(a);
}

function decimalsFor(a: number): number | null {
  if (a >= 100) return 0;
  if (a >= 10) return 1;
  if (a >= 1) return 2;
  return null; // below 1: 3 significant digits
}

/** Separators, no rounding beyond `digits` decimals (used for inputs echoed in formulas). */
export function formatPlain(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return String(v);
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(v);
}

const BYTE_STEPS: Unit[] = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
const BIT_STEPS: Unit[] = ['bps', 'Kbps', 'Mbps', 'Gbps', 'Tbps'];

function scaled(base: number, steps: Unit[]): { value: number; unit: Unit } {
  let pick: Unit = steps[0]!;
  for (const u of steps) {
    if (Math.abs(base) >= UNITS[u].factor) pick = u;
  }
  return { value: fromBase(base, pick), unit: pick };
}

/** Pick the most readable unit within the quantity's dimension. */
export function bestUnit(value: number, unit: Unit): { value: number; unit: Unit } {
  const dim = dimensionOf(unit);
  const base = toBase(value, unit);
  if (base === 0) return { value: 0, unit };
  if (dim === 'bytes') return scaled(base, BYTE_STEPS);
  if (dim === 'bitrate') return scaled(base, BIT_STEPS);
  return { value, unit };
}

export interface FormatOptions {
  /** append the basis tag, e.g. "3,000 req/s (peak)" */
  withBasis?: boolean;
  /** keep the given unit instead of auto-scaling */
  fixedUnit?: boolean;
}

export function formatQuantity(qty: Quantity, opts: FormatOptions = {}): string {
  const { value, unit } = opts.fixedUnit ? qty : bestUnit(qty.value, qty.unit);
  let text: string;
  if (unit === '%') text = `${formatNumber(value)}%`;
  else if (dimensionOf(unit) === 'rate' && Math.abs(value) >= 1e6) text = `${(value / 1e6).toFixed(2)}M ${unit}`;
  else if (dimensionOf(unit) === 'count' && Number.isInteger(value)) text = `${intFmt.format(value)} ${unit}`;
  else text = `${formatNumber(value)} ${unit}`;
  return opts.withBasis ? `${text} (${qty.basis})` : text;
}

/** Format a share (0..1) as a percentage. */
export function formatPct(share: number): string {
  return `${formatNumber(share * 100)}%`;
}

// ---------- Unit-aware parsing ----------

export type ParseResult = { ok: true; value: number; unit: Unit } | { ok: false; error: string };

const ALIASES: Record<string, Unit> = {
  b: 'B', byte: 'B', bytes: 'B',
  kb: 'KB', mb: 'MB', gb: 'GB', tb: 'TB', pb: 'PB',
  bps: 'bps', kbps: 'Kbps', mbps: 'Mbps', gbps: 'Gbps', tbps: 'Tbps',
  'req/s': 'req/s', rps: 'req/s', '/s': 'req/s', 'r/s': 'req/s', qps: 'req/s',
  'users/s': 'users/s', 'msgs/s': 'msgs/s', 'msg/s': 'msgs/s', 'events/s': 'events/s', 'calls/s': 'calls/s',
  ms: 'ms', s: 's', sec: 's', secs: 's', min: 'min', mins: 'min', h: 'h', hr: 'h', hrs: 'h', hour: 'h', hours: 'h',
  d: 'd', day: 'd', days: 'd',
  node: 'nodes', nodes: 'nodes', conn: 'conns', conns: 'conns', connections: 'conns', items: 'items',
  users: 'users', msgs: 'msgs',
  '%': '%', x: '×', '×': '×',
};

const SUFFIX: Record<string, number> = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, b: 1e9, B: 1e9, bn: 1e9 };

/**
 * Parse text such as "18 TB", "18,000 GB", "3k", "1.5M req/s", "240 Mbps", "60%", "1e6".
 * The result is expressed in `target` (default: the dimension's natural unit given by `defaultUnit`).
 * A bare number is read in `defaultUnit`.
 */
export function parseQuantity(text: string, defaultUnit: Unit, target: Unit = defaultUnit): ParseResult {
  const raw = text.trim().replace(/[−]/g, '-');
  if (raw === '') return { ok: false, error: 'empty' };
  const m = /^(-?(?:\d[\d,_\s]*)?(?:\.\d+)?(?:e[+-]?\d+)?)\s*(.*)$/i.exec(raw);
  if (!m || !m[1] || !/\d/.test(m[1])) return { ok: false, error: `not a number: "${text}"` };
  const num = Number(m[1].replace(/[,_\s]/g, ''));
  if (!Number.isFinite(num)) return { ok: false, error: `not a number: "${text}"` };
  let rest = (m[2] ?? '').trim();

  // Magnitude suffix (k, M, B/bn) — only when not itself a unit we recognise ("B" = bytes for byte dimension).
  let mult = 1;
  const dim = dimensionOf(defaultUnit);
  const sm = /^(k|K|M|m|bn|B|b)(?![a-zA-Z])\s*(.*)$/.exec(rest);
  if (sm && sm[1]) {
    const isByteUnit = dim === 'bytes' && (sm[1] === 'B' || sm[1] === 'b');
    const isMinute = sm[1] === 'm' && dim === 'time';
    if (!isByteUnit && !isMinute) {
      mult = SUFFIX[sm[1]] ?? 1;
      rest = (sm[2] ?? '').trim();
    }
  }

  let unit: Unit = defaultUnit;
  if (rest !== '') {
    const alias = ALIASES[rest] ?? ALIASES[rest.toLowerCase()];
    if (!alias) return { ok: false, error: `unknown unit "${rest}"` };
    unit = alias;
  }
  if (dimensionOf(unit) !== dimensionOf(target)) {
    return { ok: false, error: `expected ${target}-compatible unit, got ${unit}` };
  }
  return { ok: true, value: convert(num * mult, unit, target), unit: target };
}

// ---------- Retention (amendment B5) ----------

export const MIN_RETENTION_HOURS = 1;

export function retentionDays(r: Retention): number {
  switch (r.unit) {
    case 'years':
      return r.value * 365;
    case 'days':
      return r.value;
    case 'hours':
      return r.value / 24;
  }
}

export function retentionYears(r: Retention): number {
  return retentionDays(r) / 365;
}

/** Seconds of retention; `dayS` is 86,400 for the engine's simulated day. */
export function retentionSeconds(r: Retention, dayS = 86400): number {
  return retentionDays(r) * dayS;
}

export function formatRetention(r: Retention): string {
  const unit: Record<RetentionUnit, [string, string]> = {
    years: ['year', 'years'],
    days: ['day', 'days'],
    hours: ['hour', 'hours'],
  };
  const [one, many] = unit[r.unit];
  return `${formatPlain(r.value, 3)} ${r.value === 1 ? one : many}`;
}

/** A retention is valid when it is 0 or at least 1 hour. */
export function isValidRetention(r: Retention): boolean {
  if (!(r.value >= 0) || !Number.isFinite(r.value)) return false;
  return r.value === 0 || retentionDays(r) * 24 >= MIN_RETENTION_HOURS - 1e-9;
}
