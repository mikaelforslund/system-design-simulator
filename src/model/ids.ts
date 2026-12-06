// Component identifiers, request classes and rejection reasons (DESIGN §2).

export const SYSTEM_IDS = [
  'cdn', 'waitingRoom', 'rtEdge', 'gateway', 'app', 'queue', 'workers',
  'cache', 'primaryDb', 'replicas', 'objectStore', 'auditLog', 'analytics', 'observability',
] as const; // 14

export const EXTERNAL_IDS = [
  'edgeNetwork', 'identity', 'profileApi', 'partnerGateway', 'partnerApis',
  'push', 'smsEmail', 'payments', 'llm',
] as const; // 9

export const COMPONENT_IDS = ['clients', ...SYSTEM_IDS, ...EXTERNAL_IDS] as const; // 24

export type SystemId = (typeof SYSTEM_IDS)[number];
export type ExternalId = (typeof EXTERNAL_IDS)[number];
export type ComponentId = (typeof COMPONENT_IDS)[number];
export type NodeId = ComponentId | 'rejected' | 'delivered';
export type EdgeId = string;

/** Endpoints count their traffic as unserved when switched off; everything else passes through. */
export const ENDPOINTS: readonly ComponentId[] = [
  'primaryDb', 'objectStore', 'auditLog', 'analytics',
  'identity', 'profileApi', 'partnerGateway', 'partnerApis', 'push', 'smsEmail', 'payments', 'llm',
];

export function isEndpoint(id: ComponentId): boolean {
  return ENDPOINTS.includes(id);
}

export function isExternal(id: ComponentId): id is ExternalId {
  return (EXTERNAL_IDS as readonly string[]).includes(id);
}

/** Externals called through a rate-limited bucket (edgeNetwork is unlimited and not called). */
export const CALLABLE_EXTERNALS = [
  'identity', 'profileApi', 'partnerGateway', 'partnerApis', 'push', 'smsEmail', 'payments', 'llm',
] as const;
export type CallableExternalId = (typeof CALLABLE_EXTERNALS)[number];

/**
 * Unserved traffic at these endpoints is counted on their own card only and never
 * lowers the success rate (amendment R7). Audit unserved does count.
 */
export const SUCCESS_RATE_EXEMPT: readonly ComponentId[] = ['analytics', 'observability'];

export const RejectReason = {
  RateLimited: 'rateLimited',
  Overloaded: 'overloaded',
  QueueFull: 'queueFull',
  TimedOut: 'timedOut',
  CircuitOpen: 'circuitOpen',
  Unserved: 'unserved',
  DependencyError: 'dependencyError',
} as const;
export type RejectReason = (typeof RejectReason)[keyof typeof RejectReason];

export const REJECT_REASONS: readonly RejectReason[] = Object.values(RejectReason);

export const REJECT_CODES: Record<RejectReason, string> = {
  rateLimited: '429',
  overloaded: '503',
  queueFull: '503 backpressure',
  timedOut: '504',
  circuitOpen: '503 fail fast',
  unserved: '–',
  dependencyError: '502',
};

export type RequestClass = 'staticRead' | 'dynamicRead' | 'write' | 'login' | 'job' | 'realtime' | 'handshake';
export type Priority = 'high' | 'low';

export const CLASS_PRIORITY: Record<RequestClass, Priority> = {
  staticRead: 'low',
  dynamicRead: 'low',
  write: 'high',
  login: 'high',
  job: 'high',
  realtime: 'high',
  handshake: 'high',
};

export const PRESET_IDS = [
  'blank', 'url', 'rate', 'chat', 'video', 'cache', 'push', 'feed', 'files', 'payout', 'booking', 'ai',
] as const;
export type PresetId = (typeof PRESET_IDS)[number];
