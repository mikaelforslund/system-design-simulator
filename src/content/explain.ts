// Explain-this-card text (DESIGN §6 table): what it is, when to use it, and the trap.
import type { ComponentId } from '../model/ids';

export interface Explain {
  what: string;
  when: string;
  trap: string;
}

export const EXPLAIN: Record<ComponentId | 'rejected', Explain> = {
  clients: { what: "Users' devices sending requests along the traffic shape.", when: "Always: it's the source.", trap: 'Averages hide peaks; size for peak × burst.' },
  edgeNetwork: { what: 'Provider edge (anycast, WAF, DDoS).', when: 'Public traffic, bots, attacks.', trap: 'An "unlimited" edge doesn\'t make your origin unlimited.' },
  cdn: { what: 'Edge caches for cacheable reads.', when: 'Read-heavy, big static payloads, global users.', trap: 'Only cacheable reads benefit; a purge is a thundering herd.' },
  waitingRoom: { what: 'Admits users at a fixed rate, queues the rest FIFO.', when: 'Predictable spikes above a fixed downstream limit.', trap: 'The admit rate must be under the weakest downstream limit; it trades errors for waiting.' },
  rtEdge: { what: 'Holds long-lived connections.', when: 'Chat, presence, video.', trap: 'Sized by connections and bandwidth, not req/s.' },
  gateway: { what: 'TLS, auth, routing, rate limits, shedding.', when: 'Any exposed backend.', trap: "Every request pays its latency; per-user limits don't stop a global surge." },
  app: { what: 'Stateless business logic.', when: 'Always.', trap: 'Scaling it pushes load onto the DB and external limits.' },
  queue: { what: 'Durable FIFO buffer.', when: 'Async work, bursts, pacing to a limit.', trap: 'Absorbs bursts, not sustained overload; lag is latency.' },
  workers: { what: 'Queue consumers.', when: "Work that needn't block the request.", trap: 'Need spare capacity to drain backlog; they hit external limits too.' },
  cache: { what: 'In-memory KV for hot reads and counters.', when: 'High R:W, repeat reads.', trap: 'The hit rate falls when the hot set does not fit in memory (×1.5 overhead), and a flush sends full load to the DB.' },
  primaryDb: { what: 'System of record.', when: 'Durable, consistent data.', trap: 'Replicas add no write capacity; storage can drive node count.' },
  replicas: { what: 'Async read copies.', when: 'Reads beyond one primary.', trap: 'Lag means stale reads.' },
  objectStore: { what: 'Managed blobs.', when: 'Files and media.', trap: 'Storage and egress cost; put a CDN in front.' },
  auditLog: { what: 'Append-only record.', when: 'Regulated actions.', trap: 'Longest retention sizes the disks; never drop.' },
  analytics: { what: 'Async ingest.', when: 'Queries that would hurt the primary.', trap: 'Stale results; keep it off the sync path.' },
  observability: { what: 'Metrics, logs, traces.', when: 'Always in production.', trap: 'Volume scales with traffic; sample it.' },
  identity: { what: 'External login.', when: 'Third-party sign-in.', trap: 'Fixed logins/s; a 09:00 spike saturates it.' },
  profileApi: { what: 'External user data.', when: 'Data owned by others.', trap: 'Call it once per login and cache it.' },
  partnerGateway: { what: 'Partner integrations.', when: 'Integrations.', trap: 'The per-client quota is below the sum of partner limits; batch calls.' },
  partnerApis: { what: 'Partner integrations.', when: 'Integrations.', trap: 'The per-client quota is below the sum of partner limits; batch calls.' },
  push: { what: 'Push provider.', when: 'Alerts and campaigns.', trap: "Provider msgs/s; pace through a queue." },
  smsEmail: { what: 'Messaging gateway.', when: 'OTPs and receipts.', trap: 'Cost per message and throughput.' },
  payments: { what: 'Card/bank rails.', when: 'Money movement.', trap: 'Hard 280/s; queue payments, use idempotency keys.' },
  llm: { what: 'Hosted model API.', when: 'AI features.', trap: 'Tokens/min binds before req/s; cost per call adds up.' },
  rejected: { what: 'Every refused request.', when: 'Always.', trap: 'A fast p99 can hide 20% rejections.' },
};
