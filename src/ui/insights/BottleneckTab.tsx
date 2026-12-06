// Bottleneck tab (§8.3): the first saturated hop and two fixes, "Protecting the transaction" when
// load shedding keeps high-priority work alive, and retry-storm warnings.
import { CARD_NAMES, drainText, SATURATED_BY_TEXT } from '../../content/names';
import { whatIfFix } from '../../edu/whatif';
import type { ComponentId } from '../../model/ids';
import { useUi, useView } from '../../store/uiStore';
import { fmtPct } from '../format';
import { jumpTo, PriorityBar } from './jump';

export const STORM_AMPLIFICATION = 2;

export function BottleneckTab() {
  const { snap } = useView();
  const scenario = useUi((s) => s.scenario);
  const select = useUi((s) => s.select);
  const openEdge = useUi((s) => s.openEdge);
  const masked = useUi((s) => s.challengeMode);
  const b = snap.bottleneck;
  const whatIf = b && !masked ? whatIfFix(scenario, b.id) : null;
  const shedders = (['gateway', 'app'] as const).filter((id) => snap.components[id].badges.includes('shedding'));
  const storms = scenario.edges.filter((e) => (snap.edges[e.id]?.amplification ?? 1) > STORM_AMPLIFICATION);
  return (
    <div className="insights-grid">
      <div>
        <h3>Bottleneck</h3>
        {b ? (
          <>
            <p>
              {b.backlog !== undefined ? (
                <>
                  <strong>Queue</strong> backlog of {Math.round(b.backlog).toLocaleString('en-US')} messages and growing: the drain is limited by {drainText(b.drainLimiter)}. Nothing is dropped yet; waits get longer.{' '}
                </>
              ) : (
                <>
                  <strong>{CARD_NAMES[b.id]}</strong> is at {fmtPct(b.demandUtil)} of capacity
                  {b.saturatedBy ? `, limited by ${SATURATED_BY_TEXT[b.saturatedBy] ?? b.saturatedBy}` : ''}
                  {b.warning ? ' (not saturated yet, but above 90%)' : ''}.{' '}
                </>
              )}
              <button type="button" className="link" onClick={() => jumpTo(b.id, select)}>
                Open {CARD_NAMES[b.id]}
              </button>
            </p>
            <h3>Two fixes</h3>
            {masked ? (
              <p className="muted">Hidden in challenge mode: size it yourself first.</p>
            ) : (
              <ol className="fixes">
                <li>{b.fixes[0]}</li>
                {whatIf ? <li data-testid="what-if">{whatIf}</li> : <li>{b.fixes[1]}</li>}
              </ol>
            )}
          </>
        ) : (
          <p className="muted">No bottleneck: every card is below 90% of its capacity.</p>
        )}
      </div>
      <div>
        {shedders.map((id) => {
          const m = snap.components[id];
          const hi = m.offeredByPriority?.high ?? 0;
          const lo = m.offeredByPriority?.low ?? 0;
          const servedHi = m.servedByPriority?.high ?? hi;
          const servedLo = m.servedByPriority?.low ?? lo;
          return (
            <div key={id} className="banner amber protect" data-testid="protecting">
              <strong>Protecting the transaction</strong> — {CARD_NAMES[id]} is shedding low-priority reads so writes and logins get through.
              <PriorityBar label="High priority (writes, logins)" served={servedHi} offered={hi} />
              <PriorityBar label="Low priority (reads)" served={servedLo} offered={lo} />
            </div>
          );
        })}
        {storms.map((e) => (
          <p key={e.id} className="banner red" data-testid="storm">
            Retry storm on {CARD_NAMES[e.from as ComponentId] ?? e.from} → {CARD_NAMES[e.to as ComponentId] ?? e.to}: every call is sent ×
            {snap.edges[e.id]!.amplification.toFixed(1)}.{' '}
            <button type="button" className="link" onClick={() => openEdge(e.id)}>
              Edit retries
            </button>
          </p>
        ))}
        {shedders.length === 0 && storms.length === 0 && <p className="muted">No shedding or retry storms right now.</p>}
      </div>
    </div>
  );
}

