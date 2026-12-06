// Generic, typed settings editor: renders a card's settings object field by field (numbers,
// switches, enums, retention with a unit switch, per-target call maps, nested groups).
import type { ReactNode } from 'react';
import { CALLABLE_EXTERNALS, type ComponentId } from '../../model/ids';
import { humanize } from '../format';
import { NumberField, Select, Toggle } from '../common/NumberField';
import { CARD_NAMES } from '../../content/names';
import { useUi } from '../../store/uiStore';

type Obj = Record<string, unknown>;

const ENUMS: Record<string, Array<[string, string]>> = {
  origin: [['app', 'App services'], ['objectStore', 'Object store']],
  storageClass: [['standard', 'Standard'], ['infrequent', 'Infrequent access']],
  unit: [['years', 'years'], ['days', 'days'], ['hours', 'hours']],
};
const MODE_ENUMS: Partial<Record<ComponentId, Array<[string, string]>>> = {
  cache: [['cacheAside', 'Cache-aside'], ['store', 'Store (no DB behind)']],
  partnerApis: [['batch', 'Batch'], ['realtime', 'Real-time']],
};

/** Fields shown as percentages (stored as 0..1 shares). */
const PERCENT = /(Share$|^errorRate$|^wafBlockRate$|^thresholdUtil$|^errorThreshold$|^targetUtil$|^outAbove$|^inBelow$|^deliveryRate$|^samplingRate$|[hH]itRate$)/;
const INTEGER = /(nodes|partitions|maxSize|maxQueue|max$|min$|minCalls|count|threadsPerNode|poolSize|items$)/;
const NULLABLE = new Set(['items', 'itemKB', 'perUserLimitPerMin', 'globalLimitRps', 'globalBurst', 'targetUtil', 'timeoutMs', 'retention']);
const CALL_MAPS: Record<string, readonly string[]> = {
  syncCalls: CALLABLE_EXTERNALS,
  callsPerJob: CALLABLE_EXTERNALS,
  callsPerRealtime: CALLABLE_EXTERNALS,
};

const CALL_UNIT: Record<string, string> = {
  syncCalls: 'Share of requests calling',
  callsPerJob: 'Share of jobs calling',
  callsPerRealtime: 'Share of realtime messages calling',
};

/** Labels that say more than the field name. */
export const FIELD_LABELS: Record<string, string> = {
  writesViaQueueShare: 'Writes sent via the queue (%)',
  eventsPerRequest: 'Events to analytics/search per request',
  indexWriteShare: 'Index updates per write (%)',
  indexUpdatesPerMsg: 'Index updates per message',
  primaryReadShare: 'Reads served by primary (%)',
  primaryWriteShare: 'Messages that write to primary (%)',
  primaryWritesPerJob: 'Primary writes per job',
  jobsPerRequest: 'Jobs per request (extra async work)',
  jobsPerWrite: 'Jobs per write (extra follow-up work)',
  blobShare: 'Writes stored in the object store (%)',
  syncCalls: 'External calls per request (%)',
  callsPerJob: 'External calls per job (%)',
  callsPerRealtime: 'External calls per realtime message (%)',
  metadataKB: 'Primary metadata per object-store write (KB)',
  origin: 'Origin for CDN misses',
};

