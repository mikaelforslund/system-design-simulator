// App root: restore the scenario (share link, then autosave, else Blank / Scenario A per R14),
// connect the simulation worker and render the shell.
import { useEffect } from 'react';
import { decodeShare, loadSaved, SHARE_PREFIX } from './store/persistence';
import { CATALOG_BY_KEY } from './store/presetCatalog';
import { connectWorker, onWorkerMessage, useUi } from './store/uiStore';
import { AppShell } from './ui/layout/AppShell';
import { SimClient } from './worker/client';
import './styles/tokens.css';
import './styles/app.css';

let client: SimClient | null = null;

async function boot(): Promise<void> {
  const st = useUi.getState();
  if (location.hash.startsWith(SHARE_PREFIX)) {
    const r = await decodeShare(location.hash);
    // Strip the hash so a reload restores the autosave instead of re-applying the link.
    history.replaceState(null, '', location.pathname + location.search);
    if (r.ok) st.replaceScenario(r.scenario, null);
    else st.showToast(r.errors[0] ?? 'Could not read the share link.');
  } else {
    const saved = loadSaved();
    if (saved) {
      st.replaceScenario(saved.scenario, saved.presetKey);
      const base = saved.presetKey ? CATALOG_BY_KEY.get(saved.presetKey) : undefined;
      if (base && JSON.stringify(base.make()) !== JSON.stringify(saved.scenario)) useUi.setState({ modified: true });
    }
  }
  if (!client) {
    client = new SimClient();
    client.on(onWorkerMessage);
    connectWorker(client);
  }
}

export default function App() {
  useEffect(() => {
    void boot();
  }, []);
  return <AppShell />;
}
