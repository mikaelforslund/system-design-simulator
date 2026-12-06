// Drawer (DESIGN §6): header and toggle; settings and capacity; edge resilience; sparklines;
// formula with values; explain this card; failure injection; autoscaling; rejected by reason and
// the storage chart.
import { useEffect, useRef, useState } from 'react';
import { evaluateFormula, type FormulaId } from '../../calc/formulas';
import { SCALABLE_IDS, type ScalableId } from '../../calc/nodes';
import { STORE_IDS, type StoreId } from '../../calc/stores';
import { EXPLAIN } from '../../content/explain';
import { CARD_NAMES, REASON_COLOR, REASON_LABEL } from '../../content/names';
import { externalLimit } from '../../calc/loads';
import { quotaRaised } from '../../model/defaults';
import { CALLABLE_EXTERNALS, isExternal, REJECT_REASONS, type CallableExternalId, type ComponentId } from '../../model/ids';
import type { FailureKind } from '../../model/types';
import { historyOf, storageSeriesOf } from '../../store/history';
import { useUi, useView } from '../../store/uiStore';
import { HEALTH_COLOR, HEALTH_TEXT } from '../canvas/Card';
import { NumberField, Select, Toggle } from '../common/NumberField';
import { fmtCompact, fmtMs, fmtPct } from '../format';
import { SettingsForm, setAt } from './SettingsForm';
import { SparkBox } from './Sparkline';
import { StorageChart } from './StorageChart';
import { liveMetricRows } from '../liveMetrics';
import { PriorityBar } from '../insights/jump';

const NODE_CARDS = new Set<ComponentId>(['cdn', 'rtEdge', 'gateway', 'app', 'queue', 'workers', 'cache', 'primaryDb', 'replicas', 'objectStore', 'auditLog', 'analytics', 'observability', 'waitingRoom']);
const CAPACITY_UNIT: Partial<Record<ComponentId, string>> = {
  cdn: 'req/s per node',
  rtEdge: 'connections per node',
  gateway: 'req/s per node',
  app: 'req/s per node',
  queue: 'msgs/s per node',
  workers: 'msgs/s per node',
  cache: 'ops/s per node',
  primaryDb: 'writes/s per node',
  replicas: 'reads/s per node',
  auditLog: 'writes/s per node',
  analytics: 'events/s per node',
};

export function Drawer() {
  const selected = useUi((s) => s.selected);
  const open = useUi((s) => s.drawerOpen);
  const section = useUi((s) => s.drawerSection);
  const close = useUi((s) => s.closeDrawer);
  const ref = useRef<HTMLElement>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !ref.current) {
      if (!open && shown.current !== null) shown.current = 'closed'; // reopening the same card focuses it again
      return;
    }
    const target = ref.current.querySelector<HTMLElement>(`[data-section="${section}"]`);
    if (section !== 'settings' && target) target.scrollIntoView({ block: 'start' });
    // Move focus to the drawer only when the learner opens a card, not on page load (Clients is
    // selected at start; focusing it then highlighted the title).
    const key = `${selected}|${section}`;
    const initial = shown.current === null;
    const same = shown.current === key; // also guards React's double effect run in dev
    shown.current = key;
    if (initial || same) return;
    ref.current.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }, [open, selected, section]);
  if (!open || !selected) {
    return (
      <aside className="drawer drawer-empty" aria-label="Details">
        <p className="muted">Select a card to see its settings, live metrics, formula and failure menu.</p>
        <p className="muted">Keys: arrows move between cards, Enter opens one, T toggles it, + / − change nodes, F opens failures.</p>
      </aside>
    );
  }
  return (
    <aside className="drawer" aria-label={`Details: ${selected === 'rejected' ? 'Rejected' : CARD_NAMES[selected]}`} ref={ref}>
      <button type="button" className="drawer-close" aria-label="Close details" onClick={close}>
        ×
      </button>
      {selected === 'rejected' ? <RejectedDetail /> : <CardDrawer id={selected} />}
    </aside>
  );
}