export const FIELD_HINTS: Record<string, string> = {
  writesViaQueueShare: 'Share of writes acknowledged at enqueue and written by workers.',
  eventsPerRequest: 'Analytics events per served request, reads included.',
  indexWriteShare: 'Share of writes that send a synchronous search-index update from App services to Analytics, search. Follow-up work like audit: if analytics is off it is unserved only on that card.',
  indexUpdatesPerMsg: 'Events each drained message (writes, jobs, realtime) sends to Analytics, search, for async indexing. With workers off they pass through at the arrival rate.',
  primaryReadShare: 'Consistent / read-your-writes reads that must not go to a lagging replica. The rest of the cache misses go to the replicas; with replicas off, all reads reach the primary.',
  primaryWriteShare: 'Share of the queued writes the workers write to the primary; the rest are processed without a primary write (e.g. only external calls or other stores).',
  primaryWritesPerJob: 'Primary writes per async job message (jobs per request / per write). Default 0.',
  jobsPerRequest: 'Extra follow-up messages per request (e.g. send an email), handled by workers. Not the write itself.',
  jobsPerWrite: 'Extra follow-up messages per write (e.g. notify followers), handled by workers. The write itself is "Writes sent via the queue".',
  syncCalls: 'How often each served request calls each external service, synchronously from App services: 0–100% (100% = every request calls it once, 15% = about one request in seven; above 100% = several calls per request). Each service gets requests/s × its %, against its own limit.',
  callsPerJob: 'How often each queued job calls each external service: 0–100% (100% = every job calls it once, 5% = one job in twenty; above 100% = several calls per job, e.g. 200%). Each service gets jobs/s × its %, against its own limit, so different services can carry different loads. Turn on Bulkheads to give each service its own thread pool.',
  callsPerRealtime: 'How often each realtime message calls each external service: 0–100% (100% = every message calls it once; above 100% = several calls). Each service gets messages/s × its %.',
  blobShare: 'Share of each write whose payload is stored as a blob in the object store (the Object store card must be on). Reads of those files come from the object store via the CDN: set the CDN origin to Object store.',
  metadataKB: 'While the object store is on, the primary keeps only this much metadata per write for the blobs, not the full payload.',
  origin: 'Where cacheable reads that miss the CDN go: App services (cache → replicas → primary) or the Object store.',
  capacityPerNode: 'Enter the maximum a node can do, not the safe value: target utilisation is applied for you.',
  cpuMsPerRequest: 'Linked to capacity per node: capacity = 1000 ÷ CPU ms.',
  processingMs: 'Linked to capacity per node: capacity = 1000 × batch ÷ processing ms.',
  limitPerSec: 'The provider limit. Raising it above the baseline needs a note explaining why.',
  admitRate: 'Keep it under the weakest downstream limit (identity, payments…).',
  hotRowFactor: 'How much a contended row slows writes: effective write capacity ÷ this factor.',
  maxSize: 'Beyond this, new messages are rejected (503 backpressure) and producers are throttled.',
  retentionH: 'Messages older than this expire (counted as timed out).',
  thresholdUtil: 'Shedding starts above this utilisation; low priority (reads) goes first.',
  timeoutMs: 'Calls slower than this fail as 504 against the caller. Blank = no timeout.',
};

export interface SettingsFormProps {
  owner: ComponentId;
  value: Obj;
  onChange(path: string[], v: unknown): void;
  /** hide these top-level keys */
  hide?: string[];
}

export function SettingsForm({ owner, value, onChange, hide = [] }: SettingsFormProps) {
  return <div className="settings-grid">{renderObject(owner, value, [], onChange, hide)}</div>;
}

function renderObject(owner: ComponentId, obj: Obj, path: string[], onChange: SettingsFormProps['onChange'], hide: string[]): ReactNode[] {
  const out: ReactNode[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (path.length === 0 && hide.includes(k)) continue;
    const p = [...path, k];
    out.push(renderField(owner, k, v, p, onChange));
  }
  return out;
}

function isRetention(v: unknown): v is { value: number; unit: string } {
  return typeof v === 'object' && v !== null && 'value' in v && 'unit' in v && Object.keys(v).length === 2;
}

