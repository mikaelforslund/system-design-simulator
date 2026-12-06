// App shell (DESIGN §6): control bar, headline strip, inputs (left), canvas (centre), drawer
// (right), insights (bottom). Below 1200 px the drawer overlays; below 900 px panels become tabs.
import { ErrorBoundary } from '../common/ErrorBoundary';
import { BecausePrompt } from './BecausePrompt';
import { lazy, Suspense, useEffect } from 'react';
import { useUi } from '../../store/uiStore';
import { Canvas } from '../canvas/Canvas';
import { MetricsTable } from '../canvas/MetricsTable';
import { Drawer } from '../drawer/Drawer';
import { ControlBar } from './ControlBar';
import { HeadlineStrip } from './HeadlineStrip';
import { InputsPanel } from './InputsPanel';
import { Insights } from './Insights';
import { onGlobalKey } from './keyboard';

const Help = lazy(() => import('./Help').then((m) => ({ default: m.Help })));

const TABS = [
  ['inputs', 'Inputs'],
  ['canvas', 'Canvas'],
  ['details', 'Details'],
  ['insights', 'Insights'],
] as const;

export function AppShell() {
  const view = useUi((s) => s.view);
  const tab = useUi((s) => s.mobileTab);
  const setTab = useUi((s) => s.setMobileTab);
  const drawerOpen = useUi((s) => s.drawerOpen);
  const toast = useUi((s) => s.toast);
  const helpOpen = useUi((s) => s.helpOpen);
  const selected = useUi((s) => s.selected);
  useEffect(() => {
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);
  return (
    <div className={`shell tab-${tab} ${drawerOpen ? 'drawer-open' : ''}`}>
      <ErrorBoundary name="control bar">
        <ControlBar />
      </ErrorBoundary>
      <ErrorBoundary name="headline">
        <HeadlineStrip />
      </ErrorBoundary>
      <nav className="mobile-tabs" aria-label="Panels">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" className={`btn seg ${tab === k ? 'on' : ''}`} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>
      <main className="main">
        <ErrorBoundary name="inputs panel">
          <InputsPanel />
        </ErrorBoundary>
        <section className="centre" aria-label={view === 'canvas' ? 'Canvas' : 'Metrics table'}>
          <ErrorBoundary name={view === 'canvas' ? 'diagram' : 'metrics table'}>{view === 'canvas' ? <Canvas /> : <MetricsTable />}</ErrorBoundary>
        </section>
        <ErrorBoundary name="details panel" key={selected ?? 'none'}>
          <Drawer />
        </ErrorBoundary>
      </main>
      <ErrorBoundary name="insights panel">
        <Insights />
      </ErrorBoundary>
      {helpOpen && (
        <Suspense fallback={null}>
          <Help />
        </Suspense>
      )}
      <BecausePrompt />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
