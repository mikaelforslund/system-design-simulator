// Canvas geometry (DESIGN §2 canvas table, amendment B7): card positions and edge paths come from
// superset-architecture.svg and are scaled uniformly by x × 1.5 (was 1.3; widened by user request so card text fits), y × 1.8. Reject arrows run in
// dedicated trunks and a bus (rejectStub/rejectBus); app→external lines are offset 6 px from the workers' lines.
import type { ComponentId } from '../../model/ids';

/** B7 scaled x × 1.3; widened to 1.5 so every card's text fits (user request). Relative positions are kept. */
export const SX = 1.5;
export const SY = 1.8;
/**
 * The viewBox is the diagram's bounding box (user request: crop empty margins so the diagram fills
 * the canvas): from the system boundary's left edge to the external reject lanes, and from the top
 * of the clients card to the bottom of the boundary. VIEW_H is the bottom y coordinate.
 */
export const VIEW_X = Math.round(10 * SX - 4); // room for the app → analytics route on the far left (x 14)
export const VIEW_W = Math.round(744 * SX + 16) - VIEW_X;
export const VIEW_Y = Math.round(64 * SY - 6);
export const VIEW_H = Math.round(548 * SY + 4);

export type CardStyle = 'clients' | 'blue' | 'green' | 'beige' | 'external' | 'rejected';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CardGeom extends Box {
  id: ComponentId | 'rejected';
  style: CardStyle;
  /** column for gutter routing: 0, 1, 2 (system), 3 (external) */
  col: number;
}

const raw: Array<[ComponentId | 'rejected', number, number, number, number, CardStyle, number]> = [
  ['clients', 40, 64, 464, 40, 'clients', 0],
  ['edgeNetwork', 548, 64, 188, 40, 'external', 3],
  ['cdn', 40, 150, 140, 44, 'blue', 0],
  ['waitingRoom', 202, 150, 140, 44, 'blue', 1],
  ['rtEdge', 364, 150, 140, 44, 'blue', 2],
  ['gateway', 40, 226, 464, 40, 'blue', 0],
  ['app', 40, 298, 140, 44, 'blue', 0],
  ['queue', 202, 298, 140, 44, 'blue', 1],
  ['workers', 364, 298, 140, 44, 'blue', 2],
  ['cache', 40, 374, 140, 44, 'green', 0],
  ['primaryDb', 202, 374, 140, 44, 'green', 1],
  ['replicas', 364, 374, 140, 44, 'green', 2],
  ['objectStore', 40, 438, 140, 44, 'green', 0],
  ['auditLog', 202, 438, 140, 44, 'green', 1],
  ['analytics', 364, 438, 140, 44, 'green', 2],
  ['observability', 40, 500, 464, 32, 'beige', 0],
  ['identity', 548, 150, 188, 40, 'external', 3],
  ['profileApi', 548, 196, 188, 40, 'external', 3],
  ['partnerGateway', 548, 242, 188, 40, 'external', 3],
  ['push', 548, 288, 188, 40, 'external', 3],
  ['smsEmail', 548, 334, 188, 40, 'external', 3],
  ['payments', 548, 380, 188, 40, 'external', 3],
  ['llm', 548, 426, 188, 40, 'external', 3],
  ['rejected', 548, 494, 188, 38, 'rejected', 3],
];

export const CARDS: CardGeom[] = raw.map(([id, x, y, w, h, style, col]) => ({
  id,
  x: x * SX,
  y: y * SY,
  w: w * SX,
  h: h * SY,
  style,
  col,
}));

export const CARD_BY_ID = new Map(CARDS.map((c) => [c.id, c]));

/** partnerApis has no card of its own: it is a badge inside the partner gateway card. */
export const BADGE_HOST: Partial<Record<ComponentId, ComponentId>> = { partnerApis: 'partnerGateway' };

export const BOUNDARY: Box = { x: 24 * SX, y: 120 * SY, w: 496 * SX, h: 428 * SY };

/** Scale an absolute M/H/V/L path from SVG coordinates. */
export function scalePath(d: string): string {
  return d.replace(/([MLHV])\s*([-\d.]+)(?:[ ,]([-\d.]+))?/g, (_m, cmd: string, a: string, b?: string) => {
    const x = Number(a);
    if (cmd === 'H') return `H${r(x * SX)}`;
    if (cmd === 'V') return `V${r(x * SY)}`;
    return `${cmd}${r(x * SX)} ${r(Number(b) * SY)}`;
  });
}

const r = (v: number) => Math.round(v * 10) / 10;

/**
 * Edge paths in SVG coordinates. These replace the provisional placeholders in model/defaults and
 * apply R15's 6 px offset for app→external lines (x 530 → 524, plus a separate horizontal lane).
 */
