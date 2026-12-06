// Display formatting for the UI: compact rates, percentages, durations and the sim clock.
import { formatNumber } from '../model/units';

export function fmtCompact(v: number): string {
  if (!Number.isFinite(v)) return '∞';
  const a = Math.abs(v);
  if (a >= 1e9) return `${formatNumber(v / 1e9)}B`;
  if (a >= 1e6) return `${formatNumber(v / 1e6)}M`;
  if (a >= 9999.5) return `${formatNumber(v / 1e3)}K`;
  if (a >= 999.5) return `${(v / 1e3).toFixed(1)}K`;
  return formatNumber(v);
}

export const fmtRate = (v: number, unit = '/s') => `${fmtCompact(v)}${unit}`;

export function fmtPct(share: number): string {
  if (!Number.isFinite(share)) return '∞%';
  return `${Math.round(share * 100)}%`;
}

export function fmtMs(ms: number): string {
  if (!Number.isFinite(ms)) return '∞';
  if (ms >= 1000) return `${formatNumber(ms / 1000)} s`;
  return `${formatNumber(ms)} ms`;
}

export function fmtSeconds(s: number): string {
  if (!Number.isFinite(s)) return '∞';
  if (s >= 3600) return `${formatNumber(s / 3600)} h`;
  if (s >= 60) return `${formatNumber(s / 60)} min`;
  return `${formatNumber(s)} s`;
}

export function fmtGB(gb: number): string {
  if (gb >= 1e6) return `${formatNumber(gb / 1e6)} PB`;
  if (gb >= 1e3) return `${formatNumber(gb / 1e3)} TB`;
  if (gb >= 1) return `${formatNumber(gb)} GB`;
  return `${formatNumber(gb * 1000)} MB`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Clock: "Day 1 · 09:01:30" from the scenario start time plus simulated seconds. */
export function fmtClock(startTimeS: number, t: number): { day: number; time: string } {
  const abs = startTimeS + t;
  const day = Math.floor(abs / 86400) + 1;
  const s = Math.floor(abs % 86400);
  return { day, time: `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` };
}

export function fmtElapsed(t: number): string {
  const s = Math.floor(t);
  const h = Math.floor(s / 3600);
  return h > 0 ? `${h}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

export function humanize(key: string): string {
  const s = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replace(/\bkb\b/g, 'KB').replace(/\bgb\b/g, 'GB').replace(/\bms\b/g, 'ms').replace(/\bgbps\b/g, 'Gbps').replace(/\bmbps\b/g, 'Mbps').replace(/\bwaf\b/g, 'WAF').replace(/\bttl\b/g, 'TTL').replace(/\bcpu\b/g, 'CPU').replace(/\bllm\b/g, 'LLM');
}
