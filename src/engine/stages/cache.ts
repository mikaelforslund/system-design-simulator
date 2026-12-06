// Cache (DESIGN §4): hit = (store ? 1 : cacheHitRate) × residency × memFit, memFit = min(1, usable ÷
// hot-set memory) in both modes (LRU approximation; overrides amendment B3's advisory memory).
// Excess ops are Overloaded. Store mode absorbs writes; booking holds go to the cache and only
// holdConfirmShare of writes continue to the primary. The cache starts warm.
import { IDX, RIDX, reject, serveUnits, type Sim } from '../state';

export function cache(sim: Sim): void {
  const { c, st, f, s } = sim;
  const i = IDX.cache;
  const cs = s.components.cache.settings;
  const origin = s.components.cdn.settings.origin;
  const reads = f.appD + (origin === 'app' ? f.appS : 0);
  f.objReads = origin === 'objectStore' ? f.appS : 0;
  const on = c.on[i] === 1;
  const store = on && cs.mode === 'store';
  const holds = on && c.on[IDX.app] === 1 && s.components.app.settings.slotHoldsInCache;
  f.holds = holds;
  const cacheWrites = on && (cs.writeThrough || store || holds) ? f.appW : 0;
  const ops = reads + cacheWrites;
  st.inRps[i] = ops;
  st.reads[i] = reads;
  st.writes[i] = cacheWrites;
  if (!on) {
    st.cacheMemFit = 1;
    st.pass[i] = reads;
    f.cacheHits = 0;
    f.cacheMisses = reads;
    f.writesOut = f.appW;
    return;
  }
  const nodes = st.nodesActive[i]!;
  const cap = nodes * c.capPerNode[i]!;
  const u = cap > 0 ? ops / cap : ops > 0 ? Infinity : 0;
  const a = u > 1 ? 1 / u : 1;
  const rejReads = reads * (1 - a);
  const rejWrites = cacheWrites * (1 - a);
  reject(sim, i, RIDX.overloaded, rejReads + rejWrites, rejReads + (store || holds ? rejWrites : 0), true);
  const sReads = reads * a;
  const sWrites = cacheWrites * a;
  const usable = nodes * c.cachePerNodeUsableB;
  const memFit = c.cacheMemNeededB > 0 ? Math.min(1, usable / c.cacheMemNeededB) : 1;
  const baseHit = store ? 1 : s.inputs.cacheHitRate;
  const hit = baseHit * memFit * st.residency[i]!;
  st.cacheMemFit = memFit;
  st.cacheBaseHit = baseHit;
  f.cacheHits = sReads * hit;
  f.cacheMisses = sReads - f.cacheHits;
  serveUnits(sim, f.cacheHits);
  if (store) {
    serveUnits(sim, sWrites);
    f.writesOut = 0;
  } else if (holds) {
    const confirm = s.components.app.settings.holdConfirmShare;
    serveUnits(sim, sWrites * (1 - confirm));
    f.writesOut = sWrites * confirm;
  } else if (cs.writeThrough) {
    f.writesOut = sWrites;
  } else {
    f.writesOut = f.appW;
  }
  st.served[i] = sReads + sWrites;
  st.out[i] = f.cacheMisses;
  st.cap[i] = cap;
  const memU = usable > 0 ? c.cacheMemNeededB / usable : c.cacheMemNeededB > 0 ? Infinity : 0;
  st.demandUtil[i] = Math.max(u, memU);
  st.util[i] = Math.min(u, 1);
  st.satBy[i] = memU > u ? 1 : 0;
  st.hitRate[i] = hit;
  st.memGB[i] = Math.min(c.cacheMemNeededB, usable) / 1e9;
  st.memNeedGB = c.cacheMemNeededB / 1e9;
  st.memCapGB[i] = usable / 1e9;
}
