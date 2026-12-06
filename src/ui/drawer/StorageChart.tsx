// Storage chart for a store card (hand-drawn SVG): planned storage over time on the average basis
// (grows until the retention period, then flat), with the live value marked.
import { storeAtB, storeRetentionOf, type StoreId } from '../../calc/stores';
import type { Scenario } from '../../model/types';
import { retentionDays } from '../../model/units';
import { fmtGB } from '../format';

export function StorageChart({ s, id, liveGB, tS, series = [] }: { s: Scenario; id: StoreId; liveGB: number; tS: number; series?: ReadonlyArray<readonly [number, number]> }) {
  const retD = retentionDays(storeRetentionOf(s, id));
  const spanD = Math.max(1 / 24, Math.min(retD > 0 ? retD * 1.25 : 1, 365 * 10));
  const N = 60;
  const pts: Array<[number, number]> = [];
  for (let k = 0; k <= N; k++) {
    const d = (k / N) * spanD;
    pts.push([d, storeAtB(s, id, d, { dayS: 86400 }) / 1e9]);
  }
  const maxGB = Math.max(1e-9, ...pts.map((p) => p[1]), liveGB, ...series.map((p) => p[1]));
  const W = 300;
  const H = 90;
  const x = (d: number) => 30 + (d / spanD) * (W - 40);
  const y = (gb: number) => H - 14 - (gb / maxGB) * (H - 24);
  const liveD = tS / 86400;
  const span = spanD >= 365 ? `${(spanD / 365).toFixed(1)} years` : spanD >= 1 ? `${spanD.toFixed(0)} days` : `${(spanD * 24).toFixed(0)} h`;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Storage over ${span}: reaches ${fmtGB(pts[N]![1])} at retention; now ${fmtGB(liveGB)}`}>
        <line x1={30} x2={W - 10} y1={H - 14} y2={H - 14} stroke="#8a8a8a" strokeWidth={0.75} />
        <line x1={30} x2={30} y1={8} y2={H - 14} stroke="#8a8a8a" strokeWidth={0.75} />
        <polyline points={pts.map(([d, g]) => `${x(d).toFixed(1)},${y(g).toFixed(1)}`).join(' ')} fill="none" stroke="#3B6D11" strokeWidth={1.5} />
        {retD > 0 && retD <= spanD && <line x1={x(retD)} x2={x(retD)} y1={8} y2={H - 14} stroke="#8a8a8a" strokeDasharray="3 3" />}
        {series.length > 1 && (
          <polyline
            points={series.filter(([t]) => t / 86400 <= spanD).map(([t, g]) => `${x(t / 86400).toFixed(1)},${y(g).toFixed(1)}`).join(' ')}
            fill="none"
            stroke="#E8A21A"
            strokeWidth={2}
          />
        )}
        {liveD <= spanD && liveGB > 0 && <circle cx={x(liveD)} cy={y(liveGB)} r={3.5} fill="#E8A21A" />}
        <text x={2} y={14} className="chart-label">{fmtGB(maxGB)}</text>
        <text x={30} y={H - 2} className="chart-label">0</text>
        <text x={W - 10} y={H - 2} textAnchor="end" className="chart-label">{span}</text>
      </svg>
      <figcaption>
        Planned (green, avg basis, × copies): flat at {fmtGB(pts[N]![1])} once retention is reached. Live (orange, × copies): {fmtGB(liveGB)} now.
      </figcaption>
    </figure>
  );
}
