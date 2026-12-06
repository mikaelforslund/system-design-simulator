// Calculation core: pure static formulas used by the headline strip, sizing, challenge checks
// and the engine's "recommended nodes".
export * from './throughput';
export * from './bandwidth';
export * from './storage';
export * from './cache';
export * from './capacity';
export * from './stores';
export * from './loads';
export * from './nodes';
export * from './headline';
export * from './formulas';
export * from './challenge';

import type { Scenario } from '../model/types';
import { headline, type Headline } from './headline';
import { computeStaticLoads, type StaticLoads } from './loads';
import { recommendNodes, type NodeRecommendation, type ScalableId } from './nodes';

export interface StaticPlan {
  loads: StaticLoads;
  headline: Headline;
  nodes: Record<ScalableId, NodeRecommendation>;
}

/** Everything the UI needs while stopped, from one pass over the scenario. */
export function computePlan(s: Scenario): StaticPlan {
  const loads = computeStaticLoads(s);
  return { loads, headline: headline(s, loads), nodes: recommendNodes(s, loads) };
}
