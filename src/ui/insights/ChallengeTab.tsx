// Challenge mode (§8.1) and interview mode (§8.8).
import { useMemo, useState } from 'react';
import { checkEstimates, DEFAULT_TOLERANCE, type ChallengeKey, type EstimateCheck, type Tolerance } from '../../calc/challenge';
import type { ScalableId } from '../../calc/nodes';
import { CARD_NAMES } from '../../content/names';
import { CLOSING_PARTS, INTERVIEW_PHASES } from '../../edu/interview';
import { useUi } from '../../store/uiStore';
import { Dropdown } from '../common/Dropdown';
import { Toggle } from '../common/NumberField';
import { InterviewClock } from '../layout/InterviewClock';

const BASE_KEYS: Array<[ChallengeKey, string, string]> = [
  ['avgRps', 'Average req/s', 'req/s'],
  ['peakRps', 'Peak req/s', 'req/s'],
  ['writesPeak', 'Writes/s at peak', 'req/s'],
  ['readsPeak', 'Reads/s at peak', 'req/s'],
  ['egress', 'Egress at peak', 'Mbps'],
  ['storageTotal', 'Storage, one copy', 'TB'],
  ['storageTotalCopies', 'Storage with copies', 'TB'],
];
const NODE_CANDIDATES: ScalableId[] = ['app', 'gateway', 'replicas', 'primaryDb', 'cache', 'workers', 'cdn', 'rtEdge', 'queue'];

export function ChallengeTab() {
  const on = useUi((s) => s.challengeMode);
  const setOn = useUi((s) => s.setChallengeMode);
  const scenario = useUi((s) => s.scenario);
  const addLog = useUi((s) => s.addLog);
  const [tol, setTol] = useState<Tolerance>(DEFAULT_TOLERANCE);
  const [values, setValues] = useState<Partial<Record<ChallengeKey, string>>>({});
  const [result, setResult] = useState<EstimateCheck[] | null>(null);
  const nodeKeys = useMemo(
    () => NODE_CANDIDATES.filter((id) => scenario.components[id].enabled).slice(0, 3).map((id) => [`nodes.${id}` as ChallengeKey, `${CARD_NAMES[id]} nodes`, 'nodes'] as [ChallengeKey, string, string]),
    [scenario],
  );
  const keys = [...BASE_KEYS, ...nodeKeys];
  const check = () => {
    const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v && v.trim() !== ''));
    const r = checkEstimates(scenario, filled, tol);
    setResult(r);
    addLog(`challenge check: ${r.filter((x) => x.mark === '✓').length}/${r.length} ✓`);
  };
  return (
    <div className="insights-grid">
      <div>
        <h3>Challenge mode</h3>
        <Toggle label="Hide derived numbers and node recommendations" checked={on} onChange={setOn} />
        <form
          className="estimates"
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
        >
          {keys.map(([k, label, ph]) => (
            <label key={k} className="est-row">
              <span>{label}</span>
              <input type="text" value={values[k] ?? ''} placeholder={ph} data-testid={`est-${k}`} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} />
            </label>
          ))}
          <div className="row">
            <span className="muted">Tolerance</span>
            <Dropdown
              ariaLabel="Tolerance"
              value={String(tol)}
              groups={[{ options: [['0.05', '±5%'], ['0.1', '±10%'], ['0.25', '±25%']] }]}
              onChange={(v) => setTol(Number(v) as Tolerance)}
            />
            <button type="submit" className="btn primary" data-testid="check-estimates">
              Check
            </button>
          </div>
        </form>
      </div>
      <div>
        {result ? (
          <table className="mini results" data-testid="estimate-results">
            <thead>
              <tr>
                <th scope="col">Estimate</th>
                <th scope="col">Mark</th>
                <th scope="col">Error</th>
                <th scope="col">Formula</th>
              </tr>
            </thead>
            <tbody>
              {result.map((r) => (
                <tr key={r.key} className={`mark-${r.mark === '✓' ? 'ok' : r.mark === '~' ? 'near' : 'bad'}`}>
                  <th scope="row">{keys.find(([k]) => k === r.key)?.[1] ?? r.key}</th>
                  <td aria-label={r.mark === '✓' ? 'correct' : r.mark === '~' ? 'close' : 'wrong'}>{r.mark}</td>
                  <td className="num">{r.errorPct === null ? (r.parseError ?? 'unreadable') : `${r.errorPct >= 0 ? '+' : ''}${(r.errorPct * 100).toFixed(1)}%`}</td>
                  <td>
                    <code>{r.formula}</code>
                    {r.note && <div className="muted">{r.note}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Type your estimates (shorthand like 5K, 2.5 Gbps or 4 PB is understood) and press Check.</p>
        )}
        <Interview />
      </div>
    </div>
  );
}

function Interview() {
  const iv = useUi((s) => s.interview);
  const start = useUi((s) => s.startInterview);
  const finish = useUi((s) => s.finishInterview);
  const [parts, setParts] = useState<Record<string, string>>({});
  if (!iv) {
    return (
      <section className="interview">
        <h3>Interview mode</h3>
        <p className="muted">45 minutes: {INTERVIEW_PHASES.map((p) => `${p.name} ${p.minutes}`).join(' · ')} min. In the last phase you type a four-part closing summary (requirements, estimates, design, trade-offs); it is saved to the session log.</p>
        <button type="button" className="btn" data-testid="interview-start" onClick={start}>
          Start interview
        </button>
      </section>
    );
  }
  return (
    <section className="interview">
      <h3>Interview mode</h3>
      <InterviewClock showPrompt />
      {!iv.finished ? (
        <button type="button" className="btn" onClick={() => finish(null)}>
          Finish: write the closing summary
        </button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            finish(parts);
          }}
        >
          {CLOSING_PARTS.map((p) => (
            <label key={p} className="est-row wide">
              <span>{p}</span>
              <textarea rows={2} value={parts[p] ?? ''} onChange={(e) => setParts((x) => ({ ...x, [p]: e.target.value }))} />
            </label>
          ))}
          <button type="submit" className="btn primary">
            Save the closing summary to the log
          </button>
        </form>
      )}
    </section>
  );
}
