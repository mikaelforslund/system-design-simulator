// Timeouts (DESIGN §4 "Resilience"): the timed-out share is S(timeout) from the piecewise-linear
// survival curve; the caller's thread is held for min(latency, timeout).
import { survival } from '../latency';

export function timedOutShare(timeoutMs: number | null, p50: number, p99: number): number {
  if (timeoutMs === null) return 0;
  return survival(timeoutMs, p50, p99);
}

export function heldMs(latencyMs: number, timeoutMs: number | null): number {
  return timeoutMs === null ? latencyMs : Math.min(latencyMs, timeoutMs);
}
