// Cost lens (DESIGN §8.9, cost basis adopted in the acceptance review):
// - nodes are priced as provisioned: node count (time-weighted average when autoscaling) × $/h × 730;
// - volume items (external calls, egress, events, storage) are priced at their DAILY volume — the
//   integral of the traffic shape over a day, i.e. the average rate × 86,400 s — times the
//   preset's event days per month (30 by default, Payout 1, Booking 22);
// - "worst case" prices a whole month at the peak rate instead.
// The basis is stable: it does not depend on the moment of the run, so compare-runs can use it.
import { computeStaticLoads } from '../calc/loads';
import { storeAtB } from '../calc/stores';
import { COMPONENT_IDS, type ComponentId, type PresetId } from '../model/ids';
import type { Scenario } from '../model/types';

export const HOURS_PER_MONTH = 730;
export const SECONDS_PER_DAY = 86_400;
/** Observability has no price in the spec; assumed $0.50 per million events (documented in the UI). */
export const OBSERVABILITY_PER_MILLION_EVENTS = 0.5;

/** Days a month on which the preset's traffic actually happens. */
export const EVENT_DAYS_PER_MONTH: Partial<Record<PresetId, number>> = { payout: 1, booking: 22 };
export const DEFAULT_EVENT_DAYS = 30;

export function eventDaysFor(s: Scenario): number {
  return (s.presetId && EVENT_DAYS_PER_MONTH[s.presetId]) ?? DEFAULT_EVENT_DAYS;
}

export interface CostOptions {
  /** price a whole month (30 days) at the peak rate */
  worstCase?: boolean;
  /** override the preset's event days per month */
  daysPerMonth?: number;
  /** time-weighted average node counts from a run (autoscaling); default: configured nodes */
  avgNodes?: Partial<Record<ComponentId, number>>;
}

export interface CostLine {
  id: ComponentId;
  monthly: number;
  /** what the cost is made of, e.g. "4 nodes × $0.10/h × 730 h" */
  parts: string[];
}

const usd = (v: number) => `$${v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)}`;
const fmtN = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : v.toFixed(0));

export function costBasisLabel(s: Scenario, opts: CostOptions = {}): string {
  if (opts.worstCase) return 'worst case: a whole month (30 days) at the peak rate; nodes as provisioned';
  const d = opts.daysPerMonth ?? eventDaysFor(s);
  return `nodes as provisioned × 730 h; calls, egress and events at one day's volume × ${d} event day${d === 1 ? '' : 's'} a month`;
}

export function costBreakdown(s: Scenario, opts: CostOptions = {}): CostLine[] {
  const p = s.prices;
  const P = s.inputs.peakFactor * s.inputs.burstFactor;
  const loads = computeStaticLoads(s, opts.worstCase ? { m: P } : { m: 1 });
  const days = opts.worstCase ? 30 : (opts.daysPerMonth ?? eventDaysFor(s));
  const perMonth = (ratePerS: number) => ratePerS * SECONDS_PER_DAY * days;
  const gbPerMonth = (mbps: number) => (perMonth(mbps) / 8) / 1000;
  const out: CostLine[] = [];
  for (const id of COMPONENT_IDS) {
    const c = s.components[id];
    if (!c.enabled) continue;
    const L = loads.components[id];
    const parts: string[] = [];
    let monthly = 0;
    const hourly = p.nodeHour[id];
    if (hourly !== undefined && hourly > 0) {
      const n = opts.avgNodes?.[id] ?? c.nodes;
      const v = n * hourly * HOURS_PER_MONTH;
      monthly += v;
      parts.push(`${Number.isInteger(n) ? n : n.toFixed(1)} nodes × ${usd(hourly)}/h × ${HOURS_PER_MONTH} h = ${usd(v)}`);
    }
    switch (id) {
      case 'cdn': {
        const gb = gbPerMonth(L.mbps ?? 0);
        const v = gb * p.cdnEgressPerGB;
        monthly += v;
        parts.push(`${fmtN(gb)} GB egress × $${p.cdnEgressPerGB} = ${usd(v)}`);
        break;
      }
      case 'objectStore': {
        const gb = storeAtB(s, 'objectStore', 30, { dayS: SECONDS_PER_DAY }) / 1e9;
        const eg = gbPerMonth(L.mbps ?? 0);
        const v = gb * p.objectStorePerGBMonth + eg * p.objectStoreEgressPerGB;
        monthly += v;
        parts.push(`${fmtN(gb)} GB-month × $${p.objectStorePerGBMonth} + ${fmtN(eg)} GB egress × $${p.objectStoreEgressPerGB} = ${usd(v)}`);
        break;
      }
      case 'auditLog': {
        const gb = storeAtB(s, 'auditLog', 30, { dayS: SECONDS_PER_DAY }) / 1e9;
        const v = gb * p.auditPerGBMonth;
        monthly += v;
        parts.push(`${gb.toFixed(1)} GB-month × $${p.auditPerGBMonth} = ${usd(v)}`);
        break;
      }
      case 'smsEmail':
      case 'payments':
      case 'identity': {
        const price = id === 'smsEmail' ? p.smsPerMsg : id === 'payments' ? p.paymentsPerTx : p.identityPerLogin;
        const calls = perMonth(loads.calls[id] ?? 0);
        const v = calls * price;
        monthly += v;
        parts.push(`${fmtN(calls)} calls × $${price} = ${usd(v)}`);
        break;
      }
      case 'llm': {
        const tokens = s.components.llm.settings.tokensPerCall;
        const calls = perMonth(loads.calls.llm ?? 0);
        const v = ((calls * tokens) / 1000) * p.llmPer1kTokens;
        monthly += v;
        parts.push(`${fmtN(calls)} calls × ${tokens} tokens × $${p.llmPer1kTokens}/1K = ${usd(v)}`);
        break;
      }
      case 'observability': {
        const events = perMonth(L.offered);
        const v = (events / 1e6) * OBSERVABILITY_PER_MILLION_EVENTS;
        monthly += v;
        parts.push(`${fmtN(events)} events × $${OBSERVABILITY_PER_MILLION_EVENTS}/M = ${usd(v)}`);
        break;
      }
      default:
        break;
    }
    if (monthly > 0) out.push({ id, monthly, parts });
  }
  return out.sort((a, b) => b.monthly - a.monthly);
}

export function totalMonthly(lines: readonly CostLine[]): number {
  return lines.reduce((a, l) => a + l.monthly, 0);
}
