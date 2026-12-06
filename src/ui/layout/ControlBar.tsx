// Control bar (DESIGN §6, §7): preset and demo select, Start, Pause/Resume, Step, Stop, speeds,
// clock, Reset to preset, Skip to…, view and zoom, Share, Export, Import, Help.
import { InterviewClock } from './InterviewClock';
import { useRef, useState, useSyncExternalStore } from 'react';
import { encodeShare, readJsonFile, downloadJson, SHARE_WARN_CHARS } from '../../store/persistence';
import { CATALOG } from '../../store/presetCatalog';
import { useUi } from '../../store/uiStore';
import { SPEEDS, type Speed } from '../../worker/protocol';
import { Dropdown } from '../common/Dropdown';
import { fmtClock, fmtElapsed } from '../format';

const SPEED_LABEL: Record<Speed, string> = { 1: '1×', 1440: '1 day/min' };

/** Parse "09:02", "9:02:30", "+10m", "+90s", "600" (seconds from start) into simulated seconds. */
export function parseSkip(text: string, startTimeS: number, nowT: number): number | null {
  const t = text.trim();
  let m = /^\+?(\d+(?:\.\d+)?)\s*(s|m|min|h)?$/i.exec(t);
  if (m && t.startsWith('+')) {
    const v = Number(m[1]);
    const u = (m[2] ?? 's').toLowerCase();
    return nowT + v * (u === 'h' ? 3600 : u.startsWith('m') ? 60 : 1);
  }
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (m) {
    const abs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
    let rel = abs - (startTimeS % 86400);
    if (rel < 0) rel += 86400;
    return rel;
  }
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  return null;
}

function useMediaQuery(q: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = matchMedia(q);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => matchMedia(q).matches,
    () => false,
  );
}

