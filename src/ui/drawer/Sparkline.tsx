// Hand-drawn SVG sparkline (no chart library, DESIGN §1). Renders a <g>; wrap it in an <svg>.
export function Sparkline({
  x = 0,
  y = 0,
  w,
  h,
  values,
  label,
  color = '#378ADD',
  max,
}: {
  x?: number;
  y?: number;
  w: number;
  h: number;
  values: readonly number[];
  label: string;
  color?: string;
  max?: number;
}) {
  const finite = values.map((v) => (Number.isFinite(v) ? v : 0));
  const hi = max ?? Math.max(1e-9, ...finite);
  const pts =
    finite.length > 1
      ? finite.map((v, i) => `${(x + (i / (finite.length - 1)) * w).toFixed(1)},${(y + h - (Math.min(v, hi) / hi) * h).toFixed(1)}`).join(' ')
      : '';
  return (
    <g role="img" aria-label={`${label}: ${finite.length ? `latest ${Math.round(finite[finite.length - 1]!)}` : 'no data yet'}`}>
      <line x1={x} x2={x + w} y1={y + h} y2={y + h} stroke="#d6d6d6" strokeWidth={0.75} />
      {pts && <polyline points={pts} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />}
    </g>
  );
}

export function SparkBox({ values, label, color, max, unit }: { values: readonly number[]; label: string; color?: string; max?: number; unit?: string }) {
  const last = values[values.length - 1];
  return (
    <div className="spark">
      <div className="spark-head">
        <span>{label}</span>
        <span className="num">{last === undefined ? '–' : `${formatSpark(last)}${unit ?? ''}`}</span>
      </div>
      <svg width="100%" height={28} viewBox="0 0 300 28" preserveAspectRatio="none">
        <Sparkline w={300} h={26} y={1} values={values} label={label} {...(color ? { color } : {})} {...(max !== undefined ? { max } : {})} />
      </svg>
    </div>
  );
}

function formatSpark(v: number): string {
  if (!Number.isFinite(v)) return '∞';
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  if (Math.abs(v) >= 10) return v.toFixed(0);
  return v.toFixed(2);
}
