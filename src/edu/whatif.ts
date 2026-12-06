// What-if numbers for the bottleneck's second fix (§8.3): apply one change to a copy of the
// scenario and recompute the static plan (calc/loads.ts) to show where the card would land.
import { computeStaticLoads } from '../calc/loads';
import { CARD_NAMES } from '../content/names';
import type { ComponentId } from '../model/ids';
import { cloneScenario } from '../model/defaults';
import type { Scenario } from '../model/types';

const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

interface Change {
  label: string;
  apply(s: Scenario): void;
}

function candidates(s: Scenario, id: ComponentId): Change[] {
  const c = s.components;
  const out: Change[] = [];
  const readSide: ComponentId[] = ['app', 'primaryDb', 'replicas', 'gateway'];
  if (readSide.includes(id) && !c.cache.enabled) out.push({ label: 'turn on the cache', apply: (x) => void (x.components.cache.enabled = true) });
  if (id === 'primaryDb' && !c.replicas.enabled) out.push({ label: 'turn on read replicas (2 nodes)', apply: (x) => {
    x.components.replicas.enabled = true;
    x.components.replicas.nodes = Math.max(2, x.components.replicas.nodes);
  } });
  if ((id === 'gateway' || id === 'app' || id === 'edgeNetwork') && !c.cdn.enabled) out.push({ label: 'turn on the CDN', apply: (x) => void (x.components.cdn.enabled = true) });
  const n = c[id].nodes;
  if (c[id].capacityPerNode !== null) out.push({ label: `go from ${n} to ${n * 2} nodes`, apply: (x) => void (x.components[id].nodes = n * 2) });
  return out;
}

/** "turn on the cache: 80% hit brings Read replicas to 42% (now 150%)", or null when nothing helps. */
export function whatIfFix(s: Scenario, id: ComponentId): string | null {
  const base = computeStaticLoads(s).components[id].demandUtil;
  if (base === null) return null;
  for (const ch of candidates(s, id)) {
    const t = cloneScenario(s);
    ch.apply(t);
    const L = computeStaticLoads(t);
    const after = L.components[id].demandUtil;
    if (after === null || after >= base - 0.01) continue;
    const hit = t.components.cache.enabled && !s.components.cache.enabled && L.cache.hitRate > 0 ? `: ${Math.round(L.cache.hitRate * 100)}% hit` : '';
    return `what if you ${ch.label}${hit}? ${CARD_NAMES[id]} would be at ${pct(after)} of capacity (planned now ${pct(base)})`;
  }
  return null;
}
