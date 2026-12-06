// Guided challenges (§8.7): pick one, load it (preset + setup), change the design, then run the
// headless evaluator and see pass / fail per condition.
import { useState } from 'react';
import { challengeScenario, conditionLabel, evaluateGuided, GUIDED, GUIDED_BY_ID, type GuidedResult } from '../../edu/guided';
import { CARD_NAMES } from '../../content/names';
import type { ComponentId } from '../../model/ids';
import { CATALOG_BY_KEY } from '../../store/presetCatalog';
import { useUi } from '../../store/uiStore';
import { Dropdown } from '../common/Dropdown';

export function GuidedTab() {
  const scenario = useUi((s) => s.scenario);
  const presetKey = useUi((s) => s.presetKey);
  const replaceScenario = useUi((s) => s.replaceScenario);
  const addLog = useUi((s) => s.addLog);
  const defaultId = scenario.challengeId ?? GUIDED.find((g) => g.presetId === presetKey)?.id ?? 'payout-1';
  const [picked, setPicked] = useState<string>(defaultId);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<GuidedResult | null>(null);
  const g = GUIDED_BY_ID.get(picked)!;
  const loaded = scenario.challengeId === g.id;
  const groups = [...new Set(GUIDED.map((x) => x.presetId))].map((p) => ({
    label: CATALOG_BY_KEY.get(p)?.label ?? p,
    options: GUIDED.filter((x) => x.presetId === p).map((x) => [x.id, `${x.level}. ${x.title}`] as [string, string]),
  }));
  const run = () => {
    setRunning(true);
    setResult(null);
    // let the "Running…" state paint before the synchronous headless run
    setTimeout(() => {
      const r = evaluateGuided(g, scenario);
      setResult(r);
      setRunning(false);
      addLog(`guided "${g.title}": ${r.pass ? 'pass' : 'fail'}`, undefined, r.results.map((x) => `${x.pass ? '✓' : '✗'} ${x.label} (${x.observed})`).join('; '));
    }, 30);
  };
  return (
    <div className="insights-grid">
      <div>
        <h3>Guided challenge</h3>
        <Dropdown ariaLabel="Guided challenge" testId="guided-pick" value={picked} groups={groups} onChange={(v) => (setPicked(v), setResult(null))} />
        <p>
          <strong>{g.title}</strong> — {g.goal}
        </p>
        <ul className="plain conds">
          {g.conditions.map((c, i) => (
            <li key={i}>{conditionLabel(c)}</li>
          ))}
          {Object.entries(g.limits ?? {}).map(([id, n]) => (
            <li key={id}>
              {CARD_NAMES[id as ComponentId]}: at most {n} nodes
            </li>
          ))}
        </ul>
        <div className="row">
          <button
            type="button"
            className="btn"
            data-testid="guided-load"
            onClick={() => {
              replaceScenario(challengeScenario(g), g.presetId);
              setResult(null);
              addLog(`loaded guided "${g.title}"`);
            }}
          >
            {loaded ? 'Reload challenge' : 'Load challenge'}
          </button>
          <button type="button" className="btn primary" data-testid="guided-run" disabled={running} onClick={run}>
            {running ? 'Running…' : 'Run check'}
          </button>
        </div>
        {!loaded && <p className="muted">Load the challenge first, then change the design; Run check simulates your current design over the challenge window.</p>}
      </div>
      <div aria-live="polite">
        {result && (
          <>
            <p className={`banner ${result.pass ? 'green' : 'red'}`} data-testid="guided-verdict">
              {result.pass ? 'Passed: every condition holds.' : 'Not yet: see the conditions marked ✗.'}
            </p>
            <ul className="plain conds" data-testid="guided-results">
              {result.results.map((r) => (
                <li key={r.label} className={r.pass ? 'ok' : 'bad'}>
                  {r.pass ? '✓' : '✗'} {r.label} <span className="muted">— {r.observed}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
