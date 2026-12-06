// Insights (DESIGN §6, §8): a slim bar docked at the bottom with the bottleneck banner (announced at
// most once per 5 s); expanded, a tabbed panel: Bottleneck, Events, Challenge, Guided, Compare,
// Cost, Log.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { fmtCompact } from '../format';
import { CARD_NAMES, drainText, friendlyText, SATURATED_BY_TEXT } from '../../content/names';
import { useUi, useView, type InsightsTab } from '../../store/uiStore';
import { fmtElapsed, fmtPct } from '../format';
import { jumpTo } from '../insights/jump';

// Tabs are loaded on first use (code splitting).
const BottleneckTab = lazy(() => import('../insights/BottleneckTab').then((m) => ({ default: m.BottleneckTab })));
const ChallengeTab = lazy(() => import('../insights/ChallengeTab').then((m) => ({ default: m.ChallengeTab })));
const CompareTab = lazy(() => import('../insights/CompareTab').then((m) => ({ default: m.CompareTab })));
const CostTab = lazy(() => import('../insights/CostTab').then((m) => ({ default: m.CostTab })));
const GuidedTab = lazy(() => import('../insights/GuidedTab').then((m) => ({ default: m.GuidedTab })));
const LogTab = lazy(() => import('../insights/LogTab').then((m) => ({ default: m.LogTab })));

const TABS: Array<[InsightsTab, string]> = [
  ['bottleneck', 'Bottleneck'],
  ['events', 'Events'],
  ['challenge', 'Challenge'],
  ['guided', 'Guided'],
  ['compare', 'Compare'],
  ['cost', 'Cost'],
  ['log', 'Log'],
];

export function Insights() {
  const { snap, planned } = useView();
  const events = useUi((s) => s.events);
  const open = useUi((s) => s.insightsOpen);
  const setOpen = useUi((s) => s.setInsightsOpen);
  const select = useUi((s) => s.select);
  const b = snap.bottleneck;
  const message = b
    ? b.backlog !== undefined
      ? `Bottleneck: queue backlog ${fmtCompact(b.backlog)} growing; the drain is limited by ${drainText(b.drainLimiter)}.`
      : `${b.warning ? 'Warning' : 'Bottleneck'}: ${CARD_NAMES[b.id]} at ${fmtPct(b.demandUtil)}${b.saturatedBy ? `, limited by ${SATURATED_BY_TEXT[b.saturatedBy] ?? b.saturatedBy}` : ''}.`
    : 'No bottleneck: every card is below 90% of its capacity.';
  // aria-live announcement, throttled to once per 5 s
  const [announced, setAnnounced] = useState('');
  const lastAt = useRef(0);
  useEffect(() => {
    const now = performance.now();
    const wait = Math.max(0, 5000 - (now - lastAt.current));
    const h = setTimeout(() => {
      lastAt.current = performance.now();
      setAnnounced(message);
    }, wait);
    return () => clearTimeout(h);
  }, [message]);
  const tab = useUi((s) => s.insightsTab);
  const setTab = useUi((s) => s.setInsightsTab);
  const hideNumbers = useUi((s) => s.challengeMode) && planned;
  const shedding = (['gateway', 'app'] as const).some((id) => snap.components[id].badges.includes('shedding'));
  return (
    <section className={`insights ${open ? '' : 'collapsed'}`} aria-label="Insights">
      <div className="insights-head">
        <button type="button" className="btn small" data-testid="insights-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} Insights
        </button>
        <span className={`banner ${b ? (b.warning ? 'amber' : 'red') : 'green'}`} data-testid="bottleneck">
          {hideNumbers ? 'Challenge mode: the planned bottleneck is hidden. Estimate, check, then press Start.' : `${planned ? 'Planned: ' : ''}${message}`}
          {shedding && !hideNumbers ? ' Protecting the transaction: shedding low-priority reads.' : ''}
          {b && !hideNumbers && (
            <button type="button" className="link" onClick={() => jumpTo(b.id, select)}>
              open
            </button>
          )}
        </span>
        <div className="sr-only" aria-live="polite">
          {announced}
        </div>
      </div>
      {open && (
        <>
          <div className="insights-tabs" role="tablist" aria-label="Insights sections">
            {TABS.map(([k, l]) => (
              <button key={k} type="button" role="tab" id={`itab-${k}`} aria-selected={tab === k} aria-controls="ipanel" className={`tab ${tab === k ? 'on' : ''}`} data-testid={`tab-${k}`} onClick={() => setTab(k)}>
                {l}
                {k === 'events' && events.length > 0 ? <span className="count">{events.length}</span> : null}
              </button>
            ))}
          </div>
          <div className="insights-body" role="tabpanel" id="ipanel" aria-labelledby={`itab-${tab}`}>
            <Suspense fallback={<p className="muted">Loading…</p>}>
            {tab === 'bottleneck' && (hideNumbers ? <p className="muted">Hidden in challenge mode until you start the simulation.</p> : <BottleneckTab />)}
            {tab === 'events' && <EventsTab />}
            {tab === 'challenge' && <ChallengeTab />}
            {tab === 'guided' && <GuidedTab />}
            {tab === 'compare' && <CompareTab />}
            {tab === 'cost' && <CostTab />}
            {tab === 'log' && <LogTab />}
            </Suspense>
          </div>
        </>
      )}
    </section>
  );
}

function EventsTab() {
  const events = useUi((s) => s.events);
  if (events.length === 0) return <p className="muted">Failures, breaker changes, autoscaling and queue events appear here.</p>;
  return (
    <ol className="log" reversed data-testid="event-log">
      {events
        .slice(-100)
        .reverse()
        .map((e, k) => (
          <li key={`${e.t}-${k}`} className={`ev-${e.kind}`}>
            <span className="num">{fmtElapsed(e.t)}</span> <span className={`ev-kind`}>{e.kind}</span> {friendlyText(e.message)}
          </li>
        ))}
    </ol>
  );
}
