// Metrics table view: the accessible alternative to the canvas (DESIGN §6).
import { CARD_NAMES } from '../../content/names';
import { COMPONENT_IDS } from '../../model/ids';
import { useUi, useView } from '../../store/uiStore';
import { fmtCompact, fmtMs, fmtPct } from '../format';
import { HEALTH_TEXT } from './Card';
import { liveMetricRows } from '../liveMetrics';

const IN_COLUMNS = new Set(['In / out', 'Latency', 'Nodes']);

export function MetricsTable() {
  const { snap, planned } = useView();
  const select = useUi((s) => s.select);
  const masked = useUi((s) => s.challengeMode);
  const hideNumbers = masked && planned;
  const poolSize = useUi((s) => s.scenario.components.primaryDb.settings.poolSize);
  if (hideNumbers) return <p className="muted table-wrap">Challenge mode: the planned metrics are hidden. Check your estimates, then press Start.</p>;
  return (
    <div className="table-wrap">
      <table className="metrics">
        <caption>
          Every card's metrics {planned ? '(planned at peak)' : `at ${snap.t.toFixed(1)} s`}
        </caption>
        <thead>
          <tr>
            <th scope="col">Card</th>
            <th scope="col">Health</th>
            <th scope="col">In /s</th>
            <th scope="col">Out /s</th>
            <th scope="col">Utilisation</th>
            <th scope="col">Dropped /s</th>
            <th scope="col">p50</th>
            <th scope="col">p99</th>
            <th scope="col">Nodes (needs)</th>
            <th scope="col">Details</th>
          </tr>
        </thead>
        <tbody>
          {COMPONENT_IDS.map((id) => {
            const m = snap.components[id];
            return (
              <tr key={id} className={`h-${m.health}`}>
                <th scope="row">
                  <button type="button" className="link" onClick={() => select(id)}>
                    {CARD_NAMES[id]}
                  </button>
                </th>
                <td>{m.enabled ? HEALTH_TEXT[m.health] : m.passThroughRps > 0 ? `off, passing ${fmtCompact(m.passThroughRps)}/s` : m.rejectedByReason.unserved > 0 ? `off, ${fmtCompact(m.rejectedByReason.unserved)}/s unserved` : 'off'}</td>
                <td className="num">{fmtCompact(m.inRps)}</td>
                <td className="num">{fmtCompact(m.outRps)}</td>
                <td className="num">{m.enabled ? fmtPct(m.demandUtil) : '–'}</td>
                <td className="num">{m.droppedRps > 0 ? fmtCompact(m.droppedRps) : '0'}</td>
                <td className="num">{m.enabled ? fmtMs(m.p50) : '–'}</td>
                <td className="num">{m.enabled ? fmtMs(m.p99) : '–'}</td>
                <td className="num">
                  {m.nodes}
                  {m.nodesRecommended && !masked ? ` (${m.nodesRecommended}${m.recommendedDriver ? `, ${m.recommendedDriver}` : ''})` : ''}
                </td>
                <td className="details">
                  {m.badges.length > 0 && <div>{m.badges.join(', ')}</div>}
                  {m.enabled &&
                    liveMetricRows(id, m, id === 'primaryDb' ? poolSize : null, masked)
                      .filter(([k]) => !IN_COLUMNS.has(k))
                      .map(([k, v]) => (
                        <div key={k}>
                          {k}: {v}
                        </div>
                      ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
