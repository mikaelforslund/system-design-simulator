// Hover / focus detail for a card, as an HTML overlay over the canvas so its text wraps (CSS), its
// height grows with the content, and it stays on screen: beside the card (right, or left near the
// right edge), top-aligned with the card, shifted up near the bottom so it never leaves the canvas.
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { CARD_NAMES, REASON_LABEL } from '../../content/names';
import type { ComponentMetrics, SimSnapshot } from '../../engine/types';
import { isExternal, REJECT_REASONS, type ComponentId } from '../../model/ids';
import { historyOf } from '../../store/history';
import { SparkBox } from '../drawer/Sparkline';
import { fmtCompact, fmtMs } from '../format';
import { detailText } from './Card';

const GAP = 6;

export function CardTip({ id, m, snap, container: containerRef }: { id: ComponentId | 'rejected'; m: ComponentMetrics | null; snap: SimSnapshot; container: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = ref.current;
    const container = containerRef.current;
    const card = container?.querySelector<SVGGraphicsElement>(`[data-card="${id}"]`);
    if (!tip || !card || !container) return;
    const c = container.getBoundingClientRect();
    const r = card.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    const visRight = c.left + container.clientWidth;
    const visBottom = c.top + container.clientHeight;
    // beside the card: right if it fits, else left; never over the card itself
    let left = r.right + GAP + tw <= visRight ? r.right + GAP : r.left - GAP - tw;
    left = Math.max(c.left + 2, Math.min(left, visRight - tw - 2));
    let top = r.top;
    if (top + th > visBottom - 2) top = Math.max(c.top + 2, visBottom - th - 2); // flip up near the bottom
    tip.style.left = `${left - c.left + container.scrollLeft}px`;
    tip.style.top = `${Math.max(c.top + 2, top) - c.top + container.scrollTop}px`;
    tip.style.visibility = 'visible';
  }, [id, containerRef, snap]);
  return (
    <div ref={ref} className="card-tip" role="tooltip" data-testid="card-tip" style={{ left: 0, top: 0, visibility: 'hidden' }}>
      {id === 'rejected' ? <RejectedTip snap={snap} /> : m && <ComponentTip id={id} m={m} />}
    </div>
  );
}

function ComponentTip({ id, m }: { id: ComponentId; m: ComponentMetrics }) {
  const rw = m.readRps + m.writeRps;
  const rShare = rw > 0 ? m.readRps / rw : 0;
  const hist = historyOf(id);
  const detail = detailText(id, m, isExternal(id));
  return (
    <>
      <div className="card-tip-title">{CARD_NAMES[id]}</div>
      <div className="card-tip-row">
        <span>
          R/W {fmtCompact(m.readRps)} / {fmtCompact(m.writeRps)}
        </span>
        {rw > 0 && (
          <span className="rw-bar" aria-hidden="true">
            <span style={{ width: `${rShare * 100}%` }} />
          </span>
        )}
      </div>
      <div>
        p99 {fmtMs(m.p99)} · {m.nodesRecommended ? `needs ${m.nodesRecommended} / ` : ''}has {m.nodes}
        {m.recommendedDriver ? ` (${m.recommendedDriver})` : ''}
      </div>
      {detail && <div className="muted">{detail}</div>}
      {m.badges.length > 0 && <div className="muted">{m.badges.join(' · ')}</div>}
      <SparkBox values={hist.map((h) => h.inRps)} label="Load, last 60 s" />
    </>
  );
}

function RejectedTip({ snap }: { snap: SimSnapshot }) {
  const reasons = REJECT_REASONS.filter((r) => snap.rejectedRps[r] > 0);
  return (
    <>
      <div className="card-tip-title">Rejected</div>
      {reasons.length === 0 ? (
        <div className="muted">Nothing rejected.</div>
      ) : (
        reasons.map((r) => (
          <div key={r}>
            {REASON_LABEL[r]}: {fmtCompact(snap.rejectedRps[r])}/s
          </div>
        ))
      )}
    </>
  );
}
