// Guided challenges (DESIGN §8.7, R17): a spec type and a headless evaluator. Payout, URL shortener
// and Clinic booking are fully specified; every other preset gets the template trio
// (size it / survive a failure / stay under a cost cap).
import { Engine } from '../engine';
import { cloneScenario } from '../model/defaults';
import { COMPONENT_IDS, isExternal, type ComponentId, type PresetId } from '../model/ids';
import type { FailureEvent, Scenario } from '../model/types';
import { PEAK_AT_S, PRESETS } from '../presets';
import { CARD_NAMES } from '../content/names';
import { costBreakdown, totalMonthly } from './cost';

export type Condition =
  | { kind: 'zeroDrops' }
  | { kind: 'utilBelow'; id: ComponentId; below: number }
  | { kind: 'allCardsBelow'; below: number }
  | { kind: 'p99Below'; ms: number }
  | { kind: 'oldestBelow'; s: number }
  | { kind: 'successAtLeast'; rate: number }
  | { kind: 'nodesAtMost'; id: ComponentId; n: number }
  | { kind: 'costAtMost'; usd: number }
  /** monthly cost at most `factor` × the unmodified preset's cost at the same load */
  | { kind: 'costAtMostPreset'; factor: number };

export interface GuidedChallenge {
  id: string;
  presetId: PresetId;
  level: 1 | 2 | 3;
  title: string;
  goal: string;
  /** applied once to the preset when the challenge is loaded (the learner then edits) */
  setup?: (s: Scenario) => void;
  /** node caps per card, checked as conditions */
  limits?: Partial<Record<ComponentId, number>>;
  /** simulated seconds from the preset's start */
  window: { fromS: number; toS: number };
  conditions: Condition[];
}

export interface ConditionResult {
  label: string;
  pass: boolean;
  observed: string;
}

export interface GuidedResult {
  challengeId: string;
  pass: boolean;
  results: ConditionResult[];
}

const failure = (componentId: ComponentId, kind: FailureEvent['kind'], atS: number, durationS: number | null = 300): FailureEvent => ({
  id: `guided-${componentId}-${kind}-${atS}`,
  atS,
  componentId,
  kind,
  durationS,
});

const FULL: GuidedChallenge[] = [
  {
    id: 'payout-1',
    presetId: 'payout',
    level: 1,
    title: 'Open the gates',
    goal: 'Get through the 09:00 rush with zero dropped requests and the identity provider below 70%.',
    window: { fromS: 0, toS: 6000 },
    conditions: [{ kind: 'zeroDrops' }, { kind: 'utilBelow', id: 'identity', below: 0.7 }],
  },
  {
    id: 'payout-2',
    presetId: 'payout',
    level: 2,
    title: 'Pay everyone',
    goal: 'Keep the oldest payment message under 120 s with at most 8 workers.',
    limits: { workers: 8 },
    window: { fromS: 0, toS: 6000 },
    conditions: [{ kind: 'oldestBelow', s: 120 }],
  },
  {
    id: 'payout-3',
    presetId: 'payout',
    level: 3,
    title: 'Double SMS',
    goal: 'The rush is 4× burstier. Keep p99 under 2 s with at most 12 app nodes.',
    setup: (s) => void (s.inputs.burstFactor *= 4),
    limits: { app: 12 },
    window: { fromS: 0, toS: 6000 },
    conditions: [{ kind: 'p99Below', ms: 2000 }],
  },
  {
    id: 'url-1',
    presetId: 'url',
    level: 1,
    title: 'No cache',
    goal: 'With the cache off, serve the evening peak with zero drops and at most 5 replicas.',
    setup: (s) => void (s.components.cache.enabled = false),
    limits: { replicas: 5 },
    window: { fromS: 0, toS: 2400 },
    conditions: [{ kind: 'zeroDrops' }],
  },
  {
    id: 'url-2',
    presetId: 'url',
    level: 2,
    title: 'Cache flush',
    goal: 'The cache is flushed at the peak. Keep success ≥ 99% with at most 3 replicas.',
    setup: (s) => void s.failures.push(failure('cache', 'cacheFlush', 1800, null)),
    limits: { replicas: 3 },
    window: { fromS: 0, toS: 2400 },
    conditions: [{ kind: 'successAtLeast', rate: 0.99 }],
  },
  {
    id: 'url-3',
    presetId: 'url',
    level: 3,
    title: 'Viral link',
    goal: 'Peak traffic is 10× higher. Serve it with zero drops for at most 3× the preset’s monthly cost.',
    setup: (s) => void (s.inputs.peakFactor *= 10),
    window: { fromS: 0, toS: 2400 },
    conditions: [{ kind: 'zeroDrops' }, { kind: 'costAtMostPreset', factor: 3 }],
  },
  {
    id: 'booking-1',
    presetId: 'booking',
    level: 1,
    title: 'Survive 08:00',
    goal: 'Bookings open at 08:00: zero drops, p99 under 500 ms, at most 12 app nodes.',
    limits: { app: 12 },
    window: { fromS: 0, toS: 1500 },
    conditions: [{ kind: 'zeroDrops' }, { kind: 'p99Below', ms: 500 }],
  },
  {
    id: 'booking-2',
    presetId: 'booking',
    level: 2,
    title: 'Cool the primary',
    goal: 'Keep the primary database below 60% without adding primary nodes.',
    limits: { primaryDb: 1 },
    window: { fromS: 0, toS: 1500 },
    conditions: [{ kind: 'utilBelow', id: 'primaryDb', below: 0.6 }],
  },
  {
    id: 'booking-3',
    presetId: 'booking',
    level: 3,
    title: 'Slow login',
    goal: 'The identity provider turns slow at 08:00. Keep success at 95% or better.',
    setup: (s) => void s.failures.push(failure('identity', 'slowDependency', 300, 600)),
    window: { fromS: 0, toS: 1500 },
    conditions: [{ kind: 'successAtLeast', rate: 0.95 }],
  },
];