const PATH_OVERRIDES: Record<string, string> = {
  'clients-edge': 'M504 84H546',
  'clients-gw': 'M190 104V112H196V224',
  'edge-cdn': 'M642 104V116H110V148',
  'edge-wr': 'M642 104V116H272V148',
  'edge-rt': 'M642 104V116H434V148',
  'edge-gw': 'M642 104V116H516V236H506',
  'workers-delivered': 'M480 298V290H516V286',
  // app → externals: a lane at x 530, 6 left of the workers' lane (536), entering each card 6 above
  // the workers' line (identity: below the gateway's login line at 168)
  'app-identity': 'M150 298V284H530V180H546',
  'app-profileApi': 'M150 298V284H530V208H546',
  'app-partnerGateway': 'M150 298V284H530V254H546',
  'app-push': 'M150 298V284H530V300H546',
  'app-smsEmail': 'M150 298V284H530V346H546',
  'app-payments': 'M150 298V284H530V392H546',
  'app-llm': 'M150 298V284H530V438H546',
  // leaves App services high on its left side and runs well outside the app → object store route (x 32),
  // under the bottom row, so the two never overlap or run alongside
  'app-analytics': 'M40 306H14V491H434V484',
};

export function edgePath(id: string, svgPath: string): string {
  const d = PATH_OVERRIDES[id] ?? svgPath;
  return d ? scalePath(d) : '';
}

/**
 * Reject routing (user request: tidy, never on top of another edge). System cards leave their right
 * edge at 70% height into a dedicated reject trunk: x 186 (left gutter, column 0), x 353 (middle
 * gutter, column 1) or x 508 (right of column 2, also the wide cards). No other edge runs on these
 * lines. The left/middle trunks drop to a bus at y 495 (between the bottom row and Observability) that
 * joins the right trunk, which enters the Rejected box once, at its left side (y 513). External cards
 * keep their own bus on the right of the external column, entering the box from the right.
 */
export const REJECT_TRUNK = { A: 186, B: 353, C: 519 } as const; // C sits between the rt→queue (514) and gateway→identity (524) lanes, clear of stacked-node layers
export type RejectTrunk = keyof typeof REJECT_TRUNK;
const BUS_Y = 495;
const TOP_GAP_Y = 210;
/** where a reject line leaves its card's right edge: 70% down (clear of the edges leaving at mid-height) */
const EXIT_AT = 0.7;

export interface RejectStub {
  /** path from the card to its trunk (system cards) or all the way to the box (external cards) */
  d: string;
  /** undefined for external cards (their path is complete) */
  trunk?: RejectTrunk;
  /** y where the stub meets its trunk (SVG coordinates) */
  y: number;
}

export function rejectStub(id: ComponentId, lane = 0): RejectStub | null {
  const g = CARD_BY_ID.get(BADGE_HOST[id] ?? id);
  const sink = CARD_BY_ID.get('rejected')!;
  if (!g) return null;
  const sy = sink.y + sink.h / 2;
  if (g.col === 3) {
    const x = 744 * SX + (lane % 4) * 3;
    return { d: `M${r(g.x + g.w)} ${r(g.y + g.h / 2)}H${r(x)}V${r(sy)}H${r(sink.x + sink.w)}`, y: sy };
  }
  const wide = g.w > 300 * SX; // clients, gateway, observability
  const y = r(g.y + g.h * EXIT_AT);
  // the top row sits above the full-width gateway: its left/middle cards run right in the gap
  // under the row (y 210) to the right trunk
  if (!wide && g.col < 2 && g.y < CARD_BY_ID.get('gateway')!.y) {
    const gx = r(REJECT_TRUNK[g.col === 0 ? 'A' : 'B'] * SX);
    const gapY = r(TOP_GAP_Y * SY);
    return { d: `M${r(g.x + g.w)} ${y}H${gx}V${gapY}H${r(REJECT_TRUNK.C * SX)}`, trunk: 'C', y: gapY };
  }
  const trunk: RejectTrunk = wide ? 'C' : g.col === 0 ? 'A' : g.col === 1 ? 'B' : 'C';
  const x = r(REJECT_TRUNK[trunk] * SX);
  // below the box entry (Observability): climb the trunk to the entry so the bus has one arrow
  const below = trunk === 'C' && y > sy;
  return { d: `M${r(g.x + g.w)} ${y}H${x}${below ? `V${r(sy)}` : ''}`, trunk, y: below ? r(sy) : y };
}

/**
 * The shared trunks and bus for the system cards that reject, as pieces coloured by whether any
 * active (non-greyed) card feeds them. The last piece carries the single arrow into the box.
 */
