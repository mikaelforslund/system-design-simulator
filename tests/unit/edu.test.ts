// Educational helpers (DESIGN §8): cost lens, session log export, compare diff, interview phases,
// and the challenge-mode evaluator over every key.
import { describe, expect, it } from 'vitest';
import { checkEstimates } from '../../src/calc/challenge';
import { compareSummaries, diffScenarios, summarize } from '../../src/edu/compare';
import { costBreakdown, eventDaysFor, HOURS_PER_MONTH, SECONDS_PER_DAY, totalMonthly } from '../../src/edu/cost';
import { computeStaticLoads } from '../../src/calc/loads';
import { INTERVIEW_TOTAL_S, phaseAt } from '../../src/edu/interview';
import { logToJson, logToMarkdown, type LogEntry } from '../../src/edu/sessionLog';
import { Engine } from '../../src/engine';
import { defaultScenario } from '../../src/model/defaults';
import { payoutPreset } from '../../src/presets/payout';

describe('cost lens', () => {
  it('nodes priced as provisioned × $/h × 730; unit prices are editable', () => {
    const s = defaultScenario();
    const app = costBreakdown(s).find((l) => l.id === 'app')!;
    expect(app.monthly).toBeCloseTo(s.components.app.nodes * 0.1 * HOURS_PER_MONTH, 6);
    s.prices.nodeHour.app = 0.2;
    expect(costBreakdown(s).find((l) => l.id === 'app')!.monthly).toBeCloseTo(2 * app.monthly, 6);
    expect(costBreakdown(s, { avgNodes: { app: 2.5 } }).find((l) => l.id === 'app')!.monthly).toBeCloseTo(2.5 * 0.2 * HOURS_PER_MONTH, 6);
  });

  it('Payout payments are priced at one payday a month: about 3M payments × $0.01', () => {
    const s = payoutPreset();
    expect(eventDaysFor(s)).toBe(1);
    const pay = costBreakdown(s).find((l) => l.id === 'payments')!;
    const dailyPayments = computeStaticLoads(s, { m: 1 }).calls.payments * SECONDS_PER_DAY;
    expect(pay.monthly).toBeCloseTo(dailyPayments * 0.01, 6);
    expect(dailyPayments).toBeGreaterThan(2.5e6);
    expect(dailyPayments).toBeLessThan(3.5e6);
    // worst case prices 30 days at the peak rate: far more
    const worst = costBreakdown(s, { worstCase: true }).find((l) => l.id === 'payments')!;
    expect(worst.monthly).toBeGreaterThan(30 * pay.monthly);
    expect(totalMonthly(costBreakdown(s))).toBeGreaterThan(pay.monthly);
  });
});

describe('session log export', () => {
  const entries: LogEntry[] = [
    { wallTime: '2026-01-01T10:00:00Z', simT: 65, action: 'turned on', componentId: 'cache', reason: 'reads | hot keys', keyMetrics: { success: '99%' } },
  ];
  it('markdown table with escaped pipes and sim clock', () => {
    const md = logToMarkdown(entries);
    expect(md).toContain('| Wall time | Sim time |');
    expect(md).toContain('| 0:01:05 | turned on | Cache | reads \\| hot keys | success 99% |');
  });
  it('JSON round-trips', () => {
    expect(JSON.parse(logToJson(entries)).entries).toEqual(entries);
  });
});

describe('compare runs', () => {
  it('settings diff lists only changed leaves', () => {
    const a = defaultScenario();
    const b = defaultScenario();
    b.components.cache.enabled = true;
    b.inputs.dau = 2e6;
    b.name = 'other';
    const d = diffScenarios(a, b);
    expect(d.map((x) => x.path).sort()).toEqual(['components.cache.enabled', 'inputs.dau']);
    expect(d.find((x) => x.path === 'inputs.dau')).toMatchObject({ a: 1e7, b: 2e6 });
  });
  it('summaries compare with signed deltas', () => {
    const s = defaultScenario();
    const e = new Engine(s);
    e.runUntil(5);
    const a = summarize(s, e.snapshot());
    const b = { ...a, successRate: a.successRate - 0.1, monthlyCost: a.monthlyCost + 100 };
    const rows = compareSummaries(a, b);
    expect(rows.find((r) => r.label === 'Success rate')!.delta).toBeCloseTo(-0.1, 9);
    expect(rows.find((r) => r.label === 'Monthly cost ($)')!.delta).toBeCloseTo(100, 9);
  });
});

describe('interview phases', () => {
  it('45:00 split 5/5/15/13/7', () => {
    expect(INTERVIEW_TOTAL_S).toBe(45 * 60);
    expect(phaseAt(0).phase.name).toBe('Requirements');
    expect(phaseAt(10 * 60).phase.name).toBe('High-level design');
    expect(phaseAt(25 * 60 + 1).phase.name).toBe('Deep dive');
    expect(phaseAt(45 * 60).done).toBe(true);
  });
});

describe('challenge evaluator', () => {
  it('unparseable input is ✗ with a parse error; nodes key uses nodes unit', () => {
    const [bad] = checkEstimates(defaultScenario(), { avgRps: 'lots' });
    expect(bad!.mark).toBe('✗');
    expect(bad!.parseError).toBeDefined();
    const [n] = checkEstimates(defaultScenario(), { 'nodes.app': '10' });
    expect(n!.unit).toBe('nodes');
  });
});