const TEMPLATE_IDS: PresetId[] = ['blank', 'rate', 'chat', 'video', 'cache', 'push', 'feed', 'files', 'ai'];

function templates(presetId: PresetId): GuidedChallenge[] {
  const peak = PEAK_AT_S[presetId];
  const window = { fromS: 0, toS: peak + 300 };
  return [
    {
      id: `${presetId}-1`,
      presetId,
      level: 1,
      title: 'Size it',
      goal: 'Get through the peak with zero drops and every card of yours below 90%.',
      window,
      conditions: [{ kind: 'zeroDrops' }, { kind: 'allCardsBelow', below: 0.9 }],
    },
    {
      id: `${presetId}-2`,
      presetId,
      level: 2,
      title: 'Survive a failure',
      goal: 'A zone of app services fails just before the peak. Keep success at 99% or better.',
      setup: (s) => void s.failures.push(failure('app', 'killZone', Math.max(1, peak - 60), 600)),
      window,
      conditions: [{ kind: 'successAtLeast', rate: 0.99 }],
    },
    {
      id: `${presetId}-3`,
      presetId,
      level: 3,
      title: 'Stay under the cap',
      goal: 'Zero drops at the peak for no more than 1.5× the preset’s monthly cost.',
      window,
      conditions: [{ kind: 'zeroDrops' }, { kind: 'costAtMostPreset', factor: 1.5 }],
    },
  ];
}

export const GUIDED: GuidedChallenge[] = [...FULL, ...TEMPLATE_IDS.flatMap(templates)];
export const GUIDED_BY_ID = new Map(GUIDED.map((g) => [g.id, g]));

/** The preset with the challenge's setup applied, tagged with the challenge id. */
export function challengeScenario(g: GuidedChallenge): Scenario {
  const s = PRESETS[g.presetId]();
  g.setup?.(s);
  s.challengeId = g.id;
  return s;
}

export function conditionLabel(c: Condition): string {
  switch (c.kind) {
    case 'zeroDrops':
      return 'Zero dropped requests';
    case 'utilBelow':
      return `${CARD_NAMES[c.id]} below ${Math.round(c.below * 100)}%`;
    case 'allCardsBelow':
      return `Every card of yours below ${Math.round(c.below * 100)}%`;
    case 'p99Below':
      return `p99 under ${c.ms} ms`;
    case 'oldestBelow':
      return `Oldest queued message under ${c.s} s`;
    case 'successAtLeast':
      return `Success rate at least ${(c.rate * 100).toFixed(0)}%`;
    case 'nodesAtMost':
      return `${CARD_NAMES[c.id]}: at most ${c.n} nodes`;
    case 'costAtMost':
      return `Monthly cost at most $${c.usd.toLocaleString('en-US')}`;
    case 'costAtMostPreset':
      return `Monthly cost at most ${c.factor}× the preset's`;
  }
}

/** Monthly cost of a scenario on the stable basis (nodes as provisioned, daily volumes). */
function monthlyCost(s: Scenario, avgNodes?: Partial<Record<ComponentId, number>>): number {
  return totalMonthly(costBreakdown(s, avgNodes ? { avgNodes } : {}));
}

/**
 * Run the scenario headless over the challenge window and check every condition. The learner's
 * scenario is used as is (it should come from `challengeScenario` plus their edits).
 */
