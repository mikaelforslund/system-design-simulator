// Accessible custom dropdown (button + listbox) styled with the page font. Native <select> popups
// on macOS draw with the system font and size, which CSS cannot change.
// Keyboard: Enter / Space / ArrowDown / ArrowUp open; ArrowUp/Down, Home/End move; Enter / Space
// choose; Escape closes; typing jumps to the next option starting with the typed text.
import { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface DropdownGroup<T extends string> {
  label?: string;
  options: Array<[T, string]>;
}

export interface DropdownProps<T extends string> {
  value: T;
  groups: DropdownGroup<T>[];
  onChange(v: T): void;
  id?: string;
  /** accessible name when there is no <label for=id> */
  ariaLabel?: string;
  testId?: string;
  placeholder?: string;
  className?: string;
}

export function Dropdown<T extends string>({ value, groups, onChange, id, ariaLabel, testId, placeholder, className }: DropdownProps<T>) {
  const auto = useId();
  const btnId = id ?? `dd-${auto}`;
  const listId = `${btnId}-list`;
  const flat = useMemo(() => groups.flatMap((g) => g.options), [groups]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const current = flat.find(([v]) => v === value);
  const optId = (i: number) => `${btnId}-opt-${i}`;

  const openAt = (i: number) => {
    setActive(Math.max(0, Math.min(flat.length - 1, i)));
    setOpen(true);
  };
  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) btn.current?.focus();
  };
  const choose = (i: number) => {
    const o = flat[i];
    close();
    if (o && o[0] !== value) onChange(o[0]);
  };

  useEffect(() => {
    if (!open) return;
    list.current?.focus();
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(optId(active))?.scrollIntoView({ block: 'nearest' });
  });

  const typeAhead = (ch: string, now: number) => {
    typed.current = { text: now - typed.current.at > 600 ? ch : typed.current.text + ch, at: now };
    const q = typed.current.text.toLowerCase();
    const start = q.length === 1 ? active + 1 : active;
    for (let k = 0; k < flat.length; k++) {
      const i = (start + k) % flat.length;
      if (flat[i]![1].toLowerCase().startsWith(q)) return i;
    }
    return -1;
  };

  const selectedIndex = Math.max(0, flat.findIndex(([v]) => v === value));
  let idx = -1;
  return (
    <div className={`dropdown ${className ?? ''}`} ref={wrap}>
      <button
        ref={btn}
        id={btnId}
        type="button"
        className="dd-button"
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        data-value={value}
        onClick={() => (open ? close() : openAt(selectedIndex))}
        onKeyDown={(e) => {
          if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            openAt(e.key === 'ArrowUp' ? selectedIndex - 1 : e.key === 'ArrowDown' && open ? selectedIndex + 1 : selectedIndex);
          }
        }}
      >
        <span className="dd-text">{current?.[1] ?? placeholder ?? ''}</span>
        <span className="dd-chevron" aria-hidden="true" />
      </button>
      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          tabIndex={-1}
          className="dd-list"
          aria-labelledby={ariaLabel ? undefined : btnId}
          aria-label={ariaLabel}
          aria-activedescendant={optId(active)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'ArrowDown') setActive((a) => Math.min(flat.length - 1, a + 1));
            else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1));
            else if (e.key === 'Home') setActive(0);
            else if (e.key === 'End') setActive(flat.length - 1);
            else if (e.key === 'Enter' || e.key === ' ') choose(active);
            else if (e.key === 'Escape') close();
            else if (e.key === 'Tab') close(false);
            else if (e.key.length === 1 && /\S/.test(e.key)) {
              const i = typeAhead(e.key, e.timeStamp);
              if (i >= 0) setActive(i);
            } else return;
            if (e.key !== 'Tab') e.preventDefault();
          }}
        >
          {groups.map((g, gi) => {
            const items = g.options.map(([v, l]) => {
              idx++;
              const i = idx;
              return (
                <li
                  key={v}
                  id={optId(i)}
                  role="option"
                  data-value={v}
                  aria-selected={v === value}
                  className={`dd-option ${i === active ? 'active' : ''}`}
                  onMouseMove={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                >
                  {l}
                </li>
              );
            });
            return g.label ? (
              <li key={`g${gi}`} role="presentation">
                <div className="dd-group-label" id={`${btnId}-g${gi}`}>
                  {g.label}
                </div>
                <ul role="group" aria-labelledby={`${btnId}-g${gi}`} className="dd-group">
                  {items}
                </ul>
              </li>
            ) : (
              items
            );
          })}
        </ul>
      )}
    </div>
  );
}
