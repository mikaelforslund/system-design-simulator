// Animated dots along edges (DESIGN §6): imperative requestAnimationFrame with getPointAtLength,
// outside React. Density = clamp(1 + 2·log10(rate), 0, 12); speed = 40 + 25·log10(rate) px/s.
// With prefers-reduced-motion the canvas shows stroke width instead and no dots run.

export interface DotEdge {
  id: string;
  path: SVGPathElement;
  rate: number;
  color: string;
}

const NS = 'http://www.w3.org/2000/svg';

export function dotCount(rate: number): number {
  if (rate <= 0) return 0;
  return Math.max(0, Math.min(12, Math.round(1 + 2 * Math.log10(rate))));
}

export function dotSpeed(rate: number): number {
  return 40 + 25 * Math.log10(Math.max(1, rate));
}

export class EdgeDotsAnimator {
  private edges: DotEdge[] = [];
  private lens = new Map<string, number>();
  private circles = new Map<string, SVGCircleElement[]>();
  private raf = 0;
  private start = 0;
  /** multiplier from the simulation speed, so dots move faster at 1 day per minute */
  speedFactor = 1;
  running = false;

  constructor(private readonly layer: SVGGElement) {}

  setEdges(edges: DotEdge[]): void {
    this.edges = edges;
    const keep = new Set(edges.map((e) => e.id));
    for (const [id, cs] of this.circles) {
      if (!keep.has(id)) {
        cs.forEach((c) => c.remove());
        this.circles.delete(id);
      }
    }
    for (const e of edges) {
      if (!this.lens.has(e.id)) this.lens.set(e.id, e.path.getTotalLength());
      const want = dotCount(e.rate);
      let cs = this.circles.get(e.id);
      if (!cs) this.circles.set(e.id, (cs = []));
      while (cs.length < want) {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('r', '2.6');
        c.setAttribute('fill', e.color);
        c.setAttribute('pointer-events', 'none');
        this.layer.appendChild(c);
        cs.push(c);
      }
      while (cs.length > want) cs.pop()!.remove();
      cs.forEach((c) => c.setAttribute('fill', e.color));
    }
  }

  private lastT = 0;
  private offset = 0;

  play(): void {
    if (this.running) return;
    this.running = true;
    this.start = performance.now();
    this.offset = this.lastT; // resume from where the dots stopped
    const frame = (now: number) => {
      if (!this.running) return;
      this.lastT = this.offset + (now - this.start) / 1000;
      this.draw(this.lastT);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Draw a static frame (paused): dots stay where they are. */
  private draw(tS: number): void {
    for (const e of this.edges) {
      const cs = this.circles.get(e.id);
      const len = this.lens.get(e.id) ?? 0;
      if (!cs || cs.length === 0 || len <= 0) continue;
      const v = dotSpeed(e.rate) * this.speedFactor;
      for (let k = 0; k < cs.length; k++) {
        const d = (tS * v + (k * len) / cs.length) % len;
        const p = e.path.getPointAtLength(d);
        cs[k]!.setAttribute('cx', p.x.toFixed(1));
        cs[k]!.setAttribute('cy', p.y.toFixed(1));
      }
    }
  }

  /** Draw still dots where they last were (new dots get their place on the path too). */
  placeStatic(): void {
    this.draw(this.lastT);
  }

  dispose(): void {
    this.stop();
    for (const cs of this.circles.values()) cs.forEach((c) => c.remove());
    this.circles.clear();
  }
}
