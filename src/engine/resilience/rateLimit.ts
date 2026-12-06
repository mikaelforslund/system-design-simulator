// Rate limiting (DESIGN §4 gateway, externals): token buckets and the per-user limit model.

/** Token bucket: refills at `rate`/s up to `burst` tokens; starts full. */
export class TokenBucket {
  tokens: number;
  constructor(
    public rate: number,
    public burst: number,
  ) {
    this.tokens = burst;
  }
  configure(rate: number, burst: number): void {
    this.rate = rate;
    this.burst = burst;
    if (this.tokens > burst) this.tokens = burst;
  }
  reset(): void {
    this.tokens = this.burst;
  }
  /** Returns the allowed rate for a demand rate over dt seconds. */
  take(demandRate: number, dt: number): number {
    if (dt <= 0) return Math.min(demandRate, this.rate);
    this.tokens = Math.min(this.burst, this.tokens + this.rate * dt);
    const got = Math.min(demandRate * dt, this.tokens);
    this.tokens -= got;
    return got / dt;
  }
  get fill(): number {
    return this.burst > 0 ? this.tokens / this.burst : 0;
  }
}

/**
 * Per-user limit (DESIGN §4 gateway): U = dau·activeShare active users; average rate r = D·60/U per
 * minute; heavy users (share h) send m·r, the rest rn = r(1 − h·m)/(1 − h). Returns the rejected
 * rate (req/s) = U/60·[h·max(0, m·r − Lu) + (1 − h)·max(0, rn − Lu)].
 */
export function perUserRejected(
  demandRps: number,
  activeUsers: number,
  heavyShare: number,
  heavyMult: number,
  limitPerMin: number,
): number {
  if (activeUsers <= 0 || demandRps <= 0) return 0;
  const r = (demandRps * 60) / activeUsers;
  const h = Math.min(Math.max(heavyShare, 0), 0.999999);
  const rn = Math.max(0, (r * (1 - h * heavyMult)) / (1 - h));
  const rej = (activeUsers / 60) * (h * Math.max(0, heavyMult * r - limitPerMin) + (1 - h) * Math.max(0, rn - limitPerMin));
  return Math.min(rej, demandRps);
}
