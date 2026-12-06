// Compare runs (§8.6): save the current run, then pick two to see side by side with Δ and a
// settings diff. Re-simulating a saved run is deferred (R17).
import { useState } from 'react';
import { compareSummaries, diffScenarios } from '../../edu/compare';
import { useUi } from '../../store/uiStore';
import { Dropdown } from '../common/Dropdown';

const fmt = (label: string, v: number) =>
  label === 'Success rate' ? `${(v * 100).toFixed(2)}%` : label.includes('cost') ? `$${Math.round(v).toLocaleString('en-US')}` : Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1);

const show = (v: unknown) => (v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function CompareTab() {
  const runs = useUi((s) => s.runs);
  const save = useUi((s) => s.saveRun);
  const del = useUi((s) => s.deleteRun);
  const scenarioName = useUi((s) => s.scenario.name);
  const [name, setName] = useState('');
  const [aId, setA] = useState<string | null>(null);
  const [bId, setB] = useState<string | null>(null);
  const a = runs.find((r) => r.id === aId) ?? runs[runs.length - 2] ?? null;
  const b = runs.find((r) => r.id === bId) ?? runs[runs.length - 1] ?? null;
  const options = runs.map((r) => [r.id, `${r.name} · ${new Date(r.savedAt).toLocaleTimeString()}`] as [string, string]);
  return (
    <div className="insights-grid">
      <div>
        <h3>Save this run</h3>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            save(name.trim() || `${scenarioName} #${runs.length + 1}`);
            setName('');
          }}
        >
          <input type="text" aria-label="Run name" placeholder={`${scenarioName} #${runs.length + 1}`} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn" data-testid="save-run">
            Save run
          </button>
        </form>
        <p className="muted">Keeps the scenario and a summary (peak p99, drops, success, nodes, storage, peak queue, cost). The last 20 are kept.</p>
        {runs.length > 0 && (
          <ul className="plain runs">
            {runs.map((r) => (
              <li key={r.id}>
                {r.name} <span className="muted">({new Date(r.savedAt).toLocaleTimeString()})</span>{' '}
                <button type="button" className="link" onClick={() => del(r.id)} aria-label={`Delete ${r.name}`}>
                  delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        {a && b && a.id !== b.id ? (
          <>
            <div className="row">
              <Dropdown ariaLabel="Run A" value={a.id} groups={[{ options }]} onChange={setA} />
              <span>vs</span>
              <Dropdown ariaLabel="Run B" value={b.id} groups={[{ options }]} onChange={setB} />
            </div>
            <table className="mini" data-testid="compare-table">
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  <th scope="col">A</th>
                  <th scope="col">B</th>
                  <th scope="col">Δ</th>
                </tr>
              </thead>
              <tbody>
                {compareSummaries(a.summary, b.summary).map((r) => {
                  const better = r.delta === 0 ? '' : (r.delta > 0) === r.higherIsBetter ? 'better' : 'worse';
                  return (
                    <tr key={r.label}>
                      <th scope="row">{r.label}</th>
                      <td className="num">{fmt(r.label, r.a)}</td>
                      <td className="num">{fmt(r.label, r.b)}</td>
                      <td className={`num ${better}`}>
                        {r.delta > 0 ? '+' : ''}
                        {fmt(r.label, r.delta)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <h3>Settings diff</h3>
            <SettingsDiff a={a.scenario} b={b.scenario} />
          </>
        ) : (
          <p className="muted">Save two runs to compare them side by side.</p>
        )}
      </div>
    </div>
  );
}

function SettingsDiff({ a, b }: { a: Parameters<typeof diffScenarios>[0]; b: Parameters<typeof diffScenarios>[1] }) {
  const d = diffScenarios(a, b);
  if (d.length === 0) return <p className="muted">Same settings.</p>;
  return (
    <ul className="plain diff">
      {d.slice(0, 40).map((x) => (
        <li key={x.path}>
          <code>{x.path}</code>: {show(x.a)} → {show(x.b)}
        </li>
      ))}
      {d.length > 40 && <li className="muted">…and {d.length - 40} more</li>}
    </ul>
  );
}
