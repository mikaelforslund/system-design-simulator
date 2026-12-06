// Teaching latency model (DESIGN §4 "Latency"): queueing delay rises as base ÷ (1 − u), capped at
// the caller's timeout; p99 = k·p50 with k = 3 below 70% utilisation, rising linearly to 10 at 100%.

export function hopP50(baseMs: number, util: number, capMs: number = Infinity): number {
  const u = Math.min(Math.max(util, 0), 0.99);
  return Math.min(baseMs / (1 - u), capMs);
}

export function p99Factor(util: number): number {
  if (util < 0.7) return 3;
  return 3 + (7 * (Math.min(util, 1) - 0.7)) / 0.3;
}

/**
 * Piecewise-linear survival S(x) = share of calls slower than x: 1 at 0, 0.5 at p50, 0.01 at p99,
 * 0 at 2·p99. The timed-out share for timeout T is S(T).
 */
export function survival(xMs: number, p50: number, p99: number): number {
  if (!(xMs > 0)) return 1;
  if (p50 <= 0) return 0;
  if (xMs <= p50) return 1 - (0.5 * xMs) / p50;
  if (xMs <= p99) return 0.5 - (0.49 * (xMs - p50)) / Math.max(p99 - p50, 1e-9);
  if (xMs <= 2 * p99) return 0.01 - (0.01 * (xMs - p99)) / Math.max(p99, 1e-9);
  return 0;
}
