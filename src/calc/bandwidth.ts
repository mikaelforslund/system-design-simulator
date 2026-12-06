// Bandwidth at peak (DESIGN §3). KB = 1000 B, Mbps = 1e6 bit/s.
import type { GlobalInputs } from '../model/types';
import { throughput } from './throughput';

/** Mbps for a request rate carrying `kb` kilobytes each: rate × KB × 8 ÷ 1000. */
export function mbps(ratePerSec: number, kb: number): number {
  return (ratePerSec * kb * 8) / 1000;
}

export function egressMbps(i: GlobalInputs): number {
  return mbps(throughput(i).readsPeak, i.readKB);
}

export function ingressMbps(i: GlobalInputs): number {
  return mbps(throughput(i).writesPeak, i.writeKB);
}
