import { nameOf } from '../content/names';
// Session log (DESIGN §8.2): what the learner did and why, exportable as Markdown or JSON.
export interface LogEntry {
  /** ISO wall-clock time */
  wallTime: string;
  /** simulated seconds since start */
  simT: number;
  action: string;
  componentId?: string;
  reason?: string;
  /** a few numbers at the time, e.g. success rate and p99 */
  keyMetrics?: Record<string, string>;
}

export function logToJson(entries: readonly LogEntry[]): string {
  return JSON.stringify({ schemaVersion: 1, entries }, null, 2);
}

const clock = (t: number) => {
  const s = Math.max(0, Math.floor(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const esc = (v: string) => v.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function logToMarkdown(entries: readonly LogEntry[], title = 'Session log'): string {
  const lines = [`# ${title}`, '', '| Wall time | Sim time | Action | Card | Reason | Key metrics |', '|---|---|---|---|---|---|'];
  for (const e of entries) {
    const km = e.keyMetrics ? Object.entries(e.keyMetrics).map(([k, v]) => `${k} ${v}`).join(', ') : '';
    lines.push(`| ${e.wallTime} | ${clock(e.simT)} | ${esc(e.action)} | ${e.componentId ? nameOf(e.componentId) : ''} | ${esc(e.reason ?? '')} | ${esc(km)} |`);
  }
  return `${lines.join('\n')}\n`;
}