export function evaluateGuided(g: GuidedChallenge, scenario: Scenario, sampleEveryS = 1): GuidedResult {
  const s = cloneScenario(scenario);
  const e = new Engine(s);
  const conditions: Condition[] = [
    ...g.conditions,
    ...(Object.entries(g.limits ?? {}) as Array<[ComponentId, number]>).map(([id, n]) => ({ kind: 'nodesAtMost' as const, id, n })),
  ];
  let maxDrops = 0;
  let maxP99 = 0;
  let maxOldest = 0;
  const nodeSec: Partial<Record<ComponentId, number>> = {};
  const maxUtil: Partial<Record<ComponentId, number>> = {};
  const maxNodes: Partial<Record<ComponentId, number>> = {};
  let servedStart = 0;
  let rejectedStart = 0;
  if (g.window.fromS > 0) {
    e.runUntil(g.window.fromS);
    const s0 = e.snapshot('running', 0, true);
    servedStart = s0.units.servedTotal;
    rejectedStart = s0.units.rejectedTotal;
  }
  let snap = e.snapshot('running', 0, true);
  let k = 0;
  for (let t = g.window.fromS + sampleEveryS; t <= g.window.toS + 1e-9; t += sampleEveryS) {
    e.runUntil(t);
    snap = e.snapshot('running', 0, true);
    maxDrops = Math.max(maxDrops, snap.intervalMax.dropsRps);
    maxP99 = Math.max(maxP99, snap.intervalMax.p99);
    maxOldest = Math.max(maxOldest, snap.components.queue.oldestAgeS ?? 0);
    for (const id of COMPONENT_IDS) {
      if (!s.components[id].enabled) continue;
      maxUtil[id] = Math.max(maxUtil[id] ?? 0, snap.intervalMax.demandUtil[id] ?? 0);
      maxNodes[id] = Math.max(maxNodes[id] ?? 0, snap.components[id].nodes);
    }
    for (const id of COMPONENT_IDS) nodeSec[id] = (nodeSec[id] ?? 0) + snap.components[id].nodes * sampleEveryS;
    k++;
  }
  const span = Math.max(1e-9, k * sampleEveryS);
  const avgNodes = Object.fromEntries(Object.entries(nodeSec).map(([id, v]) => [id, (v ?? 0) / span])) as Partial<Record<ComponentId, number>>;
  const cost = monthlyCost(s, avgNodes);
  const served = snap.units.servedTotal - servedStart;
  const rejected = snap.units.rejectedTotal - rejectedStart;
  const success = served + rejected > 0 ? served / (served + rejected) : 1;
  let baseline: number | null = null;
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

  const results = conditions.map((c): ConditionResult => {
    const label = conditionLabel(c);
    switch (c.kind) {
      case 'zeroDrops':
        return { label, pass: maxDrops <= 0.01, observed: `peak ${maxDrops.toFixed(1)}/s dropped` };
      case 'utilBelow': {
        const u = maxUtil[c.id] ?? 0;
        return { label, pass: u < c.below, observed: `peak ${pct(u)}` };
      }
      case 'allCardsBelow': {
        let worst: ComponentId | null = null;
        let wu = 0;
        for (const [id, u] of Object.entries(maxUtil) as Array<[ComponentId, number]>) {
          if (isExternal(id) || id === 'clients') continue;
          if (u > wu) {
            wu = u;
            worst = id;
          }
        }
        return { label, pass: wu < c.below, observed: worst ? `highest ${CARD_NAMES[worst]} at ${pct(wu)}` : 'no load' };
      }
      case 'p99Below':
        return { label, pass: maxP99 < c.ms, observed: `peak p99 ${maxP99.toFixed(0)} ms` };
      case 'oldestBelow':
        return { label, pass: maxOldest < c.s, observed: `oldest ${maxOldest.toFixed(0)} s` };
      case 'successAtLeast':
        return { label, pass: success >= c.rate, observed: pct(success) };
      case 'nodesAtMost': {
        const n = s.components[c.id].enabled ? (maxNodes[c.id] ?? s.components[c.id].nodes) : 0;
        return { label, pass: n <= c.n, observed: `${n} nodes` };
      }
      case 'costAtMost':
        return { label, pass: cost <= c.usd, observed: `$${cost.toFixed(0)}/month` };
      case 'costAtMostPreset': {
        if (baseline === null) {
          const base = PRESETS[g.presetId]();
          g.setup?.(base);
          baseline = monthlyCost(base);
        }
        const cap = baseline * c.factor;
        return { label, pass: cost <= cap, observed: `$${cost.toFixed(0)} vs cap $${cap.toFixed(0)}` };
      }
    }
  });
  return { challengeId: g.id, pass: results.every((r) => r.pass), results };
}
