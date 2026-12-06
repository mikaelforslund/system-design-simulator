// FIFO of cohorts in fixed 1 s buckets (DESIGN §4 queue, R17). Up to 4,096 cohorts in a ring;
// when full, the two oldest cohorts merge deterministically. Each cohort holds three kinds of
// unit (writes, jobs, realtime messages); the waiting room uses only the first.
export const MAX_COHORTS = 4096;
export const BUCKET_S = 1;

export class CohortFifo {
  readonly tEnq = new Float64Array(MAX_COHORTS);
  readonly a = new Float64Array(MAX_COHORTS);
  readonly b = new Float64Array(MAX_COHORTS);
  readonly c = new Float64Array(MAX_COHORTS);
  head = 0;
  count = 0;
  depthA = 0;
  depthB = 0;
  depthC = 0;
  /** last dequeue / expiry results */
  outA = 0;
  outB = 0;
  outC = 0;

  get depth(): number {
    return this.depthA + this.depthB + this.depthC;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
    this.depthA = this.depthB = this.depthC = 0;
  }

  private slot(i: number): number {
    return (this.head + i) % MAX_COHORTS;
  }

  push(t: number, a: number, b = 0, c = 0): void {
    if (a + b + c <= 0) return;
    const bucket = Math.floor(t / BUCKET_S) * BUCKET_S;
    if (this.count > 0) {
      const tail = this.slot(this.count - 1);
      if (this.tEnq[tail] === bucket) {
        this.a[tail]! += a;
        this.b[tail]! += b;
        this.c[tail]! += c;
        this.depthA += a;
        this.depthB += b;
        this.depthC += c;
        return;
      }
    }
    if (this.count === MAX_COHORTS) {
      // merge the two oldest cohorts into the second, keeping the older enqueue time
      const h = this.head;
      const n = this.slot(1);
      this.a[n]! += this.a[h]!;
      this.b[n]! += this.b[h]!;
      this.c[n]! += this.c[h]!;
      this.tEnq[n] = this.tEnq[h]!;
      this.head = n;
      this.count--;
    }
    const s = this.slot(this.count);
    this.tEnq[s] = bucket;
    this.a[s] = a;
    this.b[s] = b;
    this.c[s] = c;
    this.count++;
    this.depthA += a;
    this.depthB += b;
    this.depthC += c;
  }

  /** Remove up to `amount` units from the head, FIFO. Results in outA/outB/outC. */
  dequeue(amount: number): number {
    this.outA = this.outB = this.outC = 0;
    let left = amount;
    while (left > 1e-12 && this.count > 0) {
      const h = this.head;
      const tot = this.a[h]! + this.b[h]! + this.c[h]!;
      if (tot <= left + 1e-12) {
        this.outA += this.a[h]!;
        this.outB += this.b[h]!;
        this.outC += this.c[h]!;
        left -= tot;
        this.head = (this.head + 1) % MAX_COHORTS;
        this.count--;
      } else {
        const f = left / tot;
        const da = this.a[h]! * f;
        const db = this.b[h]! * f;
        const dc = this.c[h]! * f;
        this.a[h]! -= da;
        this.b[h]! -= db;
        this.c[h]! -= dc;
        this.outA += da;
        this.outB += db;
        this.outC += dc;
        left = 0;
      }
    }
    this.settle();
    return this.outA + this.outB + this.outC;
  }

  /** Expire cohorts enqueued before t − maxAgeS. Results in outA/outB/outC. */
  expire(t: number, maxAgeS: number): number {
    this.outA = this.outB = this.outC = 0;
    while (this.count > 0 && this.tEnq[this.head]! + BUCKET_S <= t - maxAgeS) {
      const h = this.head;
      this.outA += this.a[h]!;
      this.outB += this.b[h]!;
      this.outC += this.c[h]!;
      this.head = (this.head + 1) % MAX_COHORTS;
      this.count--;
    }
    this.settle();
    return this.outA + this.outB + this.outC;
  }

  private settle(): void {
    this.depthA = Math.max(0, this.depthA - this.outA);
    this.depthB = Math.max(0, this.depthB - this.outB);
    this.depthC = Math.max(0, this.depthC - this.outC);
    if (this.count === 0) this.depthA = this.depthB = this.depthC = 0;
  }

  oldestAge(t: number): number {
    return this.count > 0 ? Math.max(0, t - this.tEnq[this.head]!) : 0;
  }

  /** Enqueue times of the cohorts, oldest first (for FIFO tests). */
  cohortTimes(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.count; i++) out.push(this.tEnq[this.slot(i)]!);
    return out;
  }
}
