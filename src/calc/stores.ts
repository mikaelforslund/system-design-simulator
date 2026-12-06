// Per-store storage on an AVERAGE basis (spec: storage uses the average write rate), for the
// storage chart's static storageAt overlay and for primary sizing. Each store has its own retention.
import type { Retention, Scenario } from '../model/types';
import { retentionDays } from '../model/units';
import { computeStaticLoads, type StaticLoads } from './loads';
import { storeRetention } from './storage';

export const STORE_IDS = ['primaryDb', 'objectStore', 'auditLog', 'analytics'] as const;
export type StoreId = (typeof STORE_IDS)[number];

/** Average-basis loads (m = 1). */
export function avgLoads(s: Scenario): StaticLoads {
  return computeStaticLoads(s, { m: 1 });
}

/** KB kept on the primary per write: blobs routed to an ENABLED object store leave metadata only. */
export function primaryBytesPerWriteKB(s: Scenario): number {
  const a = s.components.app.settings;
  if (a.blobShare > 0 && s.components.objectStore.enabled && s.components.app.enabled) {
    return (1 - a.blobShare) * s.inputs.writeKB + a.blobShare * a.metadataKB;
  }
  return s.inputs.writeKB;
}

export function storeRetentionOf(s: Scenario, id: StoreId): Retention {
  const c = s.components;
  switch (id) {
    case 'primaryDb':
      return storeRetention(s.inputs, c.primaryDb.settings.retention);
    case 'objectStore':
      return storeRetention(s.inputs, c.objectStore.settings.retention);
    case 'auditLog':
      return c.auditLog.settings.retention;
    case 'analytics':
      return c.analytics.settings.retention;
  }
}

/** Copies kept by a store: the primary uses the global copies; managed stores keep 1. */
export function storeCopies(s: Scenario, id: StoreId): number {
  return id === 'primaryDb' ? s.inputs.copies : 1;
}

/**
 * Bytes written per second (avg) to a store, one copy. Respects holds (holdConfirmShare), store-mode
 * absorption and blob routing; a disabled store stores nothing.
 */
export function storeBytesPerSecAvg(s: Scenario, id: StoreId, loads: StaticLoads = avgLoads(s)): number {
  const c = s.components;
  if (!c[id].enabled) return 0;
  switch (id) {
    case 'primaryDb':
      return loads.primaryWrites * primaryBytesPerWriteKB(s) * 1000;
    case 'objectStore':
      return loads.components.objectStore.writes * s.inputs.writeKB * 1000;
    case 'auditLog':
      return loads.components.auditLog.offered * c.auditLog.settings.entryKB * 1000;
    case 'analytics':
      return loads.components.analytics.offered * c.analytics.settings.eventKB * 1000;
  }
}

/**
 * storageAt for one store: bytes/s × dayS × min(tDays, retention days) × copies. `dayS` defaults to
 * the napkin seconds per day; the engine's simulated day is 86,400 s.
 */
export function storeAtB(
  s: Scenario,
  id: StoreId,
  tDays: number,
  opts: { dayS?: number; copies?: number; loads?: StaticLoads } = {},
): number {
  const dayS = opts.dayS ?? s.inputs.secondsPerDay;
  const copies = opts.copies ?? storeCopies(s, id);
  const days = Math.min(Math.max(0, tDays), retentionDays(storeRetentionOf(s, id)));
  return storeBytesPerSecAvg(s, id, opts.loads) * dayS * days * copies;
}

/** Steady-state bytes once retention is reached. */
export function storeTotalB(s: Scenario, id: StoreId, opts: { copies?: number; dayS?: number } = {}): number {
  return storeAtB(s, id, Infinity, opts);
}
