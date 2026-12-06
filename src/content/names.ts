// Display names and per-card metadata.
import type { ComponentId } from '../model/ids';

export const CARD_NAMES: Record<ComponentId, string> = {
  clients: 'Clients',
  edgeNetwork: 'Edge network',
  cdn: 'CDN',
  waitingRoom: 'Waiting room',
  rtEdge: 'Real-time edge',
  gateway: 'API gateway',
  app: 'App services',
  queue: 'Queue',
  workers: 'Workers',
  cache: 'Cache',
  primaryDb: 'Primary DB',
  replicas: 'Read replicas',
  objectStore: 'Object store',
  auditLog: 'Audit log',
  analytics: 'Analytics, search',
  observability: 'Observability',
  identity: 'Identity provider',
  profileApi: 'Profile data API',
  partnerGateway: 'Partner gateway',
  partnerApis: 'Partner APIs',
  push: 'Push',
  smsEmail: 'SMS and email',
  payments: 'Payment network',
  llm: 'LLM provider',
};

export const REASON_LABEL = {
  rateLimited: 'Rate limited (429)',
  overloaded: 'Overloaded (503)',
  queueFull: 'Queue full (503)',
  timedOut: 'Timed out (504)',
  circuitOpen: 'Circuit open (503)',
  unserved: 'Unserved',
  dependencyError: 'Dependency error (502)',
} as const;

export const REASON_COLOR = {
  rateLimited: '#E8A21A',
  overloaded: '#E24B4A',
  queueFull: '#8E44AD',
  timedOut: '#A0522D',
  circuitOpen: '#34495E',
  unserved: '#9E9E9E',
  dependencyError: '#C2185B',
} as const;

/** Friendly name of a card id (falls back to the id). */
export function nameOf(id: string): string {
  return (CARD_NAMES as Record<string, string>)[id] ?? id;
}

/** "app-profileApi" → "App services → Profile data API". */
export function edgeName(edgeId: string): string {
  const k = edgeId.indexOf('-');
  return k < 0 ? nameOf(edgeId) : `${nameOf(edgeId.slice(0, k))} → ${nameOf(edgeId.slice(k + 1))}`;
}

export const BREAKER_TEXT: Record<'closed' | 'open' | 'halfOpen', string> = { closed: 'closed', open: 'open', halfOpen: 'half-open' };

export const SATURATED_BY_TEXT: Record<string, string> = {
  throughput: 'throughput',
  memory: 'memory',
  connections: 'connections',
  bandwidth: 'bandwidth',
  externalLimit: 'its external limit',
  pool: 'its thread pool',
};

/** Replace raw card ids and edge ids in a message with friendly names (for logs written before the rename). */
export function friendlyText(text: string): string {
  return text
    .replace(/\b([a-zA-Z]+)-([a-zA-Z]+)\b/g, (m, a: string, b: string) => (a in CARD_NAMES && b in CARD_NAMES ? `${nameOf(a)} → ${nameOf(b)}` : m))
    .replace(/\b(halfOpen)\b/g, 'half-open')
    .replace(/\b([a-z][a-zA-Z]+)\b/g, (m, a: string) => (a in CARD_NAMES && /[A-Z]/.test(a) ? nameOf(a) : m));
}

export const FAILURE_TEXT: Record<string, string> = {
  killNode: 'Node killed',
  killZone: 'Zone outage',
  slowDependency: 'Slow dependency',
  cacheFlush: 'Cache flush',
  retryStorm: 'Client retry storm',
};

/** What limits a queue's drain, in words. */
export function drainText(lim: string | null | undefined): string {
  if (lim === 'pool') return "the workers' thread pool";
  if (!lim || lim === 'workers') return 'worker capacity';
  return `${nameOf(lim)}'s limit`;
}
