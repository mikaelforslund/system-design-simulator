// Rolling 60 s (simulated) history per card for the drawer sparklines. Kept outside React state;
// components read it when they re-render on a snapshot.
import type { SimSnapshot } from '../engine/types';
import { COMPONENT_IDS, type ComponentId } from '../model/ids';

export interface Sample {
  t: number;
  inRps: number;
  util: number;
  p99: number;
  dropped: number;
  queueDepth: number;
  outRps: number;
  nodes: number;
}

export const HISTORY_WINDOW_S = 60;
const hist = new Map<ComponentId, Sample[]>();
const headline: Array<{ t: number; success: number; throughput: number; p99: number }> = [];

export function recordSnapshot(s: SimSnapshot): void {
  for (const id of COMPONENT_IDS) {
    const m = s.components[id];
    let arr = hist.get(id);
    if (!arr) hist.set(id, (arr = []));
    const last = arr[arr.length - 1];
    if (last && s.t < last.t) arr.length = 0; // clock went back (stop / preset)
    arr.push({ t: s.t, inRps: m.inRps, util: m.demandUtil, p99: m.p99, dropped: m.droppedRps, queueDepth: m.queueDepth ?? 0, outRps: m.outRps, nodes: m.nodes });
    if (m.storageGB > 0 || storage.has(id)) recordStorage(id, s.t, m.storageGB);
    while (arr.length > 2 && arr[0]!.t < s.t - HISTORY_WINDOW_S) arr.shift();
  }
  const lh = headline[headline.length - 1];
  if (lh && s.t < lh.t) {
    headline.length = 0;
    peaks.p99 = 0;
    peaks.queue = 0;
  }
  if (s.t < nodeLastT || nodeSec.size === 0) {
    nodeSec.clear();
    nodeT0 = s.t;
    nodeLastT = s.t;
  }
  const dtN = s.t - nodeLastT;
  for (const id of COMPONENT_IDS) nodeSec.set(id, (nodeSec.get(id) ?? 0) + s.components[id].nodes * dtN);
  nodeLastT = s.t;
  peaks.p99 = Math.max(peaks.p99, s.intervalMax.p99);
  peaks.queue = Math.max(peaks.queue, s.components.queue.queueDepth ?? 0);
  headline.push({ t: s.t, success: s.headlineLive.successRate, throughput: s.headlineLive.throughputRps, p99: s.headlineLive.p99 });
  while (headline.length > 2 && headline[0]!.t < s.t - HISTORY_WINDOW_S) headline.shift();
}

/** Live storage series per store card for the whole run (sampled at most every 30 simulated s). */
const storage = new Map<ComponentId, Array<[number, number]>>();
const STORAGE_MAX_POINTS = 2000;
function recordStorage(id: ComponentId, t: number, gb: number): void {
  let arr = storage.get(id);
  if (!arr) storage.set(id, (arr = []));
  const last = arr[arr.length - 1];
  if (last && t < last[0]) arr.length = 0;
  else if (last && t - last[0] < 30) return;
  arr.push([t, gb]);
  if (arr.length > STORAGE_MAX_POINTS) arr.splice(0, arr.length, ...arr.filter((_, k) => k % 2 === 0));
}

export function storageSeriesOf(id: ComponentId): ReadonlyArray<readonly [number, number]> {
  return storage.get(id) ?? [];
}

/** Node-seconds per card over the run, for time-weighted provisioned nodes (cost lens). */
const nodeSec = new Map<ComponentId, number>();
let nodeT0 = 0;
let nodeLastT = 0;
export function avgNodesOfRun(): Partial<Record<ComponentId, number>> | undefined {
  const span = nodeLastT - nodeT0;
  if (span <= 0) return undefined;
  const out: Partial<Record<ComponentId, number>> = {};
  for (const [id, v] of nodeSec) out[id] = v / span;
  return out;
}

/** Run maxima for the compare-runs summary. */
const peaks = { p99: 0, queue: 0 };
export function runPeaks(): { peakP99Ms: number; peakQueue: number } {
  return { peakP99Ms: peaks.p99, peakQueue: peaks.queue };
}

export function historyOf(id: ComponentId): readonly Sample[] {
  return hist.get(id) ?? [];
}

export function clearHistory(): void {
  hist.clear();
  storage.clear();
  headline.length = 0;
  peaks.p99 = 0;
  peaks.queue = 0;
  nodeSec.clear();
  nodeT0 = 0;
  nodeLastT = 0;
}
