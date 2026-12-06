// Reject lines run in their own trunks and bus: they never share a segment with another edge, and
// never pass through a card.
import { describe, expect, it } from 'vitest';
import { COMPONENT_IDS, type ComponentId } from '../../src/model/ids';
import { defaultEdges } from '../../src/model/defaults';
import { CARDS, CARD_BY_ID, edgePath, pathPoints, rejectBus, rejectPath, rejectStub } from '../../src/ui/canvas/layout';

type Seg = { x1: number; y1: number; x2: number; y2: number };
function segs(d: string): Seg[] {
  const out: Seg[] = [];
  for (const sub of d.split(/(?=M)/).filter(Boolean)) {
    const p = pathPoints(sub);
    for (let i = 1; i < p.length; i++) out.push({ x1: p[i - 1]![0], y1: p[i - 1]![1], x2: p[i]![0], y2: p[i]![1] });
  }
  return out;
}
const E = 0.5;
function shared(a: Seg, b: Seg): boolean {
  const av = Math.abs(a.x1 - a.x2) < E;
  const bv = Math.abs(b.x1 - b.x2) < E;
  if (av && bv && Math.abs(a.x1 - b.x1) < E) {
    const lo = Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2));
    const hi = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2));
    return hi - lo > E;
  }
  const ah = Math.abs(a.y1 - a.y2) < E;
  const bh = Math.abs(b.y1 - b.y2) < E;
  if (ah && bh && Math.abs(a.y1 - b.y1) < E) {
    const lo = Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2));
    const hi = Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2));
    return hi - lo > E;
  }
  return false;
}
function throughCard(s: Seg, own: string): string | null {
  for (const c of CARDS) {
    if (c.id === own || c.id === 'rejected') continue;
    const x1 = Math.min(s.x1, s.x2), x2 = Math.max(s.x1, s.x2), y1 = Math.min(s.y1, s.y2), y2 = Math.max(s.y1, s.y2);
    if (x2 > c.x + E && x1 < c.x + c.w - E && y2 > c.y + E && y1 < c.y + c.h - E) return c.id;
  }
  return null;
}

const ids = COMPONENT_IDS.filter((id) => rejectStub(id) !== null) as ComponentId[];
const all = ids.flatMap((id, lane) => {
  const s = rejectStub(id, lane)!;
  return [{ id, d: s.d }];
});
const bus = rejectBus(
  ids.map((id) => rejectStub(id)!).filter((s) => s.trunk).map((s) => ({ trunk: s.trunk!, y: s.y, active: true })),
);

describe('reject routing', () => {
  const edges = defaultEdges().map((e) => ({ id: e.id, d: edgePath(e.id, e.path) })).filter((e) => e.d);
  const rejects = [...all, ...bus.map((b) => ({ id: `bus-${b.key}`, d: b.d }))];

  it('reject paths never share a segment with any non-reject edge path', () => {
    const hits: string[] = [];
    for (const r of rejects)
      for (const e of edges)
        for (const a of segs(r.d)) for (const b of segs(e.d)) if (shared(a, b)) hits.push(`${r.id} × ${e.id}`);
    expect(hits).toEqual([]);
  });

  it('reject paths never run through a card', () => {
    const hits: string[] = [];
    for (const r of rejects) {
      const own = r.id.startsWith('bus-') ? '' : (CARD_BY_ID.has(r.id as ComponentId) ? r.id : 'partnerGateway');
      for (const s of segs(r.d)) {
        const c = throughCard(s, own);
        if (c) hits.push(`${r.id} through ${c}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('every system card reaches the box through one arrow at its left side; externals at its right side', () => {
    const sink = CARD_BY_ID.get('rejected')!;
    for (const id of ids) {
      const p = pathPoints(rejectPath(id, 0).split(/(?=M)/).pop()!);
      const [x] = p[p.length - 1]!;
      const ext = CARD_BY_ID.get(id)?.col === 3 || id === 'partnerApis';
      expect(x, id).toBeCloseTo(ext ? sink.x + sink.w : sink.x, 0);
    }
    expect(bus.filter((b) => b.arrow)).toHaveLength(1);
  });
});
