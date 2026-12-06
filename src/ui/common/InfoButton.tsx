// "i" button with a popover (formula popovers in the headline strip).
// Opens on hover/focus (as a tooltip) and stays open when clicked (pinned) until an outside click
// or Escape. The popover is position: fixed with coordinates computed from the button, clamped to
// the viewport, so it is never clipped by its container or placed off-screen.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

const GAP = 6;
const MARGIN = 8;

export function InfoButton({ label, children }: { label: string; children: ReactNode }) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const open = hover || pinned;

  useEffect(() => {
    if (!pinned) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPinned(false);
        setHover(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [pinned]);

  // Place the popover below the button (above it if there is no room), clamped to the viewport.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = btn.current?.getBoundingClientRect();
      const p = pop.current;
      if (!b || !p) return;
      const w = p.offsetWidth;
      const h = p.offsetHeight;
      let left = b.left + b.width / 2 - w / 2;
      left = Math.max(MARGIN, Math.min(left, window.innerWidth - w - MARGIN));
      let top = b.bottom + GAP;
      if (top + h > window.innerHeight - MARGIN) top = Math.max(MARGIN, b.top - GAP - h);
      // Imperative placement: measured from the DOM, so no extra render is needed.
      Object.assign(p.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, margin: '0', visibility: 'visible' });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  return (
    <span className="info" ref={ref} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        ref={btn}
        type="button"
        className="info-btn"
        aria-label={`How is ${label} calculated?`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setPinned((v) => !v)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
      >
        i
      </button>
      {open && (
        <div ref={pop} id={id} role="dialog" aria-label={label} className="popover info-pop" style={{ position: 'fixed', visibility: 'hidden' }}>
          {children}
        </div>
      )}
    </span>
  );
}
