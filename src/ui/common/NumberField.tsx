// Number entry with unit-aware shorthand: 10K, 1.5M, 2e6, 60%, 3,000. Commits on Enter or blur.
import { useId, useState, type ReactNode } from 'react';
import { Dropdown } from './Dropdown';

export function parseLoose(text: string, percent = false): number | null {
  const t = text.trim().replace(/[,_\s]/g, '');
  if (t === '') return null;
  const m = /^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)([kmbt%]?)$/i.exec(t);
  if (!m) return null;
  let v = Number(m[1]);
  const suf = m[2]!.toLowerCase();
  if (suf === 'k') v *= 1e3;
  else if (suf === 'm') v *= 1e6;
  else if (suf === 'b') v *= 1e9;
  else if (suf === 't') v *= 1e12;
  else if (suf === '%' || (percent && !text.includes('.') && v > 1)) v /= 100;
  return Number.isFinite(v) ? v : null;
}

function display(v: number | null, percent: boolean): string {
  if (v === null) return '';
  if (percent) return `${+(v * 100).toFixed(4)}%`;
  const n = +v.toPrecision(10);
  return Number.isInteger(n) && Math.abs(n) >= 10000 ? n.toLocaleString('en-US') : String(n);
}

export interface NumberFieldProps {
  label: ReactNode;
  value: number | null;
  onChange(v: number | null): void;
  min?: number;
  max?: number;
  integer?: boolean;
  /** show and accept as a percentage (value is a 0..1 share) */
  percent?: boolean;
  nullable?: boolean;
  unit?: string;
  hint?: string;
  title?: string;
  disabled?: boolean;
}

export function NumberField({ label, value, onChange, min, max, integer, percent = false, nullable, unit, hint, title, disabled }: NumberFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commit = (text: string) => {
    if (nullable && text.trim() === '') {
      setError(null);
      setDraft(null);
      onChange(null);
      return;
    }
    let v = parseLoose(text, percent);
    if (v === null) {
      setError('Enter a number, e.g. 1500, 10K or 2.5M');
      return;
    }
    if (integer) v = Math.round(v);
    if (min !== undefined && v < min) {
      setError(`Minimum ${min}`);
      return;
    }
    if (max !== undefined && v > max) {
      setError(`Maximum ${max}`);
      return;
    }
    setError(null);
    setDraft(null);
    if (v !== value) onChange(v);
  };
  return (
    <div className="field">
      <label htmlFor={id} title={title}>
        {label}
        {title && <span className="tip" aria-hidden="true"> ⓘ</span>}
      </label>
      <div className="field-input">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={draft ?? display(value, percent)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-d` : undefined}
          placeholder={nullable ? 'none' : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => draft !== null && commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
            if (e.key === 'Escape') {
              setDraft(null);
              setError(null);
            }
          }}
        />
        {unit && <span className="unit">{unit}</span>}
      </div>
      {(error || hint) && (
        <div id={`${id}-d`} className={error ? 'field-error' : 'field-hint'} role={error ? 'alert' : undefined}>
          {error ?? hint}
        </div>
      )}
    </div>
  );
}

export function Toggle({ label, checked, onChange, title }: { label: ReactNode; checked: boolean; onChange(v: boolean): void; title?: string }) {
  const id = useId();
  return (
    <div className="field field-check" title={title}>
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

export function Select<T extends string>({ label, value, options, onChange }: { label: ReactNode; value: T; options: Array<[T, string]>; onChange(v: T): void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Dropdown id={id} value={value} groups={[{ options }]} onChange={onChange} />
    </div>
  );
}
