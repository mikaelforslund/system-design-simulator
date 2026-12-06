// Teaching demo explanation cards (DESIGN §7 "Teaching demos"): three lines and what to toggle next.
export interface DemoCard {
  title: string;
  lines: [string, string, string];
  next: string;
}

export const DEMO_CARDS: Record<string, DemoCard> = {
  'demo:retryStorm': {
    title: 'Retry storm',
    lines: [
      'At 00:01 the profile API turns slow: ×10 latency and 20% errors.',
      'Each caller retries 3 times at once, so calls multiply (watch the ×N edge label) and 429s appear.',
      'Retrying threads stay busy, the app pool fills, and success falls to about 70%.',
    ],
    next: 'Next: open the App → Profile data API edge and turn backoff on (or load Demo 1b).',
  },
  'demo:retryBackoff': {
    title: 'Retry storm with backoff',
    lines: [
      'Same slow profile API, but retries wait with exponential backoff and jitter.',
      'A retry budget caps retries at 20% of new calls; the excess fails at once.',
      'Amplification stays near ×1.2, threads are freed, success holds around 93%.',
    ],
    next: 'Next: compare with the circuit breaker in Demo 2.',
  },
  'demo:breaker': {
    title: 'Breaker saves the day',
    lines: [
      'The breaker watches failures on the App → Profile data API edge.',
      'After about 10–25 s it opens: calls fail fast in 0 ms instead of waiting.',
      'Only requests that need the profile fail (success ~85%); half-open probes show in Events.',
    ],
    next: 'Next: turn the breaker off on that edge and watch the pool fill again.',
  },
  'demo:flapping': {
    title: 'Flapping autoscaler',
    lines: [
      'App autoscaling (2–40 nodes, 120 s delay) follows a ±25% five-minute wave.',
      'With dampening off it reacts to every wiggle and removes nodes instantly.',
      'Four or more reversals in 10 minutes mark the card "flapping".',
    ],
    next: 'Next: in App services → Autoscaling, turn dampening on and watch the node sparkline settle.',
  },
  'demo:rateLimitOn': {
    title: 'Rate limit on',
    lines: [
      'A spike doubles traffic to 6,000 req/s; app capacity is 5,000/s.',
      'The gateway admits at most 4,500/s; about 1,500/s get 429 (Too Many Requests).',
      'The app holds at 90% and nothing behind the gateway drops.',
    ],
    next: 'Next: turn the gateway rate limit off (or load Demo 4b) and watch the app return 503s.',
  },
  'demo:rateLimitOff': {
    title: 'Rate limit off',
    lines: [
      'The same 6,000 req/s spike with the gateway limit off.',
      'Everything reaches the app, which saturates above 100%.',
      'The excess fails as 503 inside your system instead of a cheap 429 at the edge.',
    ],
    next: 'Next: API gateway → Rate limit → turn it on with a 4,500/s global limit.',
  },
};
