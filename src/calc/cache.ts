// Cache sizing (DESIGN §3; the user's decision overrides amendment B3's "memory is advisory").
// memFit = min(1, usable / needed) — an LRU approximation: only the fitting fraction of the hot set
// serves hits. cacheAside: hit = cacheHitRate × memFit; store mode: hit = memFit.
import type { Scenario } from '../model/types';

/** Memory overhead on hot data (spec: × 1.5). */
export const CACHE_OVERHEAD = 1.5;
/** Share of node memory usable for items (spec: about 75%). */
export const CACHE_USABLE_SHARE = 0.75;

export interface CacheSizing {
  mode: 'cacheAside' | 'store';
  items: number;
  itemKB: number;
  hotShare: number;
  /** hot items × item size (bytes) */
  dataB: number;
  /** dataB × 1.5 */
  memNeededB: number;
  /** nodes × nodeMemGB × 0.75 (bytes) */
  usableB: number;
  /** min(1, usable / needed); scales the hit rate in both modes */
  memFit: number;
  /** nodes needed to hold the hot set */
  nodesByMem: number;
  /** effective hit rate used for routing */
  hitRate: number;
  /** the hit rate the hot set would give if it fit (cacheHitRate, or 1 in store mode) */
  baseHitRate: number;
}

/**
 * Items in the key space. Default: one cached object per daily active user (profile, session or
 * timeline key) — a realistic key space, unlike "every read of the day is a distinct item".
 */
export function cacheItems(s: Scenario): number {
  const c = s.components.cache.settings;
  return c.items ?? s.inputs.dau;
}

export function cacheSizing(s: Scenario): CacheSizing {
  const comp = s.components.cache;
  const c = comp.settings;
  const items = cacheItems(s);
  const itemKB = c.itemKB ?? s.inputs.readKB;
  const dataB = items * c.hotShare * itemKB * 1000;
  const memNeededB = dataB * CACHE_OVERHEAD;
  const perNodeUsableB = c.nodeMemGB * 1e9 * CACHE_USABLE_SHARE;
  const usableB = comp.nodes * perNodeUsableB;
  const memFit = memNeededB <= 0 ? 1 : Math.min(1, usableB / memNeededB);
  const nodesByMem = memNeededB <= 0 ? 0 : Math.ceil(memNeededB / perNodeUsableB - 1e-9);
  const store = c.mode === 'store';
  return {
    mode: c.mode,
    items,
    itemKB,
    hotShare: c.hotShare,
    dataB,
    memNeededB,
    usableB,
    memFit,
    nodesByMem,
    hitRate: (store ? 1 : s.inputs.cacheHitRate) * memFit,
    baseHitRate: store ? 1 : s.inputs.cacheHitRate,
  };
}