function RejectedDetail() {
  const { snap } = useView();
  const total = REJECT_REASONS.reduce((a, r) => a + snap.rejectedRps[r], 0);
  return (
    <div>
      <h2 tabIndex={-1}>Rejected</h2>
      <Explain id="rejected" />
      <section>
        <h3>By reason</h3>
        <table className="mini">
          <thead>
            <tr>
              <th scope="col">Reason</th>
              <th scope="col">Now /s</th>
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {REJECT_REASONS.map((r) => (
              <tr key={r}>
                <th scope="row">
                  <span className="swatch" style={{ background: REASON_COLOR[r] }} /> {REASON_LABEL[r]}
                </th>
                <td className="num">{fmtCompact(snap.rejectedRps[r])}</td>
                <td className="num">{fmtCompact(snap.rejectedTotals[r])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">Now: {fmtCompact(total)}/s. Success rate {fmtPct(snap.headlineLive.successRate)} (served ÷ served + rejected; analytics and observability are exempt).</p>
      </section>
      <section>
        <h3>By card</h3>
        <ul className="plain">
          {Object.entries(snap.rejectedEdges)
            .filter(([, v]) => (v ?? 0) > 0)
            .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
            .map(([id, v]) => (
              <li key={id}>
                {CARD_NAMES[id as ComponentId]}: {fmtCompact(v ?? 0)}/s
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}

function Explain({ id }: { id: ComponentId | 'rejected' }) {
  const e = EXPLAIN[id];
  return (
    <section data-section="explain" className="explain">
      <h3>Explain this card</h3>
      <dl>
        <dt>What</dt>
        <dd>{e.what}</dd>
        <dt>When</dt>
        <dd>{e.when}</dd>
        <dt>Trap</dt>
        <dd>{e.trap}</dd>
      </dl>
    </section>
  );
}

function CardDrawer({ id }: { id: ComponentId }) {
  const scenario = useUi((s) => s.scenario);
  const edit = useUi((s) => s.edit);
  const toggle = useUi((s) => s.toggleCard);
  const setCapacity = useUi((s) => s.setCapacity);
  const { snap, planned } = useView();
  const c = scenario.components[id];
  const m = snap.components[id];
  const callable = (CALLABLE_EXTERNALS as readonly string[]).includes(id);
  const edgeFocus = useUi((s) => s.edgeFocus);
  const masked = useUi((s) => s.challengeMode);
  const callEdges = scenario.edges.filter((e) => e.resilience && e.kind === 'call' && (e.from === id || e.to === id));
  const hist = historyOf(id);
  const target = scenario.inputs.targetUtil;
  const cap = c.capacityPerNode;
  return (
    <div>
      <header className="drawer-head">
        <span className="health-dot" style={{ background: c.enabled ? HEALTH_COLOR[m.health] : '#BDBDBD' }} aria-hidden="true" />
        <h2 tabIndex={-1}>{CARD_NAMES[id]}</h2>
        {id !== 'clients' && <Toggle label={c.enabled ? 'On' : 'Off'} checked={c.enabled} onChange={() => toggle(id)} />}
      </header>
      {masked && planned ? (
        <p className="status-line">{c.enabled ? 'on' : 'off'} · planned numbers hidden in challenge mode</p>
      ) : (
      <p className="status-line">
        {c.enabled ? `${HEALTH_TEXT[m.health]} · ${fmtCompact(m.inRps)}/s in · ${fmtPct(m.demandUtil)} of capacity` : m.passThroughRps > 0 ? `off · passing ${fmtCompact(m.passThroughRps)}/s through` : m.rejectedByReason.unserved > 0 ? `off · ${fmtCompact(m.rejectedByReason.unserved)}/s unserved` : 'off'}
        {planned ? ' (planned at peak)' : ''}
        {m.droppedRps > 0 ? ` · dropping ${fmtCompact(m.droppedRps)}/s` : ''}
      </p>
      )}

      <NothingRouted id={id} />
      <section data-section="settings">
        <h3>Settings and capacity</h3>
        {NODE_CARDS.has(id) && (
          <div className="settings-grid">
            <NumberField label="Nodes" value={c.nodes} min={1} integer onChange={(v) => edit((s) => void (s.components[id].nodes = v ?? 1))} />
            {cap !== null && (
              <NumberField
                label={`Capacity per node (${CAPACITY_UNIT[id] ?? 'per node'})`}
                title="Enter the maximum, not the safe value: the target utilisation is applied for you."
                value={cap}
                min={0.001}
                onChange={(v) => setCapacity(id, v)}
                hint={`Effective capacity at ${fmtPct(target)}: ${fmtCompact(c.nodes * cap * target)}/s (max ${fmtCompact(c.nodes * cap)}/s)`}
              />
            )}
            <NumberField label="Base latency" unit="ms" value={c.baseLatencyMs} min={0} onChange={(v) => edit((s) => void (s.components[id].baseLatencyMs = v ?? 0))} />
            <Select label="Zones" value={String(c.zones) as '1' | '3'} options={[['1', '1 zone'], ['3', '3 zones']]} onChange={(z) => edit((s) => void (s.components[id].zones = Number(z) as 1 | 3))} />
          </div>
        )}
        {callable && (
          <p className="muted">
            Effective limit: {fmtCompact(externalLimit(scenario, id as CallableExternalId))}/s
            {quotaRaised(scenario.components, id as CallableExternalId) ? ' (raised above the provider baseline)' : ''}.
          </p>
        )}
        {(id === 'app' || id === 'queue') && <WritesViaQueueField linked={id === 'queue'} />}
        <SettingsForm owner={id} value={c.settings as Record<string, unknown>} hide={id === 'app' ? ['writesViaQueueShare'] : []} onChange={(path, v) => edit((s) => setAt(s.components[id].settings as Record<string, unknown>, path, v))} />
        {callable && quotaRaised(scenario.components, id as CallableExternalId) && (
          <div className="field">
            <label htmlFor={`note-${id}`}>Why was the quota raised? (required)</label>
            <textarea id={`note-${id}`} value={c.note ?? ''} rows={2} aria-invalid={!c.note ? true : undefined} onChange={(e) => edit((s) => void (s.components[id].note = e.target.value))} />
          </div>
        )}
        {callEdges.length > 0 && (
          <div data-section="resilience">
            <h3>Edge resilience</h3>
            {callEdges.map((e) => (
              <details key={e.id} className="edge-res" open={callEdges.length <= 2 || e.id === edgeFocus} data-edge-res={e.id}>
                <summary>
                  {CARD_NAMES[e.from as ComponentId]} → {CARD_NAMES[e.to as ComponentId]}
                  {snap.edges[e.id] && snap.edges[e.id]!.rate > 0 ? ` · ${fmtCompact(snap.edges[e.id]!.rate)}/s${snap.edges[e.id]!.amplification > 1.05 ? ` ×${snap.edges[e.id]!.amplification.toFixed(1)}` : ''}` : ''}
                </summary>
                <SettingsForm
                  owner={id}
                  value={e.resilience as unknown as Record<string, unknown>}
                  onChange={(path, v) =>
                    edit((s) => {
                      const ed = s.edges.find((x) => x.id === e.id)!;
                      setAt(ed.resilience as unknown as Record<string, unknown>, path, v);
                    })
                  }
                />
              </details>
            ))}
          </div>
        )}
      </section>

      {!(masked && planned) && <LiveMetrics id={id} />}

      <section data-section="sparklines">
        <h3>Last 60 s</h3>
        {planned ? (
          <p className="muted">Start the simulation to see live charts.</p>
        ) : (
          <div className="sparks">
            <SparkBox label="In /s" values={hist.map((h) => h.inRps)} />
            <SparkBox label="Utilisation" values={hist.map((h) => h.util * 100)} unit="%" color={HEALTH_COLOR[m.health === 'off' ? 'idle' : m.health]} />
            <SparkBox label="p99 ms" values={hist.map((h) => h.p99)} color="#8E44AD" />
            <SparkBox label="Dropped /s" values={hist.map((h) => h.dropped)} color="#E24B4A" />
            {m.queueDepth !== undefined && <SparkBox label="Queue depth" values={hist.map((h) => h.queueDepth)} color="#8E44AD" />}
            <SparkBox label="Out /s" values={hist.map((h) => h.outRps)} color="#3B6D11" />
            {c.autoscale?.enabled && <SparkBox label="Nodes (autoscaler)" values={hist.map((h) => h.nodes)} color="#185FA5" />}
          </div>
        )}
      </section>

      {!(masked && planned) && <ResilienceLive id={id} />}
      {masked ? (
        <section data-section="formula">
          <h3>Formula with values</h3>
          <p className="muted">Hidden in challenge mode.</p>
        </section>
      ) : (
        <FormulaSection id={id} />
      )}
      <Explain id={id} />
      <FailureMenu id={id} />
      {c.autoscale && <AutoscalePanel id={id} />}

      {!(masked && planned) && (
      <section data-section="rejected">
        <h3>Rejected here</h3>
        {m.droppedRps > 0 || m.rejectedByReason.unserved > 0 ? (
          <ul className="plain">
            {REJECT_REASONS.filter((r) => m.rejectedByReason[r] > 0).map((r) => (
              <li key={r}>
                <span className="swatch" style={{ background: REASON_COLOR[r] }} /> {REASON_LABEL[r]}: {fmtCompact(m.rejectedByReason[r])}/s
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing rejected.</p>
        )}
        <p className="muted">
          p50 {fmtMs(m.p50)} · p99 {fmtMs(m.p99)} · nodes {m.nodes}
          {m.nodesRecommended && !masked ? ` · needs ${m.nodesRecommended} (${m.recommendedDriver ?? 'throughput'}, ${planned ? 'planned peak' : 'live load'})` : ''}
        </p>
        {(STORE_IDS as readonly string[]).includes(id) && <StorageChart s={scenario} id={id as StoreId} liveGB={m.storageGB} tS={snap.t} series={storageSeriesOf(id)} />}
      </section>
      )}
    </div>
  );
}

function LiveMetrics({ id }: { id: ComponentId }) {
  const masked = useUi((s) => s.challengeMode);
  const { snap } = useView();
  const scenario = useUi((s) => s.scenario);
  const m = snap.components[id];
  const pool = id === 'primaryDb' ? scenario.components.primaryDb.settings.poolSize : null;
  return (
    <section data-section="metrics">
      <h3>Live metrics</h3>
      <dl className="live-metrics">
        {liveMetricRows(id, m, pool, masked).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Queue, workers or waiting room switched on with nothing feeding them: explain and offer fixes. */
function NothingRouted({ id }: { id: ComponentId }) {
  const { snap } = useView();
  const scenario = useUi((s) => s.scenario);
  const edit = useUi((s) => s.edit);
  const select = useUi((s) => s.select);
  if (id !== 'queue' && id !== 'workers' && id !== 'waitingRoom') return null;
  const c = scenario.components[id];
  const m = snap.components[id];
  if (!c.enabled || m.inRps > 1e-9 || (m.queueDepth ?? 0) > 0) return null;
  const focusAppJobs = () => {
    select('app');
    setTimeout(() => {
      const label = [...document.querySelectorAll<HTMLLabelElement>('.drawer label')].find((l) => l.textContent?.startsWith('Jobs per request'));
      const el = label?.htmlFor ? document.getElementById(label.htmlFor) : null;
      el?.scrollIntoView({ block: 'center' });
      el?.focus();
    }, 50);
  };
  return (
    <div className="banner amber hint" data-testid="nothing-routed">
      {id === 'waitingRoom' ? (
        <>
          <p>Nothing reaches the waiting room: it admits logins, and the clients' login share is 0.</p>
          <button type="button" className="btn small" onClick={() => edit((s) => void (s.components.clients.settings.loginShare = 0.05))}>
            Set login share to 5%
          </button>
        </>
      ) : (
        <>
          <p>
            Nothing is routed to the {id === 'queue' ? 'queue' : 'workers'}: writes go straight to the primary and the app creates no async jobs
            {id === 'workers' && !scenario.components.queue.enabled ? ', and the queue is off' : ''}.
          </p>
          <div className="row">
            <button
              type="button"
              className="btn small"
              data-testid="route-writes"
              onClick={() =>
                edit((s) => {
                  s.components.queue.enabled = true;
                  s.components.workers.enabled = true;
                  s.components.app.settings.writesViaQueueShare = 1;
                })
              }
            >
              Send writes through the queue
            </button>
            <button type="button" className="btn small" onClick={focusAppJobs}>
              Add async jobs
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Live resilience state: thread-pool fill per dependency (bulkheads), shedding by priority, buckets. */
/**
 * The share of writes that go app → queue → workers → primary (acknowledged at enqueue); the rest
 * go app → primary directly. Lives on the app; the queue drawer shows the same value, linked.
 */
function WritesViaQueueField({ linked }: { linked: boolean }) {
  const share = useUi((s) => s.scenario.components.app.settings.writesViaQueueShare);
  const edit = useUi((s) => s.edit);
  const set = (v: number) => edit((s) => void (s.components.app.settings.writesViaQueueShare = Math.min(1, Math.max(0, v))));
  const pct = Math.round(share * 100);
  return (
    <div className="field wvq" data-testid="writes-via-queue">
      <NumberField
        label="Writes sent via the queue (%)"
        value={share}
        percent
        min={0}
        max={1}
        title="share of writes acknowledged at enqueue and written by workers"
        hint={`${pct}% of writes: app → queue → workers → primary (async, acknowledged at enqueue); ${100 - pct}%: app → primary (sync).${linked ? ' Linked to App services.' : ''} Jobs per write are extra follow-up work on top.`}
        onChange={(v) => v !== null && set(v)}
      />
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={pct}
        aria-label="Writes sent via the queue (%)"
        title="share of writes acknowledged at enqueue and written by workers"
        onChange={(e) => set(Number(e.target.value) / 100)}
      />
    </div>
  );
}

function ResilienceLive({ id }: { id: ComponentId }) {
  const { snap } = useView();
  const scenario = useUi((s) => s.scenario);
  const m = snap.components[id];
  // switched-off dependencies take no calls: leave them out of the pool bars
  const pools = m.poolFill ? Object.entries(m.poolFill).filter(([dep]) => scenario.components[dep as ComponentId]?.enabled) : [];
  const settings = scenario.components[id].settings as { bulkheads?: { enabled: boolean }; shedding?: { enabled: boolean } };
  const shed = settings.shedding?.enabled && m.offeredByPriority;
  if (pools.length === 0 && !shed && m.bucketFill === undefined) return null;
  return (
    <section data-section="resilience-live">
      <h3>Resilience now</h3>
      {pools.length > 0 && (
        <div className="pool-bars">
          <p className="muted">Thread pool by dependency {settings.bulkheads?.enabled ? '(bulkheads on: each gets its own share)' : '(shared pool)'}</p>
          {pools.map(([dep, v]) => (
            <div key={dep} className="prio">
              <div className="prio-head">
                <span>{CARD_NAMES[dep as ComponentId]}</span>
                <span className="num">{fmtPct(v)}</span>
              </div>
              <div className={`bar ${v >= 1 ? 'full' : ''}`} role="meter" aria-label={`Pool fill for ${CARD_NAMES[dep as ComponentId]}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
                <div style={{ width: `${Math.min(100, v * 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
      {shed && m.offeredByPriority && (
        <>
          <PriorityBar label="High priority (writes, logins)" served={m.servedByPriority?.high ?? m.offeredByPriority.high} offered={m.offeredByPriority.high} />
          <PriorityBar label="Low priority (reads)" served={m.servedByPriority?.low ?? m.offeredByPriority.low} offered={m.offeredByPriority.low} />
        </>
      )}
      {m.bucketFill !== undefined && (
        <p className="muted">
          {id === 'gateway' ? 'Global rate-limit bucket' : 'Provider quota bucket'}: {fmtPct(m.bucketFill)} full.
        </p>
      )}
    </section>
  );
}

function FormulaSection({ id }: { id: ComponentId }) {
  const scenario = useUi((s) => s.scenario);
  const { planned } = useView();
  const ids: FormulaId[] = [];
  if ((SCALABLE_IDS as readonly string[]).includes(id)) ids.push(`nodes.${id as ScalableId}`);
  if (id === 'cache') ids.push('cacheMemory');
  if (id === 'clients') ids.push('avgRps', 'peakRps', 'writesPeak', 'readsPeak');
  if (id === 'primaryDb') ids.push('storageTotalCopies');
  if (ids.length === 0) return null;
  return (
    <section data-section="formula">
      <h3>Formula with values</h3>
      <p className="muted">Planned peak{planned ? ', the same basis as "needs" above' : '. While running, "needs" above follows the live load'}.</p>
      {ids.map((fid) => {
        const r = evaluateFormula(fid, scenario);
        return (
          <div key={fid} className="formula">
            <code>{r.substituted}</code>
            {r.note && <p className="muted">{r.note}</p>}
          </div>
        );
      })}
    </section>
  );
}

const FAILURE_LABEL: Record<FailureKind, string> = {
  killNode: 'Kill a node',
  killZone: 'Kill a zone (⅓ of nodes)',
  slowDependency: 'Slow dependency (×10 latency, 20% errors)',
  cacheFlush: 'Flush the cache',
  retryStorm: 'Client retry storm (3 retries, no backoff)',
};

function failureKinds(id: ComponentId): FailureKind[] {
  if (id === 'clients') return ['retryStorm'];
  if (isExternal(id)) return id === 'edgeNetwork' ? [] : ['slowDependency'];
  const k: FailureKind[] = ['killNode', 'killZone'];
  if (id === 'cache' || id === 'cdn') k.push('cacheFlush');
  return k;
}

function FailureMenu({ id }: { id: ComponentId }) {
  const kinds = failureKinds(id);
  const inject = useUi((s) => s.inject);
  const schedule = useUi((s) => s.schedule);
  const restore = useUi((s) => s.restore);
  const edit = useUi((s) => s.edit);
  const allFailures = useUi((s) => s.scenario.failures);
  const failures = allFailures.filter((f) => f.componentId === id);
  const [kind, setKind] = useState<FailureKind>(kinds[0] ?? 'killNode');
  const [when, setWhen] = useState<'now' | 'at'>('now');
  const [atS, setAtS] = useState<number>(60);
  const [dur, setDur] = useState<number | null>(300);
  if (kinds.length === 0) return null;
  return (
    <section data-section="failures">
      <h3>Failure injection</h3>
      <div className="settings-grid">
        <Select<FailureKind> label="Failure" value={kind} options={kinds.map((k) => [k, FAILURE_LABEL[k]] as [FailureKind, string])} onChange={setKind} />
        <Select<'now' | 'at'> label="When" value={when} options={[['now', 'Now'], ['at', 'At a simulated time']]} onChange={setWhen} />
        {when === 'at' && <NumberField label="At (seconds from start)" value={atS} min={0} onChange={(v) => setAtS(v ?? 0)} />}
        <NumberField label="Duration (s, blank = until restored)" value={dur} nullable min={1} onChange={setDur} />
      </div>
      <div className="row">
        <button type="button" className="btn danger" onClick={() => (when === 'now' ? inject(id, kind, dur) : schedule({ atS, componentId: id, kind, durationS: dur }))}>
          {when === 'now' ? 'Inject now' : 'Schedule'}
        </button>
        <button type="button" className="btn" onClick={() => restore(id)}>
          Restore
        </button>
      </div>
      {failures.length > 0 && (
        <ul className="plain failures">
          {failures.map((f) => (
            <li key={f.id}>
              {FAILURE_LABEL[f.kind]} at {Math.round(f.atS)} s{f.durationS ? ` for ${f.durationS} s` : ''}
              {f.manual ? ' (manual)' : ''}{' '}
              <button type="button" className="btn small" aria-label={`Remove ${FAILURE_LABEL[f.kind]} at ${Math.round(f.atS)} s`} onClick={() => edit((s) => void (s.failures = s.failures.filter((x) => x.id !== f.id)))}>
                remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AutoscalePanel({ id }: { id: ComponentId }) {
  const a = useUi((s) => s.scenario.components[id].autoscale)!;
  const edit = useUi((s) => s.edit);
  const { snap } = useView();
  const m = snap.components[id];
  return (
    <section data-section="autoscale">
      <h3>Autoscaling</h3>
      <SettingsForm owner={id} value={a as unknown as Record<string, unknown>} onChange={(path, v) => edit((s) => setAt(s.components[id].autoscale as unknown as Record<string, unknown>, path, v))} />
      {a.enabled && (
        <p className="muted">
          Now {m.nodes} nodes{m.nodesPending ? `, ${m.nodesPending} pending` : ''}
          {m.badges.includes('flapping') ? ' · flapping: turn dampening on' : ''}.
        </p>
      )}
    </section>
  );
}
