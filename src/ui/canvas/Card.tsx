// One card on the canvas (DESIGN §6, B7). Always shown: health icon, title, toggle, primary rate,
// utilisation bar with %, drop pill. With detail (zoom ≥ 1.5×, hover or focus): R/W bar, p99,
// needs/has and a sparkline.
import { memo } from 'react';
import { CARD_NAMES } from '../../content/names';
import type { ComponentMetrics, Health } from '../../engine/types';
import type { ComponentId } from '../../model/ids';
import { fmtCompact, fmtGB, fmtMs, fmtPct, fmtRate, fmtSeconds } from '../format';
import { VIEW_H, VIEW_W, VIEW_X, type CardGeom } from './layout';
import { Sparkline } from '../drawer/Sparkline';
import { historyOf } from '../../store/history';

/** Estimated text width in SVG units (no DOM measuring, so it works the same in every render). */
export function textWidth(text: string, fontPx: number, bold = false): number {
  let w = 0;
  for (const ch of text) w += ch === ' ' || ch === '·' ? 0.3 : /[il.,:'|]/.test(ch) ? 0.3 : /[mwMW%]/.test(ch) ? 0.85 : /[A-Z]/.test(ch) ? 0.66 : 0.56;
  return w * fontPx * (bold ? 1.07 : 1);
}

/** Safety net: truncate with an ellipsis (full text in a <title>) instead of overflowing the card. */
export function FitText({ text, max, font, bold, ...rest }: { text: string; max: number; font: number; bold?: boolean } & React.SVGProps<SVGTextElement>) {
  let shown = text;
  if (textWidth(text, font, bold) > max) {
    while (shown.length > 1 && textWidth(`${shown}…`, font, bold) > max) shown = shown.slice(0, -1);
    shown = `${shown.trimEnd()}…`;
  }
  return (
    <text {...rest}>
      {shown}
      {shown !== text && <title>{text}</title>}
    </text>
  );
}

const F = { title: 14.5, rate: 14, line: 12.5, sub: 11.5, badge: 11 };

export const HEALTH_COLOR: Record<Health, string> = {
  off: '#BDBDBD',
  idle: '#8a8a8a',
  green: '#2E9E5B',
  amber: '#E8A21A',
  red: '#E24B4A',
};
const HEALTH_ICON: Record<Health, string> = { off: '–', idle: '·', green: '✓', amber: '!', red: '×' };
export const HEALTH_TEXT: Record<Health, string> = { off: 'off', idle: 'idle', green: 'healthy', amber: 'busy', red: 'saturated' };

const FILL: Record<CardGeom['style'], [string, string]> = {
  clients: ['#ffffff', '#8a8a8a'],
  blue: ['#E6F1FB', '#378ADD'],
  green: ['#EAF3DE', '#3B6D11'],
  beige: ['#F1EFE8', '#8a8a8a'],
  external: ['#ffffff', '#8a8a8a'],
  rejected: ['#FCEBEB', '#E24B4A'],
};

const UNIT: Partial<Record<ComponentId, string>> = {
  waitingRoom: ' users/s',
  rtEdge: ' conns',
  queue: ' msgs/s',
  workers: ' msgs/s',
  analytics: ' ev/s',
  observability: ' ev/s',
};

export function primaryText(id: ComponentId, m: ComponentMetrics): string {
  if (id === 'rtEdge') return `${fmtCompact(m.connections ?? m.inRps)} conns`;
  if (id === 'clients') return `${fmtCompact(m.outRps || m.inRps)} req/s`;
  if (m.wantedRps !== undefined && m.wantedRps > m.inRps * 1.01 + 1e-9) return `${fmtCompact(m.inRps)}/s of ${fmtCompact(m.wantedRps)}/s wanted`;
  if ((id === 'queue' || id === 'workers' || id === 'waitingRoom') && m.inRps <= 1e-9 && (m.queueDepth ?? 0) <= 0) return 'nothing routed here';
  if (id === 'queue') return `${fmtCompact(m.inRps)}/s in · ${fmtCompact(m.queueDepth ?? 0)} deep`;
  if (id === 'waitingRoom') return `${fmtCompact(m.inRps)} users/s · ${fmtCompact(m.queueDepth ?? 0)} waiting`;
  return `${fmtCompact(m.inRps)}${UNIT[id] ?? ' req/s'}`;
}

/** Type-specific line (spec metric table). */
const STACK_OFFSET = 3.5;

export function detailText(id: ComponentId, m: ComponentMetrics, external: boolean): string {
  if (external) {
    const errs = m.rejectedByReason.dependencyError + m.rejectedByReason.rateLimited;
    if (m.wantedRps !== undefined && m.limitRps !== undefined && m.wantedRps > m.inRps * 1.01 + 1e-9) return `limit ${fmtCompact(m.limitRps)}/s · p50 ${fmtMs(m.p50)}`;
    return `p50 ${fmtMs(m.p50)} · errors ${fmtRate(errs)}`;
  }
  switch (id) {
    case 'queue':
      return `oldest ${fmtSeconds(m.oldestAgeS ?? 0)} · out ${fmtRate(m.outRps)}`;
    case 'waitingRoom':
      return `wait ${fmtSeconds(m.waitS ?? 0)} · fill ${fmtPct((m.fillPct ?? 0) / 100)}`;
    case 'cache':
      // the hot set doesn't fit: the hit rate falls with memFit
      if (m.memFit !== undefined && m.memFit < 1) return `hit ${fmtPct(m.baseHitRate ?? 0)} → ${fmtPct(m.hitRate ?? 0)} (memory)`;
      return `hit ${fmtPct(m.hitRate ?? 0)} · ${fmtGB(m.memGB)} of ${fmtGB(m.memCapGB)}`;
    case 'cdn':
      return `hit ${fmtPct(m.hitRate ?? 0)} · ${fmtCompact(m.mbpsOut)} Mbps`;
    case 'primaryDb':
      return `writes ${fmtRate(m.writeRps)} · ${fmtGB(m.storageGB)} ×copies`; // same basis as the headline total
    case 'objectStore':
    case 'auditLog':
    case 'analytics':
      return `stored ${fmtGB(m.storageGB)}`;
    case 'rtEdge':
      return `${fmtCompact(m.mbpsOut)} Mbps · ${fmtRate(m.outRps, ' msgs/s')}`;
    case 'gateway':
      return `p99 ${fmtMs(m.p99)} · ${fmtCompact(m.mbpsIn)} Mbps in`;
    case 'workers':
      return m.backlog ? `${fmtPct(m.demandUtil)} · draining backlog ${fmtCompact(m.backlog)}` : `p99 ${fmtMs(m.p99)}`;
    case 'clients':
      return '';
    default:
      return `p99 ${fmtMs(m.p99)}`;
  }
}

export function ariaFor(id: ComponentId, m: ComponentMetrics, external: boolean): string {
  const name = CARD_NAMES[id];
  if (!m.enabled)
    return `${name}: off (press T to turn it on). ${m.passThroughRps > 0 ? `passing ${fmtCompact(m.passThroughRps)} per second` : m.rejectedByReason.unserved > 0 ? `${fmtCompact(m.rejectedByReason.unserved)}/s unserved` : ''}`;
  return `${name}: ${HEALTH_TEXT[m.health]}. ${primaryText(id, m)}, utilisation ${fmtPct(m.demandUtil)}${
    m.droppedRps > 0 ? `, dropping ${fmtCompact(m.droppedRps)} per second` : ''
  }. ${detailText(id, m, external)}. Nodes ${m.nodes}${m.nodesRecommended ? `, needs ${m.nodesRecommended}` : ''}. Press T to turn it off.`;
}

interface Props {
  g: CardGeom;
  id: ComponentId;
  m: ComponentMetrics;
  detail: boolean;
  selected: boolean;
  badge?: { id: ComponentId; m: ComponentMetrics } | undefined;
  onSelect(id: ComponentId): void;
  onToggle(id: ComponentId): void;
  onHover(id: ComponentId | null): void;
  /** cost lens label, e.g. "$292/mo" */
  cost?: string | undefined;
  /** challenge mode: hide node recommendations */
  masked?: boolean;
  /** challenge mode while stopped: hide every planned number (rates, utilisation, health) */
  hideNumbers?: boolean;
}

function CardImpl({ g, id, m, detail, selected, badge, onSelect, onToggle, onHover, cost, masked = false, hideNumbers = false }: Props) {
  const external = g.style === 'external';
  const off = !m.enabled;
  // Scalable cards running on several nodes are drawn as a stack (externals and the sources are not nodes).
  const stack = !off && !external && id !== 'clients' && id !== 'observability' ? m.nodes : 1;
  const [fill, stroke] = off ? ['#F4F4F4', '#BDBDBD'] : FILL[g.style];
  const hc = HEALTH_COLOR[m.health];
  const util = Math.max(0, m.demandUtil);
  const wide = g.w > 400;
  // The drop pill sits at the right end of the bar row (not the rate row) so the rate text keeps the full width.
  const dropping = !off && m.droppedRps > 0;
  const barW = wide ? 200 : g.w - 58 - (dropping ? 72 : 0);
  const textColor = off ? '#6b6b6b' : '#1f1f1f';
  const ROWS = g.h >= 78 ? [20, 42, 58, 73] : g.h >= 70 ? [19, 39, 53, 67] : [18, 37, 52, 62];
  const rowY = (k: number) => g.y + ROWS[k]!;
  const showDetail = detail && !off && id !== 'clients';
  const badgeText = [...m.badges, ...(cost ? [cost] : [])].join(' · ');
  const mm = masked ? { ...m, nodesRecommended: 0 } : m;
  if (hideNumbers) {
    const ROWS_H = g.h >= 70 ? [19, 39] : [18, 37];
    return (
      <g className="card" data-card={id} role="button" tabIndex={0} aria-label={`${CARD_NAMES[id]}: ${off ? 'off' : 'on'}. Numbers are hidden in challenge mode.`} aria-pressed={selected} onClick={() => onSelect(id)} onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSelect(id);
        }
      }}>
        <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={8} fill={fill} stroke={stroke} strokeWidth={1} strokeDasharray={off ? '4 3' : undefined} />
        {selected && <rect x={g.x - 3} y={g.y - 3} width={g.w + 6} height={g.h + 6} rx={10} fill="none" stroke="#1f1f1f" strokeWidth={1.5} />}
        <FitText x={g.x + 10} y={g.y + ROWS_H[0]!} className="card-title" fill={textColor} text={CARD_NAMES[id]} font={F.title} bold max={g.w - 52} />
        {id !== 'clients' && (
          <g aria-hidden="true" className="card-toggle" onClick={(e) => {
            e.stopPropagation();
            onToggle(id);
          }}>
            <rect x={g.x + g.w - 34} y={g.y + ROWS_H[0]! - 11} width={26} height={14} rx={7} fill={off ? '#BDBDBD' : '#2E9E5B'} />
            <circle cx={off ? g.x + g.w - 27 : g.x + g.w - 15} cy={g.y + ROWS_H[0]! - 4} r={5.5} fill="#fff" />
          </g>
        )}
        <text x={g.x + 10} y={g.y + ROWS_H[1]!} className="card-line" fill="#6b6b6b">
          {off ? 'off' : '? — estimate it'}
        </text>
      </g>
    );
  }
  return (
    <g
      className="card"
      data-card={id}
      role="button"
      tabIndex={0}
      aria-label={ariaFor(id, mm, external)}
      aria-pressed={selected}
      onClick={() => onSelect(id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onSelect(id);
        }
      }}
      onMouseEnter={() => onHover(id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(id)}
      onBlur={() => onHover(null)}
    >
      {/* stacked-node symbol: one or two offset layers behind a card that runs on more than one node */}
      {stack > 1 &&
        Array.from({ length: Math.min(2, stack - 1) }, (_, k) => {
          const d = STACK_OFFSET * (Math.min(2, stack - 1) - k);
          return (
            <rect
              key={k}
              className="card-stack"
              x={g.x + d}
              y={g.y + d}
              width={g.w}
              height={g.h}
              rx={8}
              fill={k === 0 ? '#D9D9D9' : '#E8E8E8'} // grey layers behind (user request); the back one darker
              stroke="#A8A8A8"
              strokeWidth={1}
            />
          );
        })}
      <rect
        x={g.x}
        y={g.y}
        width={g.w}
        height={g.h}
        rx={8}
        fill={fill}
        stroke={off ? stroke : m.health === 'idle' ? stroke : hc}
        strokeWidth={off || m.health === 'idle' ? 1 : 2.5}
        strokeDasharray={off ? '4 3' : undefined}
      />
      {selected && <rect x={g.x - 3} y={g.y - 3} width={g.w + 6} height={g.h + 6} rx={10} fill="none" stroke="#1f1f1f" strokeWidth={1.5} />}
      {/* health icon */}
      <circle cx={g.x + 13} cy={rowY(0) - 4} r={7} fill={off ? '#BDBDBD' : hc} />
      <text x={g.x + 13} y={rowY(0) - 0.5} textAnchor="middle" className="card-icon">
        {HEALTH_ICON[m.health]}
      </text>
      <FitText x={g.x + 25} y={rowY(0)} className="card-title" fill={textColor} text={CARD_NAMES[id]} font={F.title} bold max={g.w - 25 - (id === 'clients' ? 10 : 42) - (stack > 1 ? 34 : 0)} />
      {stack > 1 && (
        <text x={g.x + g.w - 40} y={rowY(0)} textAnchor="end" className="card-nodes" fill={textColor}>
          {`×${stack}`}
          <title>{`${stack} nodes`}</title>
        </text>
      )}
      {/* toggle */}
      {id !== 'clients' && (
        <g
          aria-hidden="true"
          className="card-toggle"
          onClick={(e) => {
            e.stopPropagation();
            onToggle(id);
          }}
        >
          <rect x={g.x + g.w - 34} y={rowY(0) - 11} width={26} height={14} rx={7} fill={off ? '#BDBDBD' : '#2E9E5B'} />
          <circle cx={off ? g.x + g.w - 27 : g.x + g.w - 15} cy={rowY(0) - 4} r={5.5} fill="#fff" />
        </g>
      )}
      {off ? (
        <FitText
          x={g.x + 10}
          y={rowY(1)}
          className="card-line"
          fill="#6b6b6b"
          font={F.line}
          max={g.w - 20 - (badge && !off ? 140 : 0)}
          text="off" // user request: an off card shows only "off" (details stay in the aria-label, drawer and metrics table)
        />
      ) : (
        <>
          <FitText x={g.x + 10} y={rowY(1)} className="card-rate" fill={textColor} font={F.rate} bold text={primaryText(id, m)} max={g.w - 20 - (badge && !off ? 140 : 0)} />
          {m.droppedRps > 0 && (
            <g>
              <rect x={g.x + g.w - 74} y={rowY(2) - 9.5} width={66} height={13} rx={6.5} fill="#E24B4A" />
              <text x={g.x + g.w - 41} y={rowY(2) + 0.5} textAnchor="middle" className="card-pill">
                −{fmtCompact(m.droppedRps)}/s
              </text>
            </g>
          )}
          {id !== 'clients' && (
            <g>
              <rect x={g.x + 10} y={rowY(2) - 5} width={barW} height={6} rx={3} fill="#ffffff" stroke="#d0d0d0" strokeWidth={0.5} />
              <rect x={g.x + 10} y={rowY(2) - 5} width={Math.min(1, util) * barW} height={6} rx={3} fill={hc} />
              <text x={g.x + 16 + barW} y={rowY(2) + 1} className="card-line" fill={textColor}>
                {fmtPct(util)}
              </text>
            </g>
          )}
          {g.h >= 70 && id !== 'clients' && (
            <FitText
              x={g.x + 10}
              y={rowY(3)}
              className="card-sub"
              fill="#6b6b6b"
              font={F.sub}
              text={detailText(id, m, external)}
              max={g.w - 20 - (badgeText ? textWidth(badgeText, F.badge, true) + 8 : 0)}
            />
          )}
          {badgeText && (
            <text x={g.x + g.w - 8} y={rowY(3)} textAnchor="end" className={`card-badge ${cost && m.badges.length === 0 ? 'cost' : ''}`}>
              {badgeText}
            </text>
          )}
          {id === 'gateway' && m.bucketFill !== undefined && (
            <g className="bucket" aria-hidden="true">
              <text x={g.x + 290} y={rowY(2) + 1} className="card-sub" fill="#6b6b6b">
                rate-limit bucket
              </text>
              <rect x={g.x + 390} y={rowY(2) - 5} width={90} height={6} rx={3} fill="#fff" stroke="#d0d0d0" strokeWidth={0.5} />
              <rect x={g.x + 390} y={rowY(2) - 5} width={90 * Math.max(0, Math.min(1, m.bucketFill))} height={6} rx={3} fill={m.bucketFill < 0.15 ? '#E24B4A' : '#185FA5'} />
              <text x={g.x + 486} y={rowY(2) + 1} className="card-sub" fill="#1f1f1f">
                {fmtPct(m.bucketFill)}
              </text>
            </g>
          )}
        </>
      )}
      {/* Partner APIs chip inside the Partner gateway card: only while the gateway is on (an off card shows only "off") */}
      {badge && !off && (
        <g
          role="button"
          tabIndex={0}
          aria-label={`Partner APIs: ${badge.m.enabled ? fmtCompact(badge.m.inRps) + ' calls per second' : 'off'}`}
          data-card={badge.id}
          onClick={(e) => {
            e.stopPropagation();
            onSelect(badge.id);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.stopPropagation();
              onSelect(badge.id);
            }
          }}
          className="card-badge-host"
        >
          <rect x={g.x + g.w - 132} y={rowY(1) - 11} width={124} height={15} rx={7.5} fill={badge.m.enabled ? '#fff' : '#F4F4F4'} stroke={badge.m.enabled ? HEALTH_COLOR[badge.m.health] : '#BDBDBD'} strokeDasharray={badge.m.enabled ? undefined : '3 2'} />
          <text x={g.x + g.w - 70} y={rowY(1)} textAnchor="middle" className="card-sub" fill={badge.m.enabled ? '#1f1f1f' : '#6b6b6b'}>
            {badge.m.enabled ? `Partner APIs ${fmtPct(badge.m.demandUtil)}` : 'Partner APIs: off'}
          </text>
          <title>{badge.m.enabled ? 'Partner APIs behind this gateway: click to open their settings' : 'Partner APIs are off: click to open and turn them on'}</title>
        </g>
      )}
      {showDetail && <CardDetail g={g} id={id} m={mm} />}
    </g>
  );
}

