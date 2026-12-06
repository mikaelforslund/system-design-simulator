// Storage over the retention period (DESIGN §3, amendment B5). Bytes, decimal units.
// Storage uses the AVERAGE write rate; sizing uses the peak.
import type { GlobalInputs, Retention } from '../model/types';
import { retentionDays } from '../model/units';
import { throughput } from './throughput';

/** Bytes written per day by one copy: writesAvg × secondsPerDay × writeKB × 1000. */
export function storagePerDayB(i: GlobalInputs): number {
  return throughput(i).writesAvg * i.secondsPerDay * i.writeKB * 1000;
}

/** Steady-state bytes over the retention window. One copy unless `copies` is given. */
export function storageTotalB(i: GlobalInputs, copies = 1, retention: Retention = i.retention): number {
  return storagePerDayB(i) * retentionDays(retention) * copies;
}

/**
 * Bytes stored after `tDays` simulated days: grows linearly, then flat once retention is reached.
 * storageAt(t) = writesAvg × secondsPerDay × min(tDays, retentionDays) × writeKB × 1000 × copies.
 * Retention 0 stores nothing.
 */
export function storageAtB(
  i: GlobalInputs,
  tDays: number,
  copies = i.copies,
  retention: Retention = i.retention,
): number {
  const capDays = retentionDays(retention);
  return storagePerDayB(i) * Math.min(Math.max(0, tDays), capDays) * copies;
}

/** The effective retention for a store: its own override, else the global input. */
export function storeRetention(i: GlobalInputs, own: Retention | null | undefined): Retention {
  return own ?? i.retention;
}
