// Throughput formulas (spec "Calculations → Throughput", DESIGN §3). Pure functions.
import type { GlobalInputs } from '../model/types';

export function avgRps(i: GlobalInputs): number {
  return (i.dau * i.reqPerUser) / i.secondsPerDay;
}

export function peakRps(i: GlobalInputs): number {
  return avgRps(i) * i.peakFactor * i.burstFactor;
}

export interface RWSplit {
  writes: number;
  reads: number;
}

/** writes = total ÷ (R + 1); reads = total − writes */
export function splitRW(total: number, readWriteRatio: number): RWSplit {
  const writes = total / (readWriteRatio + 1);
  return { writes, reads: total - writes };
}

export interface Throughput {
  avg: number;
  peak: number;
  writesAvg: number;
  readsAvg: number;
  writesPeak: number;
  readsPeak: number;
}

export function throughput(i: GlobalInputs): Throughput {
  const avg = avgRps(i);
  const peak = peakRps(i);
  const a = splitRW(avg, i.readWriteRatio);
  const p = splitRW(peak, i.readWriteRatio);
  return { avg, peak, writesAvg: a.writes, readsAvg: a.reads, writesPeak: p.writes, readsPeak: p.reads };
}
