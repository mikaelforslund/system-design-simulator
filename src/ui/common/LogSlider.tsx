// Log-scale slider with a number box (DAU, DESIGN §6).
import { useId } from 'react';
import { NumberField } from './NumberField';
import { fmtCompact } from '../format';

export function LogSlider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange(v: number): void }) {
  const id = useId();
  const lo = Math.log10(min);
  const hi = Math.log10(max);
  const pos = ((Math.log10(Math.max(min, value)) - lo) / (hi - lo)) * 1000;
  return (
    <div className="logslider">
      <NumberField label={label} value={value} min={min} max={max} integer onChange={(v) => v !== null && onChange(v)} />
      <input
        id={id}
        type="range"
        min={0}
        max={1000}
        value={Math.round(pos)}
        aria-label={`${label} (log scale)`}
        aria-valuetext={fmtCompact(value)}
        onChange={(e) => {
          const x = lo + (Number(e.target.value) / 1000) * (hi - lo);
          const raw = 10 ** x;
          const mag = 10 ** Math.floor(Math.log10(raw));
          onChange(Math.round(raw / (mag / 10)) * (mag / 10));
        }}
      />
    </div>
  );
}
