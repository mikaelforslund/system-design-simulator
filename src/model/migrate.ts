// Import path: envelope → migrate to the current schema version → fill gaps from defaults → zod check.
import { defaultEdges, defaultResilience, defaultScenario, syncLinkedCapacity } from './defaults';
import { validateScenario, type ValidationResult } from './schema';
import type { Scenario } from './types';

export const CURRENT_SCHEMA_VERSION = 2 as const;

export interface ExportFile {
  schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  scenario: Scenario;
}

export function toExportFile(scenario: Scenario): ExportFile {
  return { schemaVersion: CURRENT_SCHEMA_VERSION, scenario };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Fill keys missing from `value` with those of `base`, recursively for plain objects. Arrays and
 * scalars in `value` win as-is. Keys present only in `value` are kept (zod strips unknown ones).
 */
export function fillDefaults(base: unknown, value: unknown): unknown {
  if (value === undefined) return structuredClone(base);
  if (!isPlainObject(base) || !isPlainObject(value)) return value;
  const out: Record<string, unknown> = { ...value };
  for (const [k, b] of Object.entries(base)) {
    out[k] = fillDefaults(b, value[k]);
  }
  return out;
}

/**
 * Arrays are not merged by fillDefaults, so edges are filled one by one: an edge whose id matches
 * a default edge gets that edge's missing fields (classes, resilience, retry, breaker...); an
 * unknown edge gets the default resilience for its target.
 */
function fillEdges(edges: unknown): unknown {
  if (!Array.isArray(edges)) return edges;
  const defaults = defaultEdges();
  const byId = new Map(defaults.map((e) => [e.id, e]));
  const present = new Set(edges.map((e: unknown) => (isPlainObject(e) ? String(e.id) : '')));
  const missing = defaults.filter((e) => !present.has(e.id)).map((e) => structuredClone(e));
  return [...edges.map((e: unknown) => {
    if (!isPlainObject(e)) return e;
    const base = byId.get(String(e.id));
    if (base) return fillDefaults(base, e);
    const to = typeof e.to === 'string' ? e.to : 'rejected';
    return fillDefaults({ classes: [], path: '', resilience: defaultResilience(to as never) }, e);
  }), ...missing];
}

type Migration = (s: Record<string, unknown>) => Record<string, unknown>;

/** Registered migrations keyed by the version they upgrade from. */
const MIGRATIONS: Record<number, Migration> = {
  // v1 → v2: queue.carriesWrites (all or nothing) became app.writesViaQueueShare (0–1).
  1: (s) => {
    const comps = isPlainObject(s.components) ? { ...s.components } : null;
    if (!comps) return s;
    const queue = isPlainObject(comps.queue) ? comps.queue : null;
    const qs = queue && isPlainObject(queue.settings) ? { ...queue.settings } : null;
    const carries = qs?.carriesWrites === true;
    if (qs && queue) {
      delete qs.carriesWrites;
      comps.queue = { ...queue, settings: qs };
    }
    const app = isPlainObject(comps.app) ? comps.app : {};
    const as = isPlainObject(app.settings) ? { ...app.settings } : {};
    if (as.writesViaQueueShare === undefined) as.writesViaQueueShare = carries ? 1 : 0;
    comps.app = { ...app, settings: as };
    return { ...s, components: comps };
  },
};

export function migrateRaw(raw: Record<string, unknown>, fromVersion: number): Record<string, unknown> {
  if (fromVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(`Scenario schema v${fromVersion} is newer than this app (v${CURRENT_SCHEMA_VERSION})`);
  }
  let s = raw;
  for (let v = fromVersion; v < CURRENT_SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`No migration from schema v${v}`);
    s = step(s);
  }
  return { ...s, schemaVersion: CURRENT_SCHEMA_VERSION };
}

/** Accepts an export envelope `{schemaVersion, scenario}` or a bare scenario object. */
export function migrate(input: unknown): ValidationResult {
  if (!isPlainObject(input)) return { ok: false, errors: ['(root): expected an object'] };
  const rawScenario = isPlainObject(input.scenario) ? input.scenario : input;
  const version =
    typeof rawScenario.schemaVersion === 'number'
      ? rawScenario.schemaVersion
      : typeof input.schemaVersion === 'number'
        ? input.schemaVersion
        : CURRENT_SCHEMA_VERSION;
  let upgraded: Record<string, unknown>;
  try {
    upgraded = migrateRaw(rawScenario, version);
  } catch (e) {
    return { ok: false, errors: [(e as Error).message] };
  }
  const filled = fillDefaults(defaultScenario(), upgraded) as Record<string, unknown>;
  filled.edges = fillEdges(filled.edges);
  const r = validateScenario(filled);
  if (r.ok) syncLinkedCapacity(r.scenario.components);
  return r;
}

export function importScenarioJson(text: string): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`invalid JSON: ${(e as Error).message}`] };
  }
  return migrate(parsed);
}

export function exportScenarioJson(scenario: Scenario): string {
  return JSON.stringify(toExportFile(scenario), null, 2);
}
