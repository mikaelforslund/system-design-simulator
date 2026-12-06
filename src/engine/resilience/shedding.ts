// Load shedding (DESIGN §4): above T·cap, low priority gets max(0, T·cap − high) and high gets
// min(high, cap). The rest is shed as Overloaded.
export interface ShedResult {
  high: number;
  low: number;
  shed: number;
}

export function shed(high: number, low: number, cap: number, threshold: number, out: ShedResult): ShedResult {
  const offered = high + low;
  if (offered <= threshold * cap) {
    out.high = high;
    out.low = low;
    out.shed = 0;
    return out;
  }
  out.high = Math.min(high, cap);
  out.low = Math.min(low, Math.max(0, threshold * cap - high));
  out.shed = offered - out.high - out.low;
  return out;
}