export function rejectBus(feeds: Array<{ trunk: RejectTrunk; y: number; active: boolean }>): Array<{ key: string; d: string; active: boolean; arrow: boolean }> {
  if (feeds.length === 0) return [];
  const sink = CARD_BY_ID.get('rejected')!;
  const sy = r(sink.y + sink.h / 2);
  const busY = r(BUS_Y * SY);
  const X = (t: RejectTrunk) => r(REJECT_TRUNK[t] * SX);
  const of = (t: RejectTrunk) => feeds.filter((f) => f.trunk === t);
  const any = (fs: typeof feeds) => fs.some((f) => f.active);
  const minY = (fs: typeof feeds) => Math.min(...fs.map((f) => f.y));
  const out: Array<{ key: string; d: string; active: boolean; arrow: boolean }> = [];
  const A = of('A');
  const B = of('B');
  const Cup = of('C').filter((f) => f.y < sy);
  // A vertical trunk piece from its highest feed down to `toY`: grey from the highest feed, red
  // only from the highest rejecting (active) feed, so red never starts above the card feeding it.
  const trunk = (key: string, x: number, fs: typeof feeds, toY: number) => {
    if (!fs.length) return;
    const top = minY(fs);
    const act = fs.filter((f) => f.active);
    const actTop = act.length ? minY(act) : Infinity;
    if (top < actTop && top < toY) out.push({ key: `${key}-off`, d: `M${x} ${top}V${Math.min(toY, actTop)}`, active: false, arrow: false });
    if (actTop < toY) out.push({ key, d: `M${x} ${actTop}V${toY}`, active: true, arrow: false });
  };
  trunk('A', X('A'), A, busY);
  if (A.length) out.push({ key: 'A-bus', d: `M${X('A')} ${busY}H${X('B')}`, active: any(A), arrow: false });
  trunk('B', X('B'), B, busY);
  if (A.length || B.length) out.push({ key: 'AB', d: `M${X('B')} ${busY}H${X('C')}`, active: any(A) || any(B), arrow: false });
  trunk('C', X('C'), Cup.filter((f) => f.y < busY), busY);
  // the lower trunk starts at the bus, or higher only where a right-column card joins it
  const mid = [...A, ...B, ...Cup];
  if (mid.length) {
    const lower = [...A, ...B].map((f) => ({ ...f, y: busY }));
    trunk('C2', X('C'), [...lower, ...Cup.map((f) => ({ ...f, y: Math.max(f.y, busY) }))], sy);
  }
  out.push({ key: 'in', d: `M${X('C')} ${sy}H${r(sink.x)}`, active: any(feeds), arrow: true });
  return out;
}

/** Full reject path from a card to the box (stub + its share of the bus); used by tests. */
export function rejectPath(id: ComponentId, lane: number): string {
  const s = rejectStub(id, lane);
  if (!s) return '';
  if (!s.trunk) return s.d;
  return [s.d, ...rejectBus([{ trunk: s.trunk, y: s.y, active: true }]).map((p) => p.d)].join('');
}

/** Points of an absolute M/H/V/L path. */
export function pathPoints(d: string): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  let x = 0;
  let y = 0;
  const re = /([MLHV])\s*([-\d.]+)(?:[ ,]([-\d.]+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    const cmd = m[1]!;
    const a = Number(m[2]);
    if (cmd === 'H') x = a;
    else if (cmd === 'V') y = a;
    else {
      x = a;
      y = Number(m[3]);
    }
    pts.push([x, y]);
  }
  return pts;
}

/** Label anchor: the middle of the longest segment, and whether that segment is horizontal. */
/**
 * Where to put an edge's rate label: on the longest segment that has a spot clear of the cards
 * (`blocked` says whether a label at x, y would cover one), trying the middle first.
 */
export function labelAnchor(d: string, blocked: (x: number, y: number, horizontal: boolean) => boolean = () => false): { x: number; y: number; horizontal: boolean } | null {
  const p = pathPoints(d);
  if (p.length < 2) return null;
  const segs: Array<{ a: [number, number]; b: [number, number]; len: number }> = [];
  for (let i = 1; i < p.length; i++) {
    const len = Math.abs(p[i]![0] - p[i - 1]![0]) + Math.abs(p[i]![1] - p[i - 1]![1]);
    if (len >= 40) segs.push({ a: p[i - 1]!, b: p[i]!, len }); // shorter ones are too short to label
  }
  segs.sort((u, v) => v.len - u.len);
  for (const { a, b } of segs) {
    const horizontal = a[1] === b[1];
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9, 0.05, 0.95]) {
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      if (!blocked(x, y, horizontal)) return { x, y, horizontal };
    }
  }
  return null;
}

/** True when a label box at (x, y) would overlap a card (label geometry as drawn by EdgeLabel). */
export function labelHitsCard(x: number, y: number, horizontal: boolean, left: boolean, w = 44): boolean {
  const lx = horizontal ? x - w / 2 : left ? x - w - 3 : x + 3;
  const ly = horizontal ? y - 13 : y - 7;
  return CARDS.some((c) => lx < c.x + c.w && lx + w > c.x && ly < c.y + c.h && ly + 15 > c.y);
}
