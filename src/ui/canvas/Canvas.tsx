// SVG canvas (DESIGN §6, B7, R15): cards, edges with rate / retry / 504 / breaker labels, animated
// dots, red reject arrows in the gutters (only active ones) and the Rejected sink.
import { BREAKER_TEXT } from '../../content/names';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EdgeMetrics, SimSnapshot } from '../../engine/types';
import { COMPONENT_IDS, isEndpoint, type ComponentId } from '../../model/ids';
import type { EdgeConfig } from '../../model/types';
import { useCostOptions, useUi, useView } from '../../store/uiStore';
import { fmtCompact } from '../format';
import { costBreakdown } from '../../edu/cost';
import { Card } from './Card';
import { CardTip } from './CardTip';
import { EdgeDotsAnimator, type DotEdge } from './EdgeDots';
import { BADGE_HOST, BOUNDARY, CARDS, CARD_BY_ID, edgePath, labelAnchor, labelHitsCard, pathPoints, rejectBus, rejectStub, VIEW_H, VIEW_W, VIEW_X, VIEW_Y } from './layout';
import { HatchDefs, RejectedSink } from './RejectedSink';
import { CARD_NAMES } from '../../content/names';

const KIND_COLOR: Record<EdgeConfig['kind'], string> = {
  read: '#2F7BD8',
  write: '#E8A21A',
  rw: '#5a7fa8',
  async: '#8a8a8a',
  login: '#8a8a8a',
  realtime: '#8a8a8a',
  call: '#8a8a8a',
  replication: '#3B6D11',
  event: '#8a8a8a',
};

