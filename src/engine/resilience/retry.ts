// Retries (DESIGN §4): without backoff, attempts = base·Σ_{k=0..N} f^k in the same tick (f from the
// previous tick). With backoff, failed attempts are scheduled into a 512-slot ring per level with
// delay min(base·mult^(k−1), max) and deterministic jitter spread evenly over [0.5d, 1.5d].
import type { RetryPolicy } from '../../model/types';

export const RETRY_SLOTS = 512;
export const MAX_RETRY_LEVELS = 5;

export function sameTickAmplification(f: number, max: number): number {
  let sum = 0;
  let p = 1;
  for (let k = 0; k <= max; k++) {
    sum += p;
    p *= f;
  }
  return sum;
}

export class RetryRing {
  /** units scheduled per (level − 1, slot) */
  private readonly ring = new Float64Array(MAX_RETRY_LEVELS * RETRY_SLOTS);
  private cursor = 0;
  /** due units per level for the current tick, filled by advance() */
  readonly due = new Float64Array(MAX_RETRY_LEVELS);

  reset(): void {
    this.ring.fill(0);
    this.due.fill(0);
    this.cursor = 0;
  }

  /** Move to the next tick and collect what falls due. */
  advance(): void {
    this.cursor = (this.cursor + 1) % RETRY_SLOTS;
    for (let l = 0; l < MAX_RETRY_LEVELS; l++) {
      const i = l * RETRY_SLOTS + this.cursor;
      this.due[l] = this.ring[i]!;
      this.ring[i] = 0;
    }
  }

  get dueTotal(): number {
    let s = 0;
    for (let l = 0; l < MAX_RETRY_LEVELS; l++) s += this.due[l]!;
    return s;
  }

  /** Schedule `units` failed attempts as retry number `level` (1-based). */
  schedule(level: number, units: number, p: RetryPolicy, dt: number): void {
    if (units <= 0 || level < 1 || level > MAX_RETRY_LEVELS) return;
    const d = Math.min(p.baseMs * p.multiplier ** (level - 1), p.maxDelayMs) / 1000;
    const base = (level - 1) * RETRY_SLOTS;
    if (!p.jitter) {
      const k = Math.min(RETRY_SLOTS - 1, Math.max(1, Math.round(d / dt)));
      this.ring[base + ((this.cursor + k) % RETRY_SLOTS)]! += units;
      return;
    }
    const lo = Math.min(RETRY_SLOTS - 1, Math.max(1, Math.round((0.5 * d) / dt)));
    const hi = Math.min(RETRY_SLOTS - 1, Math.max(lo, Math.round((1.5 * d) / dt)));
    const n = hi - lo + 1;
    for (let k = lo; k <= hi; k++) this.ring[base + ((this.cursor + k) % RETRY_SLOTS)]! += units / n;
  }

  /** Units still waiting (pending retries). */
  pending(): number {
    let s = 0;
    for (let i = 0; i < this.ring.length; i++) s += this.ring[i]!;
    return s;
  }
}
