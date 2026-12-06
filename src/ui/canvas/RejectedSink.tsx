// Rejected sink (DESIGN §6): a stacked bar by reason (with hatch patterns, not colour alone) plus totals.
import { REASON_COLOR, REASON_LABEL } from '../../content/names';
import type { SimSnapshot } from '../../engine/types';
import { REJECT_CODES, REJECT_REASONS } from '../../model/ids';
import { fmtCompact } from '../format';
import type { CardGeom } from './layout';

export function HatchDefs() {
  return (
    <defs>
      {REJECT_REASONS.map((r, i) => (
        <pattern key={r} id={`hatch-${r}`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform={`rotate(${(i * 30) % 180})`}>
          <rect width={6} height={6} fill={REASON_COLOR[r]} />
          {i % 2 === 1 && <line x1={0} y1={0} x2={0} y2={6} stroke="#ffffff" strokeWidth={1.5} opacity={0.55} />}
          {i % 3 === 2 && <circle cx={3} cy={3} r={1} fill="#ffffff" opacity={0.6} />}
        </pattern>
      ))}
      <filter id="shadow" x="-10%" y="-10%" width="120%" height="140%">
        <feDropShadow dx="0" dy="1" stdDeviation="1.5" floodOpacity="0.18" />
      </filter>
      <marker id="arrow-red" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M0 0L10 5L0 10z" fill="#E24B4A" />
      </marker>
      <marker id="arrow-grey" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M0 0L10 5L0 10z" fill="#BDBDBD" />
      </marker>
      <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
        <path d="M0 0L10 5L0 10z" fill="context-stroke" />
      </marker>
    </defs>
  );
}

export function RejectedSink({ g, snap, selected, planned, onSelect, hidden = false, onHover }: { g: CardGeom; snap: SimSnapshot; selected: boolean; planned: boolean; onSelect(): void; hidden?: boolean; onHover?(on: boolean): void }) {
  if (hidden) {
    return (
      <g className="card" data-card="rejected" role="button" tabIndex={0} aria-label="Rejected: hidden in challenge mode" onClick={onSelect} onKeyDown={(e) => e.key === 'Enter' && onSelect()}>
        <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={8} fill="#FCEBEB" stroke="#E24B4A" strokeWidth={1} />
        <text x={g.x + 10} y={g.y + 18} className="card-title" fill="#1f1f1f">
          Rejected
        </text>
        <text x={g.x + 10} y={g.y + 40} className="card-line" fill="#6b6b6b">
          ? — hidden in challenge mode
        </text>
      </g>
    );
  }
  const total = REJECT_REASONS.reduce((a, r) => a + snap.rejectedRps[r], 0);
  const totals = REJECT_REASONS.reduce((a, r) => a + snap.rejectedTotals[r], 0);
  const barX = g.x + 10;
  const barW = g.w - 20;
  let x = barX;
  const label = `Rejected: ${fmtCompact(total)} per second now, ${fmtCompact(totals)} in total. ${REJECT_REASONS.filter((r) => snap.rejectedRps[r] > 0)
    .map((r) => `${REASON_LABEL[r]} ${fmtCompact(snap.rejectedRps[r])} per second`)
    .join(', ')}`;
  return (
    <g className="card" data-card="rejected" role="button" tabIndex={0} aria-label={label} onClick={onSelect} onKeyDown={(e) => e.key === 'Enter' && onSelect()} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onFocus={() => onHover?.(true)} onBlur={() => onHover?.(false)}>
      <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={8} fill="#FCEBEB" stroke="#E24B4A" strokeWidth={total > 0 ? 2.5 : 1} />
      {selected && <rect x={g.x - 3} y={g.y - 3} width={g.w + 6} height={g.h + 6} rx={10} fill="none" stroke="#1f1f1f" strokeWidth={1.5} />}
      <text x={g.x + 10} y={g.y + 18} className="card-title" fill="#1f1f1f">
        Rejected
      </text>
      <text x={g.x + g.w - 10} y={g.y + 18} textAnchor="end" className="card-rate" fill={total > 0 ? '#B3261E' : '#1f1f1f'}>
        {fmtCompact(total)}/s{planned ? ' planned' : ` · ${fmtCompact(totals)} total`}
      </text>
      <rect x={barX} y={g.y + 30} width={barW} height={12} rx={3} fill="#ffffff" stroke="#e5b4b3" strokeWidth={0.75} />
      {total > 0 &&
        REJECT_REASONS.map((r) => {
          const w = (snap.rejectedRps[r] / total) * barW;
          if (w <= 0) return null;
          const el = <rect key={r} x={x} y={g.y + 30} width={w} height={12} fill={`url(#hatch-${r})`}><title>{`${REASON_LABEL[r]}: ${fmtCompact(snap.rejectedRps[r])}/s`}</title></rect>;
          x += w;
          return el;
        })}
      <text x={g.x + 10} y={g.y + 58} className="card-sub" fill="#6b6b6b">
        {total > 0
          ? REJECT_REASONS.filter((r) => snap.rejectedRps[r] > 0)
              .slice(0, 4)
              .map((r) => `${REJECT_CODES[r] === '–' ? 'unserved' : REJECT_CODES[r]!.split(' ')[0]} ${fmtCompact(snap.rejectedRps[r])}`)
              .join(' · ')
          : 'nothing rejected'}
      </text>
    </g>
  );
}
