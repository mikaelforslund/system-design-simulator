// Every reject link is attached: for any set of rejecting cards, each line starts on its card's
// edge, every bus piece joins another piece (no line starting or ending in mid-air), and the whole
// drawing reaches the Rejected box. Red (active) pieces are always fed by a red card's stub.
import { describe, expect, it } from 'vitest';
import { COMPONENT_IDS, type ComponentId } from '../../src/model/ids';
import { CARD_BY_ID, pathPoints, rejectBus, rejectStub } from '../../src/ui/canvas/layout';

type Pt = [number, number];
type Seg = { a: Pt; b: Pt; piece: number };
const E = 0.6;

function onSeg(p: Pt, s: Seg): boolean {
  const [x, y] = p;
  const x1 = Math.min(s.a[0], s.b[0]), x2 = Math.max(s.a[0], s.b[0]);
  const y1 = Math.min(s.a[1], s.b[1]), y2 = Math.max(s.a[1], s.b[1]);
  return x >= x1 - E && x <= x2 + E && y >= y1 - E && y <= y2 + E;
}

const CANDIDATES = COMPONENT_IDS.filter((id) => rejectStub(id, 0));

function draw(ids: ComponentId[], offIds: ReadonlySet<ComponentId> = new Set()) {
  const stubs = ids.map((id, lane) => ({ id, off: offIds.has(id), stub: rejectStub(id, lane)! }));
  const bus = rejectBus(stubs.filter((x) => x.stub.trunk).map((x) => ({ trunk: x.stub.trunk!, y: x.stub.y, active: !x.off })));
  const pieces = [
    ...stubs.map((s) => ({ d: s.stub.d, active: !s.off, start: s.id as ComponentId | null, arrow: !s.stub.trunk })),
    ...bus.map((b) => ({ d: b.d, active: b.active, start: null, arrow: b.arrow })),
  ];
  return pieces;
}

function check(ids: ComponentId[], offIds: ReadonlySet<ComponentId> = new Set()): string[] {
  const problems: string[] = [];
  const pieces = draw(ids, offIds);
  const sink = CARD_BY_ID.get('rejected')!;
  const segs: Seg[] = [];
  const ends: Array<{ first: Pt; last: Pt }> = [];
  pieces.forEach((pc, i) => {
    const p = pathPoints(pc.d) as Pt[];
    for (let k = 1; k < p.length; k++) segs.push({ a: p[k - 1]!, b: p[k]!, piece: i });
    ends.push({ first: p[0]!, last: p[p.length - 1]! });
  });
  const touchesOther = (pt: Pt, i: number) => segs.some((s) => s.piece !== i && onSeg(pt, s));
  const onSink = (pt: Pt) => pt[0] >= sink.x - E && pt[0] <= sink.x + sink.w + E && pt[1] >= sink.y - E && pt[1] <= sink.y + sink.h + E;
  pieces.forEach((pc, i) => {
    const { first, last } = ends[i]!;
    if (pc.start) {
      const g = CARD_BY_ID.get(pc.start === 'partnerApis' ? 'partnerGateway' : pc.start)!;
      const onEdge = Math.abs(first[0] - (g.x + g.w)) < E && first[1] > g.y && first[1] < g.y + g.h;
      if (!onEdge) problems.push(`${pc.start}: line does not start on the card's right edge (${first})`);
    } else if (!touchesOther(first, i)) problems.push(`bus piece ${pc.d}: starts in mid-air`);
    if (!(onSink(last) || touchesOther(last, i))) problems.push(`${pc.start ?? 'bus ' + pc.d}: ends in mid-air (${last})`);
  });
  // red pieces must be fed by a red line: walk from active stubs over touching segments
  const lit = new Set<number>(pieces.flatMap((pc, i) => (pc.start && pc.active ? [i] : [])));
  for (let changed = true; changed; ) {
    changed = false;
    pieces.forEach((pc, i) => {
      if (lit.has(i) || !pc.active) return;
      if ([...lit].some((j) => touchesOther(ends[i]!.first, i) && segs.some((s) => s.piece === j && onSeg(ends[i]!.first, s)))) {
        lit.add(i);
        changed = true;
      }
    });
  }
  pieces.forEach((pc, i) => {
    if (pc.active && !lit.has(i)) problems.push(`red piece ${pc.d} is not fed by a rejecting card`);
  });
  if (!pieces.some((pc) => pc.arrow)) problems.push('nothing reaches the Rejected box');
  return problems;
}

describe('reject links are always attached', () => {
  it('each card alone', () => {
    for (const id of CANDIDATES) expect(check([id]), id).toEqual([]);
  });
  it('every pair of cards (all combinations of columns and rows)', () => {
    for (let i = 0; i < CANDIDATES.length; i++)
      for (let j = i + 1; j < CANDIDATES.length; j++) expect(check([CANDIDATES[i]!, CANDIDATES[j]!]), `${CANDIDATES[i]} + ${CANDIDATES[j]}`).toEqual([]);
  });
  it('every pair with one of them off (greyed)', () => {
    for (let i = 0; i < CANDIDATES.length; i++)
      for (let j = 0; j < CANDIDATES.length; j++)
        if (i !== j) expect(check([CANDIDATES[i]!, CANDIDATES[j]!], new Set([CANDIDATES[j]!])), `${CANDIDATES[i]} + ${CANDIDATES[j]} (off)`).toEqual([]);
  });
  it('all cards together', () => {
    expect(check([...CANDIDATES])).toEqual([]);
  });
  it('the Rate limiter case: only the cache rejects', () => {
    expect(check(['cache'])).toEqual([]);
  });
});