export function ControlBar() {
  const s = useUi();
  const t = s.live?.t ?? 0;
  const clock = fmtClock(s.scenario.traffic.startTimeS, t);
  const fileRef = useRef<HTMLInputElement>(null);
  const [skipOpen, setSkipOpen] = useState(false);
  const [skipText, setSkipText] = useState('');
  const [skipErr, setSkipErr] = useState<string | null>(null);
  const running = s.status === 'running';

  const compact = useMediaQuery('(max-width: 1599px)');
  const narrow = useMediaQuery('(max-width: 1279px)');
  const eduButtons = (
    <>
      <button type="button" className="btn" role={narrow ? 'menuitem' : undefined} aria-pressed={s.challengeMode} data-testid="challenge" onClick={() => { s.setChallengeMode(!s.challengeMode); s.setInsightsTab('challenge'); }}>
        Challenge
      </button>
      <button type="button" className="btn" role={narrow ? 'menuitem' : undefined} data-testid="interview" onClick={() => { if (!s.interview) s.startInterview(); s.setInsightsTab('challenge'); }}>
        Interview
      </button>
    </>
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const secondary = (
    <>
      {narrow && eduButtons}
      <button type="button" className="btn" role={compact ? 'menuitem' : undefined} aria-pressed={s.view === 'table'} onClick={() => s.setView(s.view === 'canvas' ? 'table' : 'canvas')}>
        {s.view === 'canvas' ? 'Metrics table' : 'Canvas'}
      </button>
      <span className="cb-zoom">
        <button type="button" className="btn icon" aria-label="Zoom out" onClick={(e) => { e.stopPropagation(); s.setZoom(s.zoom - 0.25); }}>
          −
        </button>
        <button type="button" className="btn icon" aria-label="Zoom in" onClick={(e) => { e.stopPropagation(); s.setZoom(s.zoom + 0.25); }}>
          +
        </button>
        <button type="button" className="btn" aria-label="Fit the diagram to the canvas" disabled={s.zoom === 1} onClick={(e) => { e.stopPropagation(); s.setZoom(1); }}>
          Fit
        </button>
      </span>
      <button
        type="button"
        className="btn"
        role={compact ? 'menuitem' : undefined}
        onClick={async () => {
          const hash = await encodeShare(s.scenario);
          // Copy the link without writing it into the address bar (a reload must not re-apply it).
          const url = `${location.origin}${location.pathname}${location.search}${hash}`;
          try {
            await navigator.clipboard.writeText(url);
            s.showToast(hash.length > SHARE_WARN_CHARS ? `Link copied, but it is long (${hash.length} characters); some apps may cut it.` : 'Share link copied.');
          } catch {
            window.prompt('Copy this share link:', url);
          }
        }}
      >
        Share
      </button>
      <button type="button" className="btn" role={compact ? 'menuitem' : undefined} data-testid="export" onClick={() => downloadJson(s.scenario)}>
        Export
      </button>
      <button type="button" className="btn" role={compact ? 'menuitem' : undefined} data-testid="import" onClick={() => fileRef.current?.click()}>
        Import
      </button>
      <button type="button" className="btn icon" role={compact ? 'menuitem' : undefined} aria-label="Keyboard help" aria-keyshortcuts="?" onClick={() => s.setHelpOpen(true)}>
        ?
      </button>
    </>
  );

  const doSkip = () => {
    const v = parseSkip(skipText, s.scenario.traffic.startTimeS, t);
    if (v === null || v < t) {
      setSkipErr(v !== null ? 'That time has already passed; Stop to go back.' : 'Use 09:02, +10m or seconds.');
      return;
    }
    s.skipTo(v);
    setSkipOpen(false);
    setSkipErr(null);
  };

  return (
    <header className="controlbar" role="toolbar" aria-label="Simulation controls">
      <div className="cb-group">
        <Dropdown
          id="preset"
          testId="preset"
          ariaLabel="Preset or demo"
          className="preset-dd"
          value={s.presetKey ?? ''}
          placeholder="Custom scenario"
          groups={(['Presets', 'Teaching demos'] as const).map((g) => ({
            label: g,
            options: CATALOG.filter((c) => c.group === g).map((c) => [c.key, c.label] as [string, string]),
          }))}
          onChange={(key) => {
            if (s.modified && !confirm('Load a different preset? Your changes to this one will be replaced.')) return;
            s.loadPreset(key);
          }}
        />
        {s.modified && <span className="pill">modified</span>}
      </div>
      <div className="cb-group">
        <button type="button" className="btn primary" data-testid="play" aria-keyshortcuts="Space" onClick={s.togglePlay}>
          {running ? 'Pause' : s.status === 'paused' ? 'Resume' : 'Start'}
        </button>
        <button type="button" className="btn" data-testid="step" aria-keyshortcuts="." disabled={running} onClick={s.step}>
          Step
        </button>
        <button type="button" className="btn" data-testid="stop" aria-keyshortcuts="Escape" disabled={s.status === 'stopped'} onClick={s.stop}>
          Stop
        </button>
      </div>
      <div className="cb-group" role="radiogroup" aria-label="Speed">
        {SPEEDS.map((sp, i) => (
          <button
            key={sp}
            type="button"
            role="radio"
            aria-checked={s.speed === sp}
            aria-keyshortcuts={String(i + 1)}
            className={`btn seg ${s.speed === sp ? 'on' : ''}`}
            onClick={() => s.setSpeed(sp)}
          >
            {SPEED_LABEL[sp]}
          </button>
        ))}
      </div>
      <div className="cb-clock" aria-live="off" data-testid="clock" data-t={t.toFixed(1)} data-status={s.status}>
        <span className="clock-time">
          Day {clock.day} · {clock.time}
        </span>
        <span className="clock-sub">
          elapsed {fmtElapsed(t)}
          {running && s.actualSpeed > 0 && Math.abs(s.actualSpeed - s.speed) / s.speed > 0.1 ? ` · actual ${s.actualSpeed.toFixed(0)}×` : ''}
        </span>
      </div>
      <InterviewClock />
      <div className="cb-group">
        <button type="button" className="btn" onClick={() => setSkipOpen((v) => !v)} aria-expanded={skipOpen}>
          Skip to…
        </button>
        {skipOpen && (
          <div className="popover skip-pop" role="dialog" aria-label="Skip to a time">
            <label htmlFor="skip">Time (09:02), +10m or seconds from start</label>
            <div className="row">
              <input id="skip" data-testid="skip-input" value={skipText} autoFocus onChange={(e) => setSkipText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doSkip()} />
              <button type="button" className="btn primary" data-testid="skip-go" onClick={doSkip}>
                Go
              </button>
            </div>
            {skipErr && <p className="field-error">{skipErr}</p>}
          </div>
        )}
        <button
          type="button"
          className="btn"
          disabled={!s.presetKey}
          onClick={() => {
            if (!s.modified || confirm('Reset to the preset? Your changes will be lost.')) s.resetToPreset();
          }}
        >
          Reset to preset
        </button>
        {!narrow && eduButtons}
      </div>
      <div className="cb-group right">
        {compact ? (
          <div className="cb-more">
            <button type="button" className="btn icon" aria-label="More actions" aria-haspopup="menu" aria-expanded={moreOpen} data-testid="more" onClick={() => setMoreOpen((v) => !v)}>
              ⋯
            </button>
            {moreOpen && (
              <div className="popover more-pop" role="menu" aria-label="More actions" onClick={() => setMoreOpen(false)}>
                {secondary}
              </div>
            )}
          </div>
        ) : (
          secondary
        )}
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          data-testid="import-file"
          aria-label="Import scenario JSON"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const r = await readJsonFile(f);
            if (r.ok) {
              s.replaceScenario(r.scenario, null);
              s.showToast(`Imported "${r.scenario.name}".`);
            } else s.showToast(`Import failed: ${r.errors.slice(0, 3).join('; ')}`);
          }}
        />
      </div>
    </header>
  );
}
