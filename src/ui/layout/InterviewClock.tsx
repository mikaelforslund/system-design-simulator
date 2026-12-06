// Interview timer: 45:00 counting down through five phases (§8.8). Wall clock, not simulated time.
import { useEffect, useState } from 'react';
import { phaseAt } from '../../edu/interview';
import { useUi } from '../../store/uiStore';

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function InterviewClock({ showPrompt = false }: { showPrompt?: boolean }) {
  const iv = useUi((s) => s.interview);
  const finish = useUi((s) => s.finishInterview);
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!iv) return;
    const h = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(h);
  }, [iv]);
  const elapsed = iv ? Math.max(0, (now - iv.startedAt) / 1000) : 0;
  const p = phaseAt(elapsed);
  useEffect(() => {
    if (iv && p.done && !iv.finished) finish(null);
  }, [iv, p.done, finish]);
  if (!iv) return null;
  return (
    <div className={`interview-clock ${showPrompt ? 'full' : ''}`} data-testid="interview-clock" role="timer" aria-label={`Interview: ${p.phase.name}, ${mmss(p.leftTotalS)} left`}>
      <span className="pill">{p.done ? 'Time' : `${p.index + 1}/5 ${p.phase.name}`}</span> <span className="num">{mmss(p.leftTotalS)}</span>
      {showPrompt && !p.done && (
        <p className="muted">
          {p.phase.prompt} ({mmss(p.leftInPhaseS)} left in this phase)
        </p>
      )}
    </div>
  );
}
