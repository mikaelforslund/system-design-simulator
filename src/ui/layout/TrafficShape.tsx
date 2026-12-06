// Traffic shape picker with a mini preview, and the custom-curve editor: drag points on the chart
// or edit them in a keyboard-friendly points table (R16).
import { useRef, useState } from 'react';
import { compileShape, DAY_S } from '../../engine/traffic';
import type { Scenario, ShapeKind } from '../../model/types';
import { useUi } from '../../store/uiStore';
import { NumberField, Select } from '../common/NumberField';
import { fmtClock } from '../format';

const SHAPES: Array<[ShapeKind, string]> = [
  ['flat', 'Flat (average)'],
  ['daily', 'Daily curve'],
  ['spike', 'Spike'],
  ['ramp', 'Ramp'],
  ['custom', 'Custom curve'],
];

function previewSpan(s: Scenario): number {
  const tr = s.traffic;
  if (tr.shape === 'daily') return DAY_S;
  if (tr.shape === 'spike') return Math.max(1800, Math.min(DAY_S, (tr.spike.repeatEveryS ?? 0) * 3 || tr.spike.atS - tr.startTimeS + tr.spike.decayS * 1.5));
  if (tr.shape === 'ramp') return Math.max(600, tr.ramp.startAtS - tr.startTimeS + tr.ramp.durationS * 1.3);
  if (tr.shape === 'custom') {
    const last = tr.custom.points[tr.custom.points.length - 1]?.[0] ?? 3600;
    return Math.max(60, (tr.custom.repeatEveryS ?? last) * (tr.custom.repeatEveryS ? 3 : 1));
  }
  return 3600;
}

export function ShapePreview({ s }: { s: Scenario }) {
  const fn = compileShape(s);
  const span = previewSpan(s);
  const N = 120;
  const P = s.inputs.peakFactor * s.inputs.burstFactor;
  const vals = Array.from({ length: N + 1 }, (_, k) => fn((k / N) * span));
  const hi = Math.max(P, ...vals, 1);
  const W = 240;
  const H = 54;
  const pts = vals.map((v, k) => `${((k / N) * W).toFixed(1)},${(H - 4 - (v / hi) * (H - 10)).toFixed(1)}`).join(' ');
  const avgY = H - 4 - (1 / hi) * (H - 10);
  const startClock = fmtClock(s.traffic.startTimeS, 0).time.slice(0, 5);
  const endClock = fmtClock(s.traffic.startTimeS, span).time.slice(0, 5);
  return (
    <svg viewBox={`0 0 ${W} ${H + 10}`} width="100%" role="img" aria-label={`Traffic ${s.traffic.shape}: peaks at ${Math.max(...vals).toFixed(1)}× average over ${Math.round(span / 60)} minutes`}>
      <line x1={0} x2={W} y1={avgY} y2={avgY} stroke="#cfcfcf" strokeDasharray="3 3" />
      <polyline points={pts} fill="none" stroke="#378ADD" strokeWidth={1.6} />
      <text x={0} y={H + 9} className="chart-label">{startClock}</text>
      <text x={W} y={H + 9} textAnchor="end" className="chart-label">{endClock}</text>
      <text x={W} y={avgY - 2} textAnchor="end" className="chart-label">avg</text>
    </svg>
  );
}

const hhmm = (s: number) => fmtClock(0, s).time.slice(0, 5);

export function TrafficShape() {
  const s = useUi((st) => st.scenario);
  const edit = useUi((st) => st.edit);
  const tr = s.traffic;
  return (
    <fieldset className="group">
      <legend>Traffic shape</legend>
      <Select label="Shape" value={tr.shape} options={SHAPES} onChange={(v) => edit((x) => void (x.traffic.shape = v))} />
      <ShapePreview s={s} />
      <NumberField
        label={`Start time (s of day, ${hhmm(tr.startTimeS)})`}
        value={tr.startTimeS}
        min={0}
        max={DAY_S}
        onChange={(v) => edit((x) => void (x.traffic.startTimeS = v ?? 0))}
      />
      {tr.shape === 'daily' && (
        <div className="settings-grid">
          <NumberField label="Trough (× avg)" value={tr.daily.troughX} min={0} max={1} onChange={(v) => edit((x) => void (x.traffic.daily.troughX = v ?? 0.3))} />
          <NumberField label="Trough hour" value={tr.daily.troughHour} min={0} max={23} onChange={(v) => edit((x) => void (x.traffic.daily.troughHour = v ?? 4))} />
          <NumberField label="Peak hour" value={tr.daily.peakHour} min={0} max={23} onChange={(v) => edit((x) => void (x.traffic.daily.peakHour = v ?? 20))} />
        </div>
      )}
      {tr.shape === 'spike' && (
        <div className="settings-grid">
          <NumberField label={`Spike at (s of day, ${hhmm(tr.spike.atS)})`} value={tr.spike.atS} min={0} onChange={(v) => edit((x) => void (x.traffic.spike.atS = v ?? 0))} />
          <NumberField label="Ramp (s)" value={tr.spike.rampS} min={0} onChange={(v) => edit((x) => void (x.traffic.spike.rampS = v ?? 30))} />
          <NumberField label="Decay (s)" value={tr.spike.decayS} min={1} onChange={(v) => edit((x) => void (x.traffic.spike.decayS = v ?? 3600))} />
          <NumberField label="Repeat every (s)" value={tr.spike.repeatEveryS} nullable min={60} onChange={(v) => edit((x) => void (x.traffic.spike.repeatEveryS = v))} />
        </div>
      )}
      {tr.shape === 'ramp' && (
        <div className="settings-grid">
          <NumberField label="Starts at (s of day)" value={tr.ramp.startAtS} min={0} onChange={(v) => edit((x) => void (x.traffic.ramp.startAtS = v ?? 0))} />
          <NumberField label="Duration (s)" value={tr.ramp.durationS} min={1} onChange={(v) => edit((x) => void (x.traffic.ramp.durationS = v ?? 7200))} />
          <NumberField label="From (× avg)" value={tr.ramp.fromX} min={0} onChange={(v) => edit((x) => void (x.traffic.ramp.fromX = v ?? 0.5))} />
        </div>
      )}
      {tr.shape === 'custom' && <CustomCurveEditor />}
    </fieldset>
  );
}

