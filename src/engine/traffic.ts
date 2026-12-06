// Traffic shapes m(t) (DESIGN §4, R13). P = peak × burst; every non-flat shape peaks at exactly P.
// t is the simulated elapsed time; the clock time of day is (startTimeS + t) mod 86,400.
import type { Scenario, TrafficConfig } from '../model/types';

export const DAY_S = 86400;
export type ShapeFn = (t: number) => number;

/** Distance from the peak as a 0..1 phase: 0 at peakHour, 1 at troughHour (asymmetric halves). */
function dailyPhase(h: number, peakHour: number, troughHour: number): number {
  const rise = (((peakHour - troughHour) % 24) + 24) % 24 || 24; // trough → peak
  const fall = 24 - rise; // peak → trough
  const sincePeak = (((h - peakHour) % 24) + 24) % 24;
  if (sincePeak <= fall) return fall > 0 ? sincePeak / fall : 0;
  return (24 - sincePeak) / rise;
}

/** g(h) = (1 + cos(π·phase)) / 2: 1 at the peak hour, 0 at the trough hour. */
export function dailyG(h: number, peakHour: number, troughHour: number): number {
  return (1 + Math.cos(Math.PI * dailyPhase(h, peakHour, troughHour))) / 2;
}

const SAMPLES = 2880;

function meanGk(k: number, peakHour: number, troughHour: number): number {
  let sum = 0;
  for (let i = 0; i < SAMPLES; i++) sum += dailyG(((i + 0.5) * 24) / SAMPLES, peakHour, troughHour) ** k;
  return sum / SAMPLES;
}

/** Solve k so that the daily mean of trough + (P − trough)·g^k is 1 (bisection on log k). */
export function solveDailyK(P: number, trough: number, peakHour: number, troughHour: number): number {
  const target = (1 - trough) / (P - trough);
  let lo = Math.log(1e-4);
  let hi = Math.log(1e4);
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (meanGk(Math.exp(mid), peakHour, troughHour) > target) lo = mid;
    else hi = mid;
  }
  return Math.exp((lo + hi) / 2);
}

function interp(points: Array<[number, number]>, x: number): number {
  if (points.length === 0) return 1;
  const first = points[0]!;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < points.length; i++) {
    const b = points[i]!;
    if (x <= b[0]) {
      const a = points[i - 1]!;
      return b[0] === a[0] ? b[1] : a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    }
  }
  return points[points.length - 1]![1];
}

export function compileShape(s: Scenario): ShapeFn {
  const tr: TrafficConfig = s.traffic;
  const P = s.inputs.peakFactor * s.inputs.burstFactor;
  const start = tr.startTimeS;
  switch (tr.shape) {
    case 'flat':
      return () => 1;
    case 'daily': {
      const { troughX, troughHour, peakHour } = tr.daily;
      if (P <= 1 || troughX >= 1) return () => 1; // R13: P ≤ 1 falls back to flat
      const k = solveDailyK(P, troughX, peakHour, troughHour);
      return (t) => {
        const h = (((start + t) % DAY_S) / 3600 + 24) % 24;
        return troughX + (P - troughX) * dailyG(h, peakHour, troughHour) ** k;
      };
    }
    case 'spike': {
      const { atS, rampS, decayS, repeatEveryS } = tr.spike;
      const tau = Math.max(decayS / 5, 1e-9);
      return (t) => {
        let x = start + t - atS;
        if (repeatEveryS) x = ((x % repeatEveryS) + repeatEveryS) % repeatEveryS;
        if (x < 0) return 1;
        if (x < rampS) return 1 + ((P - 1) * x) / rampS;
        return 1 + (P - 1) * Math.exp(-(x - rampS) / tau);
      };
    }
    case 'ramp': {
      const { startAtS, durationS, fromX } = tr.ramp;
      return (t) => {
        const x = start + t - startAtS;
        if (x <= 0) return fromX;
        if (x >= durationS) return P;
        return fromX + ((P - fromX) * x) / durationS;
      };
    }
    case 'custom': {
      const pts = [...tr.custom.points].sort((a, b) => a[0] - b[0]);
      const rep = tr.custom.repeatEveryS;
      return (t) => {
        let x = start + t;
        if (rep) x = ((x % rep) + rep) % rep;
        return interp(pts, x);
      };
    }
  }
}
