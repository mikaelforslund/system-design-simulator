// Units guard (DESIGN §8.10): every derived number renders through QuantityText, which formats the
// value with its unit and tags its basis (avg / peak / total). Changes tween over 300 ms (§8.5).
import { useEffect, useRef, useState } from 'react';
import { formatQuantity, type Quantity } from '../../model/units';

export const TWEEN_MS = 300;

/** Animate a number towards `target` over TWEEN_MS (instant when reduced motion is preferred). */
export function useTween(target: number): number {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  const raf = useRef(0);
  useEffect(() => {
    const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    const a = from.current;
    if (reduced || !Number.isFinite(a) || !Number.isFinite(target) || a === target) {
      from.current = target;
      raf.current = requestAnimationFrame(() => setShown(target));
      return () => cancelAnimationFrame(raf.current);
    }
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / TWEEN_MS);
      const e = 1 - (1 - k) * (1 - k);
      const v = a + (target - a) * e;
      from.current = v;
      setShown(v);
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target]);
  return shown;
}

export function QuantityText({ q, masked = false, tag = false, tween = true }: { q: Quantity; masked?: boolean; tag?: boolean; tween?: boolean }) {
  const v = useTween(q.value);
  if (masked) return <span className="masked" title="Hidden in challenge mode">?</span>;
  return (
    <span className="qty">
      {formatQuantity({ ...q, value: tween ? v : q.value })}
      {tag && <span className={`basis basis-${q.basis}`}>{q.basis}</span>}
    </span>
  );
}