export function CardDetail({ g, id, m }: { g: CardGeom; id: ComponentId; m: ComponentMetrics }) {
  // Beside the card (right, or left when it would leave the canvas), top-aligned, so it never covers
  // the titles of the row below.
  const w = 220;
  const right = g.x + g.w + 6 + w <= VIEW_X + VIEW_W;
  const x0 = right ? g.x + g.w + 6 : Math.max(VIEW_X, g.x - w - 6);
  const y = Math.min(g.y, VIEW_H - 66);
  const rw = m.readRps + m.writeRps;
  const rShare = rw > 0 ? m.readRps / rw : 0;
  const hist = historyOf(id);
  return (
    <g className="card-detail" pointerEvents="none">
      <rect x={x0} y={y} width={w} height={62} rx={6} fill="#ffffff" stroke="#8a8a8a" strokeWidth={0.75} filter="url(#shadow)" />
      <FitText x={x0 + 8} y={y + 14} className="card-sub" fill="#1f1f1f" font={F.sub} max={98} text={`R/W ${fmtCompact(m.readRps)} / ${fmtCompact(m.writeRps)}`} />
      <rect x={x0 + 110} y={y + 7} width={w - 120} height={7} fill="#E8A21A" rx={2} />
      <rect x={x0 + 110} y={y + 7} width={(w - 120) * rShare} height={7} fill="#2F7BD8" rx={2} />
      <FitText
        x={x0 + 8}
        y={y + 30}
        className="card-sub"
        fill="#1f1f1f"
        font={F.sub}
        max={w - 16}
        text={`p99 ${fmtMs(m.p99)} · ${m.nodesRecommended ? `needs ${m.nodesRecommended} / ` : ''}has ${m.nodes}${m.recommendedDriver ? ` (${m.recommendedDriver})` : ''}`}
      />
      <Sparkline x={x0 + 8} y={y + 36} w={w - 16} h={20} values={hist.map((h) => h.inRps)} label={`${CARD_NAMES[id]} load, last 60 s`} />
    </g>
  );
}

export const Card = memo(CardImpl);
