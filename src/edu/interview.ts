// Interview mode (DESIGN §8.8): a 45:00 timer with phases 5 / 5 / 15 / 13 / 7 minutes.
export interface Phase {
  name: string;
  minutes: number;
  prompt: string;
}

export const INTERVIEW_PHASES: Phase[] = [
  { name: 'Requirements', minutes: 5, prompt: 'Clarify functional and non-functional requirements: who uses it, how many, what must never fail?' },
  { name: 'Estimates', minutes: 5, prompt: 'Estimate average and peak req/s, the read:write split, bandwidth and storage. Check them with Challenge mode.' },
  { name: 'High-level design', minutes: 15, prompt: 'Turn on the cards you need and say why. Size each to stay below the target utilisation at peak.' },
  { name: 'Deep dive', minutes: 13, prompt: 'Find the bottleneck, inject a failure, and show how timeouts, retries, breakers or queues contain it.' },
  { name: 'Wrap-up', minutes: 7, prompt: 'Summarise: requirements, estimates, design, and the trade-offs you would revisit.' },
];

export const INTERVIEW_TOTAL_S = INTERVIEW_PHASES.reduce((a, p) => a + p.minutes * 60, 0);

/** Phase index and seconds left in it, for elapsed seconds since the start. */
export function phaseAt(elapsedS: number): { index: number; phase: Phase; leftInPhaseS: number; leftTotalS: number; done: boolean } {
  let acc = 0;
  for (let i = 0; i < INTERVIEW_PHASES.length; i++) {
    const p = INTERVIEW_PHASES[i]!;
    acc += p.minutes * 60;
    if (elapsedS < acc) return { index: i, phase: p, leftInPhaseS: acc - elapsedS, leftTotalS: INTERVIEW_TOTAL_S - elapsedS, done: false };
  }
  const last = INTERVIEW_PHASES.length - 1;
  return { index: last, phase: INTERVIEW_PHASES[last]!, leftInPhaseS: 0, leftTotalS: 0, done: true };
}

export const CLOSING_PARTS = ['Requirements', 'Estimates', 'Design', 'Trade-offs'] as const;