function renderField(owner: ComponentId, k: string, v: unknown, p: string[], onChange: SettingsFormProps['onChange']): ReactNode {
  const key = p.join('.');
  const label = FIELD_LABELS[k] ?? humanize(k);
  const hint = FIELD_HINTS[k];
  if (k in CALL_MAPS && typeof v === 'object' && v !== null) {
    const map = v as Record<string, number>;
    return (
      <fieldset key={key} className="group">
        <legend>{label}</legend>
        {hint && <p className="field-hint">{hint}</p>}
        {CALL_MAPS[k]!.map((t) => (
          <div key={t} className="call-field">
          <NumberField
            label={CARD_NAMES[t as ComponentId]}
            value={map[t] ?? 0}
            min={0}
            percent
            title={`${CALL_UNIT[k] ?? 'Calls'} to ${CARD_NAMES[t as ComponentId]}: 0–100% (100% = one call each; 5% = one in twenty; above 100% = several calls, e.g. 200% = two).`}
            onChange={(n) => {
              const next = { ...map };
              if (!n) delete next[t];
              else next[t] = n;
              onChange(p, next);
            }}
          />
          <ServiceOffNote id={t as ComponentId} />
          </div>
        ))}
      </fieldset>
    );
  }
  if (isRetention(v) || (k === 'retention' && v === null)) {
    const r = v as { value: number; unit: string } | null;
    return (
      <fieldset key={key} className="group inline">
        <legend>{label}</legend>
        {r === null ? (
          <button type="button" className="btn small" onClick={() => onChange(p, { value: 5, unit: 'years' })}>
            Using the global retention · override
          </button>
        ) : (
          <>
            <NumberField label="Value" value={r.value} min={0} onChange={(n) => onChange(p, { ...r, value: n ?? 0 })} />
            <Select label="Unit" value={r.unit} options={ENUMS.unit!} onChange={(u) => onChange(p, { ...r, unit: u })} />
            {k === 'retention' && (owner === 'primaryDb' || owner === 'objectStore') && (
              <button type="button" className="btn small" onClick={() => onChange(p, null)}>
                Use global
              </button>
            )}
          </>
        )}
      </fieldset>
    );
  }
  if (typeof v === 'boolean') return <Toggle key={key} label={label} checked={v} onChange={(b) => onChange(p, b)} {...(hint ? { title: hint } : {})} />;
  if (typeof v === 'string') {
    const opts = k === 'mode' ? MODE_ENUMS[owner] : ENUMS[k];
    if (opts) return <Select key={key} label={label} value={v} options={opts} onChange={(s) => onChange(p, s)} />;
    return (
      <div key={key} className="field">
        <label>{label}</label>
        <input type="text" value={v} onChange={(e) => onChange(p, e.target.value)} />
      </div>
    );
  }
  if (typeof v === 'number' || (v === null && NULLABLE.has(k))) {
    return (
      <NumberField
        key={key}
        label={label}
        value={v as number | null}
        min={0}
        percent={PERCENT.test(k)}
        integer={INTEGER.test(k)}
        nullable={NULLABLE.has(k)}
        {...(hint ? { title: hint } : {})}
        onChange={(n) => onChange(p, n)}
      />
    );
  }
  if (typeof v === 'object' && v !== null) {
    return (
      <fieldset key={key} className="group">
        <legend>{label}</legend>
        {renderObject(owner, v as Obj, p, onChange, [])}
      </fieldset>
    );
  }
  return null;
}

/** Immutable-style set at a path inside a draft object (the store clones before editing). */
export function setAt(obj: Obj, path: string[], v: unknown): void {
  let o: Obj = obj;
  for (let i = 0; i < path.length - 1; i++) o = o[path[i]!] as Obj;
  o[path[path.length - 1]!] = v;
}

/** Next to a call field: the service is switched off, so its calls go unserved; one click turns it on. */
function ServiceOffNote({ id }: { id: ComponentId }) {
  const on = useUi((s) => s.scenario.components[id].enabled);
  const edit = useUi((s) => s.edit);
  if (on) return null;
  return (
    <p className="field-hint off-note" data-testid={`off-note-${id}`}>
      (off — calls go unserved){' '}
      <button type="button" className="link" onClick={() => edit((s) => void (s.components[id].enabled = true))}>
        turn on
      </button>
    </p>
  );
}
