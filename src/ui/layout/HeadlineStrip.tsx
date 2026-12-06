// Headline strip (DESIGN §6): derived numbers with "i" formula popovers, success rate (live, or the
// static plan labelled "planned" while stopped, R14), live throughput and p99, and a nodes list.
import { useMemo, useState } from 'react';
import { computePlan } from '../../calc';
import { evaluateFormula, FORMULAS, type FormulaId } from '../../calc/formulas';
import { PLANNED_SUCCESS_LABEL } from '../../calc/headline';
import { CARD_NAMES } from '../../content/names';
import { formatQuantity, type Quantity } from '../../model/units';
import { useUi, useView } from '../../store/uiStore';
import { InfoButton } from '../common/InfoButton';
import { QuantityText } from '../common/QuantityText';
import { fmtCompact, fmtMs } from '../format';

function Formula({ id }: { id: FormulaId }) {
  const scenario = useUi((s) => s.scenario);
  const r = evaluateFormula(id, scenario);
  return (
    <>
      <p className="pop-title">{FORMULAS[id].label}</p>
      <code className="block">{FORMULAS[id].template}</code>
      <code className="block">{r.substituted}</code>
      {r.note && <p className="muted">{r.note}</p>}
    </>
  );
}

function Stat({ label, q, small, formula, testId }: { label: string; q: Quantity; small?: string; formula?: FormulaId; testId: string }) {
  const masked = useUi((s) => s.challengeMode);
  return (
    <div className="stat">
      <div className="stat-label">
        {label} {formula && !masked && <InfoButton label={label}><Formula id={formula} /></InfoButton>}
      </div>
      <div className="stat-value" data-testid={testId}>
        <QuantityText q={q} masked={masked} />
      </div>
      <div className="stat-small">{masked ? 'estimate' : (small ?? q.basis)}</div>
    </div>
  );
}

export function HeadlineStrip() {
  const scenario = useUi((s) => s.scenario);
  const status = useUi((s) => s.status);
  const { snap, planned } = useView();
  const plan = useMemo(() => computePlan(scenario), [scenario]);
  const h = plan.headline;
  const [nodesOpen, setNodesOpen] = useState(false);
  const success = planned ? h.plannedSuccessApprox.value / 100 : snap.headlineLive.successRate;
  const short = plan.headline.nodes.filter((n) => n.needed > n.has);
  const masked = useUi((s) => s.challengeMode);
  return (
    <section className="headline" aria-label="Headline numbers">
      <Stat label="Avg req/s" q={h.avgRps} formula="avgRps" testId="h-avg" />
      <Stat label="Peak req/s" q={h.peakRps} formula="peakRps" testId="h-peak" />
      <Stat label="Writes/s" q={h.writesPeak} small={`peak · avg ${formatQuantity(h.writesAvg)}`} formula="writesPeak" testId="h-writes" />
      <Stat label="Reads/s" q={h.readsPeak} small={`peak · avg ${formatQuantity(h.readsAvg)}`} formula="readsPeak" testId="h-reads" />
      <Stat label="Ingress" q={h.ingress} formula="ingress" testId="h-ingress" />
      <Stat label="Egress" q={h.egress} formula="egress" testId="h-egress" />
      <Stat label="Storage/day" q={h.storagePerDay} small="avg, 1 copy" formula="storagePerDay" testId="h-storage-day" />
      <Stat label="Total storage" q={h.storageTotal} small={`1 copy · × ${scenario.inputs.copies}: ${formatQuantity(h.storageTotalCopies)}`} formula="storageTotal" testId="h-storage" />
      <div className="stat-group" role="group" aria-label="Live results">
      <div className={`stat success ${success < 0.99 ? 'bad' : ''}`}>
        <div className="stat-label">
          Success rate{' '}
          <InfoButton label="Success rate">
            <p className="pop-title">Success rate</p>
            <code className="block">served ÷ (served + rejected)</code>
            <p className="muted">
              {planned
                ? 'While stopped this is a static estimate at peak: the tightest card on the request path, plus unserved traffic. Start the simulation for the real value.'
                : `Live: ${fmtCompact(snap.units.servedRps)}/s served, ${fmtCompact(snap.units.rejectedRps)}/s rejected. Since start: ${(snap.headlineLive.successRateCum * 100).toFixed(2)}%.`}
            </p>
          </InfoButton>
        </div>
        <div className="stat-value" data-testid="h-success" aria-live="off">
          {masked && planned ? '?' : `${(success * 100).toFixed(success >= 0.9995 ? 0 : 1)}%`}
        </div>
        <div className="stat-small">{planned ? PLANNED_SUCCESS_LABEL : status === 'running' ? 'live' : 'paused'}</div>
      </div>
      <div className="stat">
        <div className="stat-label">Throughput</div>
        <div className="stat-value" data-testid="h-throughput">
          {masked && planned ? '?' : `${fmtCompact(snap.headlineLive.throughputRps)}/s`}
        </div>
        <div className="stat-small">{planned ? 'planned at peak' : status === 'running' ? 'live' : 'paused'}</div>
      </div>
      </div>
      <div className="stat">
        <div className="stat-label">p99</div>
        <div className="stat-value" data-testid="h-p99">
          {masked && planned ? '?' : fmtMs(snap.headlineLive.p99)}
        </div>
        <div className="stat-small">{planned ? 'planned at peak, path' : status === 'running' ? 'live, path' : 'paused, path'}</div>
      </div>
      <div className="stat nodes">
        <button type="button" className="btn small" aria-expanded={nodesOpen} onClick={() => setNodesOpen((v) => !v)}>
          Nodes ▾ {masked ? <span className="pill">hidden</span> : short.length > 0 ? <span className="pill red">{short.length} short</span> : <span className="pill green">ok</span>}
        </button>
        {nodesOpen && (
          <div className="popover nodes-pop" role="dialog" aria-label="Nodes needed and has">
            <table className="mini">
              <thead>
                <tr>
                  <th scope="col">Card</th>
                  <th scope="col">Needs</th>
                  <th scope="col">Has</th>
                  <th scope="col">Driver</th>
                </tr>
              </thead>
              <tbody>
                {h.nodes.map((n) => (
                  <tr key={n.id} className={n.needed > n.has ? 'short' : ''}>
                    <th scope="row">{CARD_NAMES[n.id]}</th>
                    <td className="num">{masked ? '?' : n.needed}</td>
                    <td className="num">{n.has}</td>
                    <td>{masked ? '' : n.driver}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">Planned at peak, target utilisation {Math.round(scenario.inputs.targetUtil * 100)}%.</p>
          </div>
        )}
      </div>
    </section>
  );
}
