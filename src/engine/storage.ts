// Storage with retention (DESIGN §4, B5): storage(t) = Wc(t) − Wc(t − retention), where Wc is the
// cumulative bytes written. Wc is sampled into a ring at a fixed interval (retention ÷ 4096, at
// least 1 s) and interpolated linearly, so storage grows and then stays flat once the retention
// window is reached. Retention 0 stores nothing.
export class StoreAccumulator {
  private readonly ring: Float64Array;
  private readonly interval: number;
  private lastK = 0;
  private lastT = 0;
  cumulative = 0;

  constructor(readonly retentionS: number) {
    this.interval = Math.max(1, retentionS / 4096);
    this.ring = new Float64Array(retentionS > 0 ? Math.ceil(retentionS / this.interval) + 4 : 1);
  }

  reset(): void {
    this.cumulative = 0;
    this.lastK = 0;
    this.lastT = 0;
    this.ring.fill(0);
  }

  /** Add `bytes` written at a constant rate between t0 and t1. */
  add(t0: number, t1: number, bytes: number): void {
    if (this.retentionS <= 0) return;
    const before = this.cumulative;
    this.cumulative += bytes;
    const kEnd = Math.floor(t1 / this.interval + 1e-9);
    for (let j = this.lastK + 1; j <= kEnd; j++) {
      const tj = j * this.interval;
      const f = t1 > t0 ? Math.min(1, Math.max(0, (tj - t0) / (t1 - t0))) : 1;
      this.ring[j % this.ring.length] = before + bytes * f;
    }
    if (kEnd > this.lastK) this.lastK = kEnd;
    this.lastT = t1;
  }

  private sampleAt(x: number): number {
    if (x <= 0) return 0;
    const k = Math.floor(x / this.interval);
    if (k >= this.lastK) {
      const tk = this.lastK * this.interval;
      const a = this.ring[this.lastK % this.ring.length]!;
      if (this.lastT <= tk) return a;
      return a + ((this.cumulative - a) * (x - tk)) / (this.lastT - tk);
    }
    const a = this.ring[k % this.ring.length]!;
    const b = this.ring[(k + 1) % this.ring.length]!;
    return a + (b - a) * (x / this.interval - k);
  }

  /** Bytes currently stored at time t (the time of the last add). */
  stored(t: number): number {
    if (this.retentionS <= 0) return 0;
    return Math.max(0, this.cumulative - this.sampleAt(t - this.retentionS));
  }
}