function usePrefersReducedMotion(): boolean {
  const [v, setV] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const h = () => setV(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return v;
}

interface EdgeView {
  e: EdgeConfig;
  d: string;
  m: EdgeMetrics | undefined;
  active: boolean;
  /** carrying traffic through a card that is off (pass-through style) */
  passing: boolean;
  color: string;
}

/** Off cards whose pass-through traffic falls into a neighbour with no drawn edge: a bypass connector. */
const BYPASS: Partial<Record<ComponentId, ComponentId>> = { replicas: 'primaryDb' };

function bypassPath(from: ComponentId, to: ComponentId): string | null {
  const a = CARD_BY_ID.get(from);
  const b = CARD_BY_ID.get(to);
  if (!a || !b) return null;
  const y = a.y + a.h * 0.72;
  return a.x > b.x ? `M${a.x} ${y} H${b.x + b.w}` : `M${a.x + a.w} ${y} H${b.x}`;
}

export function Canvas() {
  const { snap, planned } = useView();
  const scenario = useUi((s) => s.scenario);
  const selected = useUi((s) => s.selected);
  const zoom = useUi((s) => s.zoom);
  const costLens = useUi((s) => s.costLens);
  const masked = useUi((s) => s.challengeMode);
  const hideNumbers = masked && planned;
  const openEdge = useUi((s) => s.openEdge);
  const costOpts = useCostOptions();
  const status = useUi((s) => s.status);
  const speed = useUi((s) => s.speed);
  const select = useUi((s) => s.select);
  const toggleCard = useUi((s) => s.toggleCard);
  const [hovered, setHovered] = useState<ComponentId | 'rejected' | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const dotsLayer = useRef<SVGGElement>(null);
  const pathRefs = useRef(new Map<string, SVGPathElement>());
  const anim = useRef<EdgeDotsAnimator | null>(null);

  const edges: EdgeView[] = useMemo(
    () =>
      scenario.edges
        .map((e) => {
          const d = edgePath(e.id, e.path);
          const m = snap.edges[e.id];
          const fromOn = e.from === 'clients' || (e.from in scenario.components && scenario.components[e.from as ComponentId].enabled);
          const toOn = e.to === 'delivered' || e.to === 'rejected' || scenario.components[e.to as ComponentId]?.enabled;
          const flowing = (m?.rate ?? 0) > 1e-9;
          const passes = (id: string, on: boolean) => on || ((snap.components[id as ComponentId]?.passThroughRps ?? 0) > 1e-9);
          const active = flowing && !!fromOn && !!toOn;
          const passing = !active && flowing && passes(e.from, !!fromOn) && passes(e.to, !!toOn);
          return { e, d, m, active, passing, color: KIND_COLOR[e.kind] };
        })
        // app → external call edges are drawn only while calls are wanted (keeps the default canvas clear)
        .filter((x) => x.d && !(x.e.from === 'app' && x.e.kind === 'call' && !x.active && !x.passing && !((x.m?.wanted ?? 0) > 1e-9))),
    [scenario, snap],
  );

  // dots
  useEffect(() => {
    if (!dotsLayer.current) return;
    anim.current = new EdgeDotsAnimator(dotsLayer.current);
    return () => anim.current?.dispose();
  }, []);
  useEffect(() => {
    const a = anim.current;
    if (!a) return;
    if (reduced) {
      a.setEdges([]);
      a.stop();
      return;
    }
    const list: DotEdge[] = [];
    for (const ev of edges) {
      const p = pathRefs.current.get(ev.e.id);
      if (p && ev.active) list.push({ id: ev.e.id, path: p, rate: ev.m!.rate, color: ev.color === '#8a8a8a' ? '#5f5f5f' : ev.color });
    }
    a.setEdges(list);
    a.speedFactor = Math.min(3, 1 + Math.log10(speed));
    // Dots move only while the simulation runs (user request). Stopped or paused: they stay still,
    // so the flow is still visible on the plan but nothing animates.
    if (status === 'running') a.play();
    else {
      a.stop();
      a.placeStatic();
    }
  }, [edges, reduced, status, planned, speed]);

  const bypasses = (Object.entries(BYPASS) as Array<[ComponentId, ComponentId]>)
    .filter(([from, to]) => !scenario.components[from].enabled && snap.components[from].passThroughRps > 1e-9 && scenario.components[to].enabled)
    .map(([from, to]) => ({ from, to, d: bypassPath(from, to), rate: snap.components[from].passThroughRps }))
    .filter((b): b is { from: ComponentId; to: ComponentId; d: string; rate: number } => !!b.d);
  const detailAll = zoom >= 1.5;
  const costLabels = useMemo(
    () => (costLens ? new Map(costBreakdown(scenario, costOpts).map((l) => [l.id, `$${l.monthly >= 1000 ? `${(l.monthly / 1000).toFixed(1)}K` : l.monthly.toFixed(0)}/mo`])) : null),
    [costLens, scenario, costOpts],
  );
  // reject arrows: none from an off card unless it is an endpoint counting unserved traffic
  const rejectIds = (COMPONENT_IDS.filter((id) => (snap.rejectedEdges[id] ?? 0) > 0) as ComponentId[])
    .filter((id) => CARD_BY_ID.has(BADGE_HOST[id] ?? id))
    .filter((id) => id === 'clients' || scenario.components[id].enabled || isEndpoint(id) || id === 'observability');
  // A switched-off card (e.g. an endpoint counting unserved traffic) gets a greyed,
  // unlabelled link to Rejected; its card already states what goes unserved.
  const rejectStubs = hideNumbers
    ? []
    : rejectIds
        .map((id, lane) => ({ id, off: id !== 'clients' && !scenario.components[id].enabled, stub: rejectStub(id, lane)! }))
        .filter((x) => x.stub);
  const rejectBusPieces = rejectBus(rejectStubs.filter((x) => x.stub.trunk).map((x) => ({ trunk: x.stub.trunk!, y: x.stub.y, active: !x.off })));
  // edge labels keep clear of the reject lines
  const rejectBoxes: Array<[number, number, number, number]> = [...rejectStubs.map((x) => x.stub.d), ...rejectBusPieces.map((b) => b.d)].flatMap((d) =>
    d.split(/(?=M)/).flatMap((sub) => {
      const p = pathPoints(sub);
      return p.slice(1).map((b, k): [number, number, number, number] => {
        const a = p[k]!;
        return [Math.min(a[0], b[0]) - 1, Math.min(a[1], b[1]) - 1, Math.abs(a[0] - b[0]) + 2, Math.abs(a[1] - b[1]) + 2];
      });
    }),
  );

  return (
    <div className="canvas-scroll" ref={scrollRef}>
      <svg
        className="canvas"
        viewBox={`${VIEW_X} ${VIEW_Y} ${VIEW_W} ${VIEW_H - VIEW_Y}`}
        preserveAspectRatio="xMidYMid meet"
        // Fit: the whole diagram fills the canvas cell (user decision; it rescales with the window, drawer
        // and insights through CSS). Zoom scales on top of the fit and scrolls.
        style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
        role="group"
        aria-label={`System diagram${planned ? ', planned at peak' : ''}. Use arrow keys to move between cards and Enter to open one.`}
      >
        <HatchDefs />
        {/* system boundary: no border (user request, less clutter); only the "Your system" label remains */}
        <text x={BOUNDARY.x + 10} y={BOUNDARY.y + 16} className="boundary-label">
          Your system
        </text>
        <text x={CARD_BY_ID.get('identity')!.x} y={BOUNDARY.y + 16} className="boundary-label">
          External services (simulated)
        </text>
        {/* edges */}
        <g className="edges">
          {edges.map(({ e, d, m, active, passing, color }) => (
            <path
              key={e.id}
              ref={(el) => {
                if (el) pathRefs.current.set(e.id, el);
                else pathRefs.current.delete(e.id);
              }}
              d={d}
              data-flow={e.id}
              data-active={active ? 'true' : undefined}
              fill="none"
              stroke={active || passing ? color : '#cfcfcf'}
              strokeWidth={active ? (reduced ? Math.min(6, 1 + Math.log10(Math.max(1, m!.rate))) : 1.5) : passing ? 1.4 : 1}
              strokeDasharray={e.kind === 'replication' ? '5 4' : passing ? '2 3' : !active ? '3 4' : undefined}
              markerEnd={active || passing ? 'url(#arrow)' : undefined}
              opacity={active ? 0.9 : passing ? 0.5 : 0.6}
            >
              {passing && <title>{`${fmtCompact(m!.rate)}/s passing through a card that is off`}</title>}
            </path>
          ))}
          {/* wide invisible hit areas: click an edge with resilience settings to edit them */}
          {edges
            .filter(({ e, active }) => e.resilience && active) // edges touching an off card have no hit area
            .map(({ e, d }) => (
              <path
                key={`hit-${e.id}`}
                d={d}
                fill="none"
                stroke="transparent"
                strokeWidth={10}
                className="edge-hit"
                data-edge={e.id}
                onClick={(ev) => {
                  ev.stopPropagation();
                  openEdge(e.id);
                }}
              >
                <title>{`${e.from} → ${e.to}: click to edit timeout, retries and breaker`}</title>
              </path>
            ))}
          {bypasses.map((b) => (
            <path key={`bypass-${b.from}`} d={b.d} fill="none" stroke="#8a8a8a" strokeWidth={1.2} strokeDasharray="2 3" markerEnd="url(#arrow)" opacity={0.6}>
              <title>{`${fmtCompact(b.rate)}/s pass through ${b.from} (off) to ${b.to}`}</title>
            </path>
          ))}
        </g>
        <g ref={dotsLayer} className="dots" />
        {/* cards */}
        {CARDS.map((g) =>
          g.id === 'rejected' ? (
            <RejectedSink key="rejected" g={g} snap={snap} planned={planned} hidden={hideNumbers} onHover={(on) => setHovered(on ? 'rejected' : null)} selected={selected === 'rejected'} onSelect={() => select('rejected')} />
          ) : (
            <Card
              key={g.id}
              g={g}
              id={g.id}
              m={snap.components[g.id]}
              detail={detailAll}
              selected={selected === g.id}
              badge={g.id === 'partnerGateway' ? { id: 'partnerApis', m: snap.components.partnerApis } : undefined}
              onSelect={select}
              onToggle={toggleCard}
              onHover={setHovered}
              cost={hideNumbers ? undefined : costLabels?.get(g.id)}
              masked={masked}
              hideNumbers={hideNumbers}
            />
          ),
        )}
        {/* reject arrows, drawn over the cards so the link is visibly attached to its card
            (stacked-node layers used to hide its start); dashed from end to end */}
        <g className="rejects">
          {!hideNumbers && (() => {
            const stubs = rejectStubs;
            const bus = rejectBusPieces;
            const grey = { stroke: '#BDBDBD', strokeWidth: 1.2, opacity: 0.7 };
            const red = { stroke: '#E24B4A', strokeWidth: 1.4, opacity: 0.85 };
            return (
              <>
                {/* greyed links first so red ones draw on top where they share the bus */}
                {[...stubs].sort((p, q) => Number(q.off) - Number(p.off)).map(({ id, off, stub }) =>
                  off ? (
                    <path key={id} data-reject={id} data-off="true" d={stub.d} fill="none" {...grey} strokeDasharray="5 4" markerEnd={stub.trunk ? undefined : 'url(#arrow-grey)'} />
                  ) : (
                    <path key={id} data-reject={id} d={stub.d} fill="none" {...red} strokeDasharray="5 4" markerEnd={stub.trunk ? undefined : 'url(#arrow-red)'}>
                      <title>{`${CARD_NAMES[id] ?? id}: ${fmtCompact(snap.rejectedEdges[id] ?? 0)}/s rejected`}</title>
                    </path>
                  ),
                )}
                {[...bus].sort((p, q) => Number(p.active) - Number(q.active)).map((b) => (
                  <path key={`bus-${b.key}`} data-reject-bus={b.key} d={b.d} fill="none" {...(b.active ? red : grey)} strokeDasharray="5 4" markerEnd={b.arrow ? (b.active ? 'url(#arrow-red)' : 'url(#arrow-grey)') : undefined} />
                ))}
              </>
            );
          })()}
        </g>
        {/* edge labels after the cards so cards never clip them (hidden in challenge mode while stopped) */}
        {!hideNumbers && (
        <g className="edge-labels">
          {/* only edges with both ends on are labelled; pass-through routes stay unlabelled (the off card says "passing X/s") */}
          {(() => {
            // labels avoid cards and each other (edges sharing a trunk, e.g. workers → externals)
            const placed: Array<[number, number, number, number]> = [...rejectBoxes];
            const box = (x: number, y: number, h: boolean, w: number): [number, number, number, number] => {
              const left = !h && x > EXT_LABEL_LEFT_X;
              const lx = h ? x - w / 2 : left ? x - w - 3 : x + 3;
              const ly = h ? y - 13 : y - 7;
              return [lx, ly, w, 15];
            };
            const hitsPlaced = (b: [number, number, number, number]) => placed.some(([x, y, w, h]) => b[0] < x + w + 2 && b[0] + b[2] + 2 > x && b[1] < y + h + 1 && b[1] + b[3] + 1 > y);
            return edges.map(({ e, d, m, active }) => {
            if (!active || !m) return null;
            const w = labelText(m).length * 6.6 + 8;
            const a = labelAnchor(d, (x, y, h) => labelHitsCard(x, y, h, !h && x > EXT_LABEL_LEFT_X, w) || hitsPlaced(box(x, y, h, w)));
            if (!a) return null;
            placed.push(box(a.x, a.y, a.horizontal, w));
            return <EdgeLabel key={e.id} edgeId={e.id} x={a.x} y={a.y} horizontal={a.horizontal} left={!a.horizontal && a.x > EXT_LABEL_LEFT_X} m={m} />;
            });
          })()}
        </g>
        )}
        {/* hovered detail drawn last so it sits on top */}
      </svg>
      {/* hover / focus detail: an HTML overlay so its text wraps and it stays on screen */}
      {hovered && !hideNumbers && (hovered === 'rejected' || (!detailAll && snap.components[hovered].enabled && hovered !== 'clients')) && (
        <CardTip
          key={hovered}
          id={hovered}
          m={hovered === 'rejected' ? null : masked ? { ...snap.components[hovered], nodesRecommended: 0 } : snap.components[hovered]}
          snap={snap}
          container={scrollRef}
        />
      )}
    </div>
  );
}

/** True when a limit or a pull-based drain serves less than the caller wanted. */
function limited(m: EdgeMetrics): boolean {
  return (m.wanted ?? m.rate) > m.rate * 1.01 + 1e-9;
}

export function labelText(m: EdgeMetrics): string {
  const parts = [limited(m) ? `${fmtCompact(m.rate)} of ${fmtCompact(m.wanted!)}/s` : fmtCompact(m.rate)];
  if (m.amplification > 1.05) parts.push(`×${m.amplification.toFixed(1)} retries${m.amplification > 2 ? " ⚠ storm" : ""}`);
  if (m.timedOutRps > 0.5) parts.push(`504 ${fmtCompact(m.timedOutRps)}`);
  return parts.join(' ');
}

/** Vertical segments right of this x run beside the external column: label them on their left. */
const EXT_LABEL_LEFT_X = (CARD_BY_ID.get('identity')?.x ?? 1e9) - 60;

function EdgeLabel({ x, y, horizontal, left = false, m, edgeId }: { x: number; y: number; horizontal: boolean; left?: boolean; m: EdgeMetrics; edgeId?: string }) {
  const text = labelText(m);
  const w = text.length * 6.6 + 8;
  const lx = horizontal ? x - w / 2 : left ? x - w - 3 : x + 3;
  const ly = horizontal ? y - 13 : y - 7;
  const warn = m.amplification > 2 || m.timedOutRps > 0.5 || limited(m);
  return (
    <g pointerEvents="none" data-edge-label={edgeId}>
      <rect x={lx} y={ly} width={w} height={15} rx={3} fill="#ffffff" opacity={0.9} stroke={warn ? '#E24B4A' : 'none'} strokeWidth={0.75} />
      <text x={lx + 4} y={ly + 11.5} className="edge-label" fill={warn ? '#B3261E' : '#3d3d3d'}>
        {text}
      </text>
      {m.breaker && (
        <g>
          <circle cx={lx + w + 8} cy={ly + 6.5} r={6} fill={m.breaker === 'open' ? '#E24B4A' : m.breaker === 'halfOpen' ? '#E8A21A' : '#2E9E5B'} />
          <text x={lx + w + 8} y={ly + 9.5} textAnchor="middle" className="card-icon">
            {m.breaker === 'open' ? 'O' : m.breaker === 'halfOpen' ? 'H' : 'C'}
          </text>
          <title>{`Circuit breaker ${BREAKER_TEXT[m.breaker]}`}</title>
        </g>
      )}
    </g>
  );
}

export type { SimSnapshot };