function CustomCurveEditor() {
  const s = useUi((st) => st.scenario);
  const edit = useUi((st) => st.edit);
  const pts = s.traffic.custom.points;
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const maxT = Math.max(60, ...pts.map((p) => p[0])) * 1.05;
  const maxX = Math.max(2, ...pts.map((p) => p[1])) * 1.2;
  const W = 240;
  const H = 110;
  const px = (t: number) => 8 + (t / maxT) * (W - 16);
  const py = (x: number) => H - 8 - (x / maxX) * (H - 16);
  const setPoint = (i: number, t: number, x: number) =>
    edit((sc) => {
      const p = sc.traffic.custom.points;
      p[i] = [Math.max(0, Math.round(t)), Math.max(0, Math.round(x * 100) / 100)];
      p.sort((a, b) => a[0] - b[0]);
    });
  const toData = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * W;
    const sy = ((e.clientY - r.top) / r.height) * H;
    return { t: ((sx - 8) / (W - 16)) * maxT, x: ((H - 8 - sy) / (H - 16)) * maxX };
  };
  return (
    <div className="curve-editor">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        className="curve"
        aria-label="Custom traffic curve: drag points, or use the table below"
        onPointerMove={(e) => {
          if (drag === null) return;
          const d = toData(e);
          setPoint(drag, d.t, d.x);
        }}
        onPointerUp={() => setDrag(null)}
        onPointerLeave={() => setDrag(null)}
      >
        <line x1={8} x2={W - 8} y1={py(1)} y2={py(1)} stroke="#cfcfcf" strokeDasharray="3 3" />
        <polyline points={pts.map((p) => `${px(p[0])},${py(p[1])}`).join(' ')} fill="none" stroke="#378ADD" strokeWidth={1.6} />
        {pts.map((p, i) => (
          <circle key={i} cx={px(p[0])} cy={py(p[1])} r={5} fill="#fff" stroke="#378ADD" strokeWidth={2} style={{ cursor: 'grab' }} onPointerDown={(e) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            setDrag(i);
          }} />
        ))}
      </svg>
      <table className="mini points">
        <caption>Points (time from start, × average)</caption>
        <thead>
          <tr>
            <th scope="col">Time (s)</th>
            <th scope="col">× avg</th>
            <th scope="col">
              <span className="sr-only">Remove</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {pts.map((p, i) => (
            <tr key={`${i}-${p[0]}`}>
              <td>
                <NumberField label={<span className="sr-only">Time of point {i + 1}</span>} value={p[0]} min={0} onChange={(v) => setPoint(i, v ?? 0, p[1])} />
              </td>
              <td>
                <NumberField label={<span className="sr-only">Multiplier of point {i + 1}</span>} value={p[1]} min={0} onChange={(v) => setPoint(i, p[0], v ?? 0)} />
              </td>
              <td>
                <button type="button" className="btn small" aria-label={`Remove point ${i + 1}`} disabled={pts.length <= 2} onClick={() => edit((sc) => void sc.traffic.custom.points.splice(i, 1))}>
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row">
        <button
          type="button"
          className="btn small"
          onClick={() =>
            edit((sc) => {
              const p = sc.traffic.custom.points;
              const last = p[p.length - 1] ?? [0, 1];
              p.push([last[0] + 60, last[1]]);
            })
          }
        >
          Add point
        </button>
        <NumberField label="Repeat every (s)" value={s.traffic.custom.repeatEveryS} nullable min={1} onChange={(v) => edit((sc) => void (sc.traffic.custom.repeatEveryS = v))} />
      </div>
    </div>
  );
}
