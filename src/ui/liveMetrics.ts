import { SATURATED_BY_TEXT } from '../content/names';
// Every live metric of the spec's card panel as label / value rows (drawer and metrics table).
import { CARD_NAMES } from '../content/names';
import type { ComponentMetrics } from '../engine/types';
import type { ComponentId } from '../model/ids';
import { fmtCompact, fmtMs, fmtPct } from './format';

const MEM_CARDS = new Set<ComponentId>(['app', 'queue', 'rtEdge', 'cache']);

/** Every live metric of the spec's card panel, as label / value rows. */
export function liveMetricRows(id: ComponentId, m: ComponentMetrics, poolSize: number | null, masked = false): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ['In / out', `${fmtCompact(m.inRps)}/s in · ${fmtCompact(m.outRps)}/s out`],
    ['Served', `${fmtCompact(m.servedRps)}/s`],
  ];
  if (m.readRps > 0 || m.writeRps > 0) rows.push(['Reads / writes', `${fmtCompact(m.readRps)}/s reads · ${fmtCompact(m.writeRps)}/s writes`]);
  if (m.mbpsIn > 0 || m.mbpsOut > 0) rows.push(['Bandwidth', `${fmtMbps(m.mbpsIn)} in · ${fmtMbps(m.mbpsOut)} out`]);
  rows.push(['Utilisation', `${fmtPct(m.util)} served · ${fmtPct(m.demandUtil)} demand${m.saturatedBy ? ` (limited by ${SATURATED_BY_TEXT[m.saturatedBy] ?? m.saturatedBy})` : ''}`]);
  if (MEM_CARDS.has(id) || m.memCapGB > 0) rows.push(['Memory', m.memCapGB > 0 ? `${fmtGBv(m.memGB)} of ${fmtGBv(m.memCapGB)}` : `${fmtGBv(m.memGB)} in use`]);
  if (m.queueDepth !== undefined) rows.push(['Queue', `${fmtCompact(m.queueDepth)} deep · oldest ${fmtMs((m.oldestAgeS ?? 0) * 1000)}`]);
  if (m.fillPct !== undefined) rows.push(['Queue fill', fmtPct(m.fillPct)]);
  if (m.waitS !== undefined) rows.push(['Wait', fmtMs(m.waitS * 1000)]);
  if (m.hitRate !== undefined) rows.push(['Hit rate', m.memFit !== undefined && m.memFit < 1 ? `${fmtPct(m.hitRate)} effective (${fmtPct(m.baseHitRate ?? 0)} × ${fmtPct(m.memFit)} of the hot set in memory)` : fmtPct(m.hitRate)]);
  if (m.memNeededGB !== undefined) rows.push(['Hot set memory', `${fmtGBv(m.memCapGB)} of ${fmtGBv(m.memNeededGB)} needed${m.memNeededGB > m.memCapGB ? ' — does not fit' : ''}`]);
  if (m.connections !== undefined) rows.push([id === 'primaryDb' ? 'DB pool connections' : 'Connections', id === 'primaryDb' && poolSize ? `${fmtCompact(m.connections)} of ${fmtCompact(poolSize * m.nodes)} (${fmtPct(m.connections / Math.max(1, poolSize * m.nodes))})` : fmtCompact(m.connections)]);
  if (m.poolFill) for (const [k, v] of Object.entries(m.poolFill)) if (v > 0) rows.push([`Pool → ${CARD_NAMES[k as ComponentId]}`, fmtPct(v)]);
  if (m.analyticsBySource && m.inRps > 0) {
    const a = m.analyticsBySource;
    rows.push(['In by source', `requests ${fmtCompact(a.requests)}/s · index on write ${fmtCompact(a.indexWrites)}/s · workers ${fmtCompact(a.workers)}/s`]);
  }
  if (m.storageGB > 0) rows.push(['Stored (× copies)', fmtGBv(m.storageGB)]);
  rows.push(['Latency', `p50 ${fmtMs(m.p50)} · p99 ${fmtMs(m.p99)}`]);
  rows.push(['Nodes', `${m.nodes}${m.nodesPending ? ` (+${m.nodesPending} starting)` : ''}${m.nodesRecommended && !masked ? ` · needs ${m.nodesRecommended}` : ''}`]);
  return rows;
}

const fmtMbps = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} Gbps` : `${v.toFixed(v >= 10 ? 0 : 2)} Mbps`);
const fmtGBv = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} TB` : v >= 1 ? `${v.toFixed(1)} GB` : `${(v * 1000).toFixed(0)} MB`);

