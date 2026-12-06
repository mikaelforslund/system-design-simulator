// Small helpers shared by the insights tabs, the insights bar and the drawer.
import type { ComponentId } from '../../model/ids';
import { fmtCompact, fmtPct } from '../format';

export function PriorityBar({ label, served, offered }: { label: string; served: number; offered: number }) {
  const share = offered > 0 ? served / offered : 1;
  return (
    <div className="prio">
      <div className="prio-head">
        <span>{label}</span>
        <span className="num">
          {fmtCompact(served)} of {fmtCompact(offered)}/s ({fmtPct(share)})
        </span>
      </div>
      <div className="bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
        <div style={{ width: `${Math.min(100, share * 100)}%` }} />
      </div>
    </div>
  );
}

/** Select the card and move keyboard focus to it on the canvas. */
export function jumpTo(id: ComponentId, select: (id: ComponentId) => void): void {
  select(id);
  requestAnimationFrame(() => document.querySelector<SVGGElement>(`[data-card="${id}"]`)?.focus());
}
