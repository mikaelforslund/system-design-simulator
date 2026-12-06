// Autoscaling (DESIGN §4), evaluated every evalEveryS.
//  - Dampening on: scale out when the sustained average demand utilisation exceeds outAbove and no
//    nodes are pending; new nodes land after scaleUpDelayS. Scale in below inBelow only after
//    cooldownS since the last change.
//  - Dampening off: acts on instantaneous utilisation against the target, ignores pending nodes and
//    removes nodes instantly, so it flaps.
//  - Flapping: ≥ 4 reversals in 10 minutes.
import type { AutoscaleConfig } from '../../model/types';

const MAX_PENDING = 64;
const MAX_REVERSALS = 32;
export const FLAP_WINDOW_S = 600;
export const FLAP_REVERSALS = 4;

export type ScaleAction = { kind: 'out' | 'in' | 'land'; from: number; to: number } | null;

export class Autoscaler {
  /** target node count (active before failures) */
  nodes: number;
  private readonly pendAt = new Float64Array(MAX_PENDING);
  private readonly pendN = new Float64Array(MAX_PENDING);
  private pendCount = 0;
  private nextEval = 0;
  private sumU = 0;
  private nU = 0;
  /** averages of past evaluation intervals, for the sustained window */
  private readonly hist = new Float64Array(256);
  private histLen = 0;
  private histPos = 0;
  private lastChangeT = -Infinity;
  private lastDir = 0;
  private readonly reversals = new Float64Array(MAX_REVERSALS);
  private revCount = 0;
  private revPos = 0;
  flapping = false;

  constructor(nodes: number) {
    this.nodes = nodes;
  }

  reset(nodes: number): void {
    this.nodes = nodes;
    this.pendCount = 0;
    this.nextEval = 0;
    this.sumU = this.nU = 0;
    this.histLen = this.histPos = 0;
    this.lastChangeT = -Infinity;
    this.lastDir = 0;
    this.revCount = this.revPos = 0;
    this.flapping = false;
  }

  get pending(): number {
    let s = 0;
    for (let i = 0; i < this.pendCount; i++) s += this.pendN[i]!;
    return s;
  }

  /** Land nodes whose delay has elapsed. */
  land(t: number): ScaleAction {
    let landed = 0;
    let w = 0;
    for (let i = 0; i < this.pendCount; i++) {
      if (this.pendAt[i]! <= t + 1e-9) landed += this.pendN[i]!;
      else {
        this.pendAt[w] = this.pendAt[i]!;
        this.pendN[w] = this.pendN[i]!;
        w++;
      }
    }
    this.pendCount = w;
    if (landed <= 0) return null;
    const from = this.nodes;
    this.nodes += landed;
    return { kind: 'land', from, to: this.nodes };
  }

  /** Feed one tick's demand utilisation; evaluates every evalEveryS. */
  step(t: number, demandUtil: number, globalTarget: number, cfg: AutoscaleConfig): ScaleAction {
    this.sumU += demandUtil;
    this.nU++;
    if (t + 1e-9 < this.nextEval) return null;
    this.nextEval = t + cfg.evalEveryS;
    const avg = this.nU > 0 ? this.sumU / this.nU : demandUtil;
    this.sumU = this.nU = 0;
    this.hist[this.histPos] = avg;
    this.histPos = (this.histPos + 1) % this.hist.length;
    this.histLen = Math.min(this.histLen + 1, this.hist.length);
    const target = cfg.targetUtil ?? globalTarget;
    const d = cfg.dampening;
    let want = this.nodes;
    if (d.enabled) {
      const k = Math.max(1, Math.min(this.histLen, Math.round(d.sustainS / cfg.evalEveryS)));
      let s = 0;
      for (let i = 1; i <= k; i++) s += this.hist[(this.histPos - i + this.hist.length) % this.hist.length]!;
      const sustained = s / k;
      const effective = this.nodes; // demandUtil is measured against active nodes
      if (sustained > d.outAbove && this.pendCount === 0) want = Math.ceil((effective * sustained) / target - 1e-9);
      else if (sustained < d.inBelow && t - this.lastChangeT >= d.cooldownS && this.pendCount === 0)
        want = Math.ceil((effective * sustained) / target - 1e-9);
    } else {
      // instantaneous, ignores pending nodes
      want = Math.ceil((this.nodes * demandUtil) / target - 1e-9);
    }
    want = Math.max(cfg.min, Math.min(cfg.max, want));
    if (want > this.nodes) {
      const add = want - this.nodes - (d.enabled ? 0 : 0);
      if (this.pendCount < MAX_PENDING && add > 0) {
        this.pendAt[this.pendCount] = t + cfg.scaleUpDelayS;
        this.pendN[this.pendCount] = add;
        this.pendCount++;
      }
      this.direction(t, 1);
      this.lastChangeT = t;
      return { kind: 'out', from: this.nodes, to: want };
    }
    if (want < this.nodes) {
      const from = this.nodes;
      this.nodes = want;
      this.direction(t, -1);
      this.lastChangeT = t;
      return { kind: 'in', from, to: want };
    }
    this.updateFlapping(t);
    return null;
  }

  private direction(t: number, dir: number): void {
    if (this.lastDir !== 0 && dir !== this.lastDir) {
      this.reversals[this.revPos] = t;
      this.revPos = (this.revPos + 1) % MAX_REVERSALS;
      this.revCount = Math.min(this.revCount + 1, MAX_REVERSALS);
    }
    this.lastDir = dir;
    this.updateFlapping(t);
  }

  private updateFlapping(t: number): void {
    let n = 0;
    for (let i = 0; i < this.revCount; i++) if (t - this.reversals[i]! <= FLAP_WINDOW_S) n++;
    this.flapping = n >= FLAP_REVERSALS;
  }

  /** Reversals within the flapping window at time t. */
  reversalsIn(t: number): number {
    let n = 0;
    for (let i = 0; i < this.revCount; i++) if (t - this.reversals[i]! <= FLAP_WINDOW_S) n++;
    return n;
  }
}
