// Bulkheads (DESIGN §4, R2): concurrency per dependency C_d = attempts/s × min(latency, timeout),
// plus core = served × cpuMs/1000. Pool = nodes × threadsPerNode.
//  - Off: if ΣC > pool everything scales by pool/ΣC ("pool exhausted", Overloaded).
//  - On: each dependency and the core get pool/(n+1); only a dependency over its share fails.

export interface PoolResult {
  /** share of all requests served (bulkheads off) or of core work (on) */
  coreScale: number;
  /** per dependency: share of the requests needing it that get a thread */
  depScale: Float64Array;
  /** per dependency fill (C_d ÷ its share of the pool), for the drawer */
  depFill: Float64Array;
  exhausted: boolean;
}

export function makePoolResult(n: number): PoolResult {
  return { coreScale: 1, depScale: new Float64Array(n).fill(1), depFill: new Float64Array(n), exhausted: false };
}

export function computePool(core: number, deps: Float64Array, pool: number, bulkheadsOn: boolean, out: PoolResult): PoolResult {
  let sum = core;
  let active = 0;
  for (let i = 0; i < deps.length; i++) {
    sum += deps[i]!;
    if (deps[i]! > 0) active++;
  }
  out.exhausted = false;
  if (!bulkheadsOn) {
    const scale = sum > pool && sum > 0 ? pool / sum : 1;
    out.coreScale = scale;
    out.exhausted = scale < 1;
    for (let i = 0; i < deps.length; i++) {
      out.depScale[i] = 1;
      out.depFill[i] = pool > 0 ? deps[i]! / pool : 0;
    }
    return out;
  }
  const share = pool / (active + 1);
  out.coreScale = core > share && core > 0 ? share / core : 1;
  for (let i = 0; i < deps.length; i++) {
    const c = deps[i]!;
    out.depFill[i] = share > 0 ? c / share : 0;
    out.depScale[i] = c > share && c > 0 ? share / c : 1;
    if (out.depScale[i]! < 1) out.exhausted = true;
  }
  return out;
}
