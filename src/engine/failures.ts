// Failure injection constants and helpers (DESIGN §4 "Failure injection", R9).
import type { FailureEvent, RetryPolicy } from '../model/types';

/** slowDependency: latency × 10 and 20% errors (spec "Failure injection"). */
export const SLOW_LATENCY_MULT = 10;
export const SLOW_ERROR_RATE = 0.2;
/** slowDependency lasts 300 s unless the event gives a duration. */
export const SLOW_DEFAULT_DURATION_S = 300;
/** killZone removes round(nodes / 3) on every card with zones = 3. */
export const ZONE_SHARE = 1 / 3;
/** retryStorm: clients retry 3 times without backoff. */
export const RETRY_STORM_POLICY: RetryPolicy = {
  max: 3,
  backoff: false,
  baseMs: 100,
  multiplier: 2,
  jitter: false,
  maxDelayMs: 10000,
};

/** The duration a failure lasts, in simulated seconds (null = until restored). */
export function failureDuration(f: FailureEvent): number | null {
  if (f.kind === 'slowDependency') return f.durationS ?? SLOW_DEFAULT_DURATION_S;
  return f.durationS;
}
