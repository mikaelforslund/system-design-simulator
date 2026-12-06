// Circuit breaker (DESIGN §4): a 100-slot window ring over windowS. Closed → open when calls ≥
// minCalls and the failure share exceeds the threshold. Open fails fast (0 ms, no load) for openS.
// Half-open lets probeShare through for halfOpenS, then closes or reopens.
import type { BreakerConfig } from '../../model/types';

export type BreakerState = 'closed' | 'open' | 'halfOpen';
export const BREAKER_SLOTS = 100;

export class Breaker {
  state: BreakerState = 'closed';
  until = 0;
  private readonly calls = new Float64Array(BREAKER_SLOTS);
  private readonly fails = new Float64Array(BREAKER_SLOTS);
  private slot = -1;
  private sumCalls = 0;
  private sumFails = 0;
  private probeCalls = 0;
  private probeFails = 0;

  reset(): void {
    this.state = 'closed';
    this.until = 0;
    this.calls.fill(0);
    this.fails.fill(0);
    this.slot = -1;
    this.sumCalls = this.sumFails = this.probeCalls = this.probeFails = 0;
  }

  /**
   * Share of calls allowed through at time t (1 closed, 0 open, probeShare half-open).
   * Returns a transition message when the state changes, via `onChange`.
   */
  gate(t: number, cfg: BreakerConfig, onChange: (to: BreakerState) => void): number {
    if (!cfg.enabled) {
      if (this.state !== 'closed') this.reset();
      return 1;
    }
    if (this.state === 'open' && t >= this.until - 1e-9) {
      this.state = 'halfOpen';
      this.until = t + cfg.halfOpenS;
      this.probeCalls = this.probeFails = 0;
      onChange('halfOpen');
    }
    if (this.state === 'open') return 0;
    if (this.state === 'halfOpen') return cfg.probeShare;
    return 1;
  }

  /** Record calls and failures (units) made at time t, then evaluate transitions. */
  record(t: number, calls: number, fails: number, cfg: BreakerConfig, onChange: (to: BreakerState) => void): void {
    if (!cfg.enabled) return;
    if (this.state === 'halfOpen') {
      this.probeCalls += calls;
      this.probeFails += fails;
      if (t >= this.until - 1e-9) {
        const share = this.probeCalls > 0 ? this.probeFails / this.probeCalls : 0;
        if (share > cfg.errorThreshold) this.open(t, cfg, onChange);
        else {
          this.state = 'closed';
          this.clearWindow();
          onChange('closed');
        }
      }
      return;
    }
    if (this.state === 'open') return;
    const slotDur = cfg.windowS / BREAKER_SLOTS;
    const s = Math.floor(t / slotDur + 1e-9);
    if (s !== this.slot) {
      // clear every slot passed since the last record
      const steps = this.slot < 0 ? BREAKER_SLOTS : Math.min(BREAKER_SLOTS, s - this.slot);
      for (let k = 1; k <= steps; k++) {
        const i = (((this.slot + k) % BREAKER_SLOTS) + BREAKER_SLOTS) % BREAKER_SLOTS;
        this.sumCalls -= this.calls[i]!;
        this.sumFails -= this.fails[i]!;
        this.calls[i] = 0;
        this.fails[i] = 0;
      }
      this.slot = s;
    }
    const i = ((s % BREAKER_SLOTS) + BREAKER_SLOTS) % BREAKER_SLOTS;
    this.calls[i]! += calls;
    this.fails[i]! += fails;
    this.sumCalls += calls;
    this.sumFails += fails;
    if (this.sumCalls >= cfg.minCalls && this.sumFails / this.sumCalls > cfg.errorThreshold) this.open(t, cfg, onChange);
  }

  private open(t: number, cfg: BreakerConfig, onChange: (to: BreakerState) => void): void {
    this.state = 'open';
    this.until = t + cfg.openS;
    this.clearWindow();
    onChange('open');
  }

  private clearWindow(): void {
    this.calls.fill(0);
    this.fails.fill(0);
    this.sumCalls = this.sumFails = 0;
    this.slot = -1;
  }
}
