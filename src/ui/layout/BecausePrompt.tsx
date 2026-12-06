// "Because" prompt (§8.2): turning a card on asks why; the answer goes to the session log.
import { useEffect, useRef, useState } from 'react';
import { CARD_NAMES } from '../../content/names';
import { useUi } from '../../store/uiStore';

export function BecausePrompt() {
  const id = useUi((s) => s.becauseFor);
  const answer = useUi((s) => s.answerBecause);
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (id) input.current?.focus();
  }, [id]);
  if (!id) return null;
  const done = (reason: string | null) => {
    answer(reason && reason.trim() ? reason.trim() : null);
    setText('');
  };
  return (
    <form
      className="because"
      role="dialog"
      aria-label={`Why turn on ${CARD_NAMES[id]}?`}
      data-testid="because"
      onSubmit={(e) => {
        e.preventDefault();
        done(text);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') done(null);
      }}
    >
      <label htmlFor="because-input">
        You turned on <strong>{CARD_NAMES[id]}</strong> because…
      </label>
      <input id="because-input" ref={input} type="text" value={text} placeholder="e.g. reads are 99% of traffic" onChange={(e) => setText(e.target.value)} />
      <div className="row">
        <button type="submit" className="btn primary">
          Log it
        </button>
        <button type="button" className="btn" onClick={() => done(null)}>
          Skip
        </button>
      </div>
    </form>
  );
}
