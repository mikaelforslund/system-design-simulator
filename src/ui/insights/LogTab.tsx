import { nameOf } from '../../content/names';
// Session log (§8.2): actions and "because" reasons, exportable as Markdown or JSON.
import { logToJson, logToMarkdown } from '../../edu/sessionLog';
import { useUi } from '../../store/uiStore';
import { fmtElapsed } from '../format';

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LogTab() {
  const log = useUi((s) => s.sessionLog);
  const clear = useUi((s) => s.clearLog);
  const askBecause = useUi((s) => s.askBecause);
  const setAskBecause = useUi((s) => s.setAskBecause);
  return (
    <div>
      <div className="row">
        <button type="button" className="btn" data-testid="log-md" disabled={log.length === 0} onClick={() => download('session-log.md', logToMarkdown(log), 'text/markdown')}>
          Export Markdown
        </button>
        <button type="button" className="btn" data-testid="log-json" disabled={log.length === 0} onClick={() => download('session-log.json', logToJson(log), 'application/json')}>
          Export JSON
        </button>
        <button type="button" className="btn" disabled={log.length === 0} onClick={() => confirm('Clear the session log?') && clear()}>
          Clear
        </button>
        <label className="field-check" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 8 }}>
          <input type="checkbox" data-testid="ask-because" checked={askBecause} onChange={(e) => setAskBecause(e.target.checked)} />
          Ask why when I turn a card on
        </label>
      </div>
      {log.length === 0 ? (
        <p className="muted">Cards you turn on and off, challenge checks and saved runs are logged here. In challenge and interview mode (or with the box above ticked) turning a card on also asks why, and your reason is kept.</p>
      ) : (
        <ol className="log" reversed data-testid="session-log">
          {[...log].reverse().map((e, i) => (
            <li key={`${e.wallTime}-${i}`}>
              <span className="num">{fmtElapsed(e.simT)}</span> {e.action}
              {e.componentId ? ` ${nameOf(e.componentId)}` : ''}
              {e.reason ? <span className="muted"> — because {e.reason}</span> : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
