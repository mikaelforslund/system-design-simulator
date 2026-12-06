# System design load simulator: build plan

## Context
The folder holds only the spec bundle (`simulator-spec/SPEC.md`, `README.md`, and two layout images). The user asked for the app to be designed and built by three agents: a **designer**, a **reviewer** and an **engineer**. The designer has written the design below. The reviewer checks it against every acceptance criterion in SPEC.md. Nothing is built until the user approves.

## Workflow after approval
1. **Engineer agent(s)** build the app milestone by milestone (§11). Each milestone ends with `pnpm test` green before the next one starts.
2. **Reviewer agent** reviews the code at each milestone against the acceptance-criteria traceability table (§11), and its findings are fixed before moving on.
3. At the end: `pnpm build`, `pnpm test`, `pnpm bench`, then a Playwright smoke run and a manual browser check.

## Review status
The reviewer independently recomputed Scenarios A, B and C and the grant payout proof, and all of them match. Its verdict on the acceptance criteria:

| Verdict | Criteria |
|---|---|
| PASS | 2, 3, 4, 5, 6, 9, 11, 12 |
| PARTIAL | 1 (18.07 vs 18.25 TB, needs your sign-off), 7, 8, 10 |

All 7 blocking changes (B1–B7) and the recommended changes (R1–R17) are written into the **Reviewer amendments** section at the end. **Those amendments override the design sections they name.** With them applied, the reviewer considers every criterion covered.

## External services are simulated, never called
Every external card is a simulated model in `engine/stages/externals.ts`: identity, profile API, partner gateway and APIs, push, SMS/email, payments, LLM and edge network. Each has an editable limit, latency and error rate, and runs as a token bucket.
- The app makes no HTTP calls, needs no API keys or SDKs, and has no backend. The spec rules these out for v1.
- The only network I/O is loading the static app itself. Share-by-URL uses the URL hash, entirely in the browser.
- Failure injection ("slow dependency") changes model parameters only.

## Decisions for your approval (spec conflicts)
- **Scenario A, 18.25 TB.** The spec formula (writes = total ÷ (R+1)) gives **18.07 TB**, 0.99% under 18.25. We keep the spec formula. The strip shows "18.1 TB", and the "i" popover shows the napkin 18.25 TB working.
- **Grant payout** ships with the waiting room **off**, because that is its weak spot. Guided challenge 1 turns it on.
- **Rejected reasons:** a seventh reason, **Dependency error (502)**, is added so dependency error rates have somewhere visible to go.
- **"A full day at 60× in < 30 s"** is read as: simulate one day headless at 100 ms ticks (864,000 ticks) in under 30 s, which powers "Skip to…".

---

## 1. Stack and project structure

| Choice | Why |
|---|---|
| **Vite + React 19 + TypeScript (strict)** | Fast dev and build. Workers are built in (`new Worker(new URL('./sim.worker.ts', import.meta.url), {type:'module'})`). |
| **Vitest** | Engine and formula tests run in Node. `bench` covers the performance targets. |
| **Web Worker for the engine** | Plain TS with no DOM. The UI stays at 60 fps, and the same code runs in tests. |
| **Zustand** (UI state), **zod** (import validation) | Small and typed. |
| **No chart library** | Sparklines and the storage chart are hand-drawn SVG. |
| **Playwright** | One end-to-end smoke test. |
| **pnpm** | Scripts: `dev`, `build`, `test`, `bench`, `e2e`, `lint`, `typecheck`. |

ESLint rule: `Math.random`, `Date.now` and `performance.now` are banned under `src/engine/**` and `src/calc/**`, which keeps runs deterministic.

```
system-design-simulator/
  simulator-spec/                 (unchanged)
  index.html  package.json  vite.config.ts  tsconfig.json  playwright.config.ts  eslint.config.js
  src/
    main.tsx  App.tsx
    model/      ids.ts types.ts defaults.ts units.ts schema.ts(zod) migrate.ts
    calc/       throughput.ts bandwidth.ts storage.ts nodes.ts cache.ts loads.ts headline.ts formulas.ts index.ts
    engine/     compile.ts state.ts tick.ts traffic.ts latency.ts fifo.ts storage.ts failures.ts measure.ts snapshot.ts events.ts
      stages/   generate.ts edge.ts(edgeNetwork,waitingRoom,cdn,rtEdge) gateway.ts app.ts cache.ts queue.ts workers.ts datastores.ts externals.ts observability.ts
      resilience/ rateLimit.ts shedding.ts timeout.ts retry.ts breaker.ts bulkhead.ts autoscale.ts
    worker/     sim.worker.ts protocol.ts loop.ts client.ts
    presets/    index.ts blank.ts url.ts rate.ts chat.ts video.ts cache.ts push.ts feed.ts files.ts payout.ts booking.ts ai.ts demos.ts challenges.ts
    content/    explain.ts notes.ts fixes.ts formulasText.ts
    store/      uiStore.ts persistence.ts share.ts runs.ts sessionLog.ts
    ui/
      layout/   AppShell.tsx ControlBar.tsx HeadlineStrip.tsx InputsPanel.tsx Insights.tsx MobileTabs.tsx
      canvas/   Canvas.tsx layout.ts Card.tsx Edge.tsx EdgeDots.ts RejectedSink.tsx CardToggle.tsx MetricsTable.tsx
      drawer/   Drawer.tsx SettingsForm.tsx EdgeResilienceForm.tsx Sparkline.tsx FormulaView.tsx ExplainCard.tsx FailureMenu.tsx AutoscalePanel.tsx StorageChart.tsx
      edu/      ChallengeMode.tsx BecausePrompt.tsx SessionLog.tsx BottleneckBanner.tsx CompareRuns.tsx GuidedChallenges.tsx InterviewTimer.tsx CostLens.tsx
      common/   QuantityText.tsx NumberField.tsx LogSlider.tsx InfoButton.tsx
    styles/     tokens.css app.css
  tests/ unit/ engine/ e2e/
```

**What each module owns:**
- `calc/`: pure static formulas, used by the headline strip, sizing, challenge checks and the engine's "recommended nodes".
- `engine/compile.ts`: turns a Scenario into a `Compiled` object (index arrays, resolved routes, preallocated `Float64Array`s).
- `engine/tick.ts`: runs the stages in a fixed order.
- `worker/loop.ts`: wall clock, speed, how many ticks are owed, and snapshot throttling.
- `content/`: all teaching text.

---

## 2. Data model

```ts
// model/ids.ts
export const SYSTEM_IDS = ['cdn','waitingRoom','rtEdge','gateway','app','queue','workers',
  'cache','primaryDb','replicas','objectStore','auditLog','analytics','observability'] as const;      // 14
export const EXTERNAL_IDS = ['edgeNetwork','identity','profileApi','partnerGateway','partnerApis',
  'push','smsEmail','payments','llm'] as const;                                                        // 9
export const COMPONENT_IDS = ['clients', ...SYSTEM_IDS, ...EXTERNAL_IDS] as const;                    // 24
export type NodeId = ComponentId | 'rejected' | 'delivered';
export const ENDPOINTS: ComponentId[] = ['primaryDb','objectStore','auditLog','analytics',
  'identity','profileApi','partnerGateway','partnerApis','push','smsEmail','payments','llm'];
// Everything else (except clients = source, observability = telemetry sink) is pass-through when off.

export const RejectReason = { RateLimited:'rateLimited', Overloaded:'overloaded', QueueFull:'queueFull',
  TimedOut:'timedOut', CircuitOpen:'circuitOpen', Unserved:'unserved', DependencyError:'dependencyError' } as const;
// codes: 429, 503, 503 backpressure, 504, 503 fail fast, –, 502
export type RequestClass = 'staticRead'|'dynamicRead'|'write'|'login'|'job'|'realtime'|'handshake';
export type Priority = 'high'|'low';   // write, login, job, realtime, handshake = high; reads = low
```

```ts
// model/types.ts
export interface GlobalInputs {
  dau; reqPerUser; readWriteRatio; readKB; writeKB;   // KB = 1000 B
  peakFactor; burstFactor; secondsPerDay: 100000|86400;
  retentionYears; copies; cacheHitRate /*0..0.99*/; targetUtil /*0.3..0.9*/; connsPerUser /*0..3*/;
}
export interface AutoscaleConfig {
  enabled; targetUtil: number|null; min; max; scaleUpDelayS /*120*/; evalEveryS /*10*/;
  dampening: { enabled; sustainS /*60*/; cooldownS /*300*/; outAbove /*0.70*/; inBelow /*0.40*/ };
}
export interface Shedding { enabled; thresholdUtil /*0.85*/ }
export interface Bulkheads { enabled; threadsPerNode /*200*/ }
export interface ComponentConfig<S> {
  enabled; nodes; capacityPerNode: number|null /*null = unlimited*/; baseLatencyMs; zones: 1|3;
  settings: S; autoscale?: AutoscaleConfig; note?: string /* quota-raise justification */;
}
export interface SettingsMap {
  clients:       { loginShare /*0*/; retry: RetryPolicy };
  edgeNetwork:   { wafBlockRate /*0*/ };
  cdn:           { cacheableShare /*0.3*/; edgeHitRate /*0.9*/; origin: 'app'|'objectStore'; gbpsPerNode /*40*/ };
  waitingRoom:   { admitRate /*200 users/s*/; maxQueue /*500000*/ };
  rtEdge:        { concurrentShare /*0.1*/; msgsPerConnPerSec /*0.02*/; mbpsPerConn /*0.01*/; gbpsPerNode /*10*/; memPerConnKB /*20*/; avgSessionS /*1800*/ };
  gateway:       { authOn; authLatencyMs /*3*/; perUserLimitPerMin: number|null /*600*/; heavyUserShare /*0.01*/; heavyMultiplier /*10*/;
                   activeShare /*0.1*/; globalLimitRps: number|null; globalBurst; shedding: Shedding; gbpsPerNode /*10*/ };
  app:           { cpuMsPerRequest /*2 => cap 500*/; memPerRequestKB /*256*/; nodeMemGB /*8*/; jobsPerRequest /*0*/; jobsPerWrite /*0*/;
                   auditPerWrite /*0*/; eventsPerRequest /*0*/; blobShare /*0*/; metadataKB /*1*/;
                   syncCalls: Partial<Record<'profileApi'|'partnerGateway'|'llm', number>>; profileCallsPerLogin /*0*/;
                   fanout?: { avgFollowers; celebShare; celebFollowers; hybrid: boolean };
                   slotHoldsInCache /*false*/; holdConfirmShare /*0.3*/; shedding: Shedding; bulkheads: Bulkheads };
  queue:         { maxSize /*1e6*/; retentionH /*168*/; kafkaMode; partitions /*12*/; msgKB /*1*/ };  // writes via the queue: app.writesViaQueueShare (0–1, schema v2)
  workers:       { processingMs /*5*/; batchSize /*1*/; readsPerMsg /*0*/; callsPerJob: Partial<Record<ExternalId,number>>;
                   callsPerRealtime: Partial<Record<ExternalId,number>>; bulkheads: Bulkheads };
  cache:         { mode: 'cacheAside'|'store'; writeThrough; nodeMemGB /*16*/; itemKB: number|null /*=> readKB*/;
                   items: number|null /*=> avg reads/s × secondsPerDay*/; hotShare /*0.2*/; ttlS /*300*/ };
  primaryDb:     { readCapacityPerNode /*5000*/; storagePerNodeTB /*10*/; poolSize /*100*/; hotRowFactor /*1*/; retentionYears: number|null; failoverDelayS /*30*/ };
  replicas:      { replicationLagMs /*50*/ };
  objectStore:   { storageClass: 'standard'|'infrequent'; retentionYears: number|null };
  auditLog:      { entryKB /*1*/; retentionYears /*7*/ };
  analytics:     { ingestDelayS /*30*/; eventKB /*0.5*/; retentionYears /*1*/ };
  observability: { samplingRate /*0.1*/; eventsPerRequest /*1*/; eventKB /*0.5*/ };
  identity:      ExternalBase & { sessionLengthMin /*30*/ };
  profileApi:    ExternalBase & { fieldsPerCall };
  partnerGateway:ExternalBase & { quotaPerClient };
  partnerApis:   ExternalBase & { count /*3; limit = count×100*/; mode: 'batch'|'realtime' };
  push:          ExternalBase & { deliveryDelayS; optInShare /*0.6*/ };
  smsEmail:      ExternalBase & { deliveryRate; costPerMsg /*0.0075*/ };
  payments:      ExternalBase & { settlementDelayS };
  llm:           ExternalBase & { tokensPerCall /*1500*/; tokensPerMinute /*2e6*/; latencyPer1kMs /*800*/; costPer1k /*0.002*/ };
}
export interface ExternalBase { limitPerSec; errorRate /*0*/; burstS /*1*/ }   // externals: nodes fixed at 1, raising the quota requires a note

export type EdgeKind = 'read'|'write'|'async'|'login'|'realtime'|'call'|'replication'|'event';
export interface RetryPolicy { max /*0..5*/; backoff; baseMs /*100*/; multiplier /*2*/; jitter; maxDelayMs /*10000*/ }
export interface BreakerConfig { enabled; errorThreshold /*0.5*/; windowS /*10*/; openS /*30*/; halfOpenS /*5*/; probeShare /*0.05*/; minCalls /*20*/ }
export interface EdgeResilience { timeoutMs; retry: RetryPolicy; breaker: BreakerConfig }
export interface EdgeConfig { id; from: NodeId; to: NodeId; kind: EdgeKind; path: string; resilience?: EdgeResilience }

export type ShapeKind = 'flat'|'daily'|'spike'|'ramp'|'custom';
export interface TrafficConfig {
  shape; startTimeS;
  daily: { troughX /*0.3*/; troughHour /*4*/; peakHour /*20*/ };
  spike: { atS; rampS /*30*/; decayS /*3600*/; repeatEveryS: number|null };
  ramp:  { startAtS; durationS /*7200*/; fromX /*0.5*/ };
  custom:{ points: Array<[tS, x]>; repeatEveryS: number|null };
}
export type FailureKind = 'killNode'|'killZone'|'slowDependency'|'cacheFlush'|'retryStorm';
export interface FailureEvent { id; atS; componentId; kind: FailureKind; durationS: number|null }
export interface Scenario {
  schemaVersion: 1; id; name; presetId: PresetId|null; seed;
  inputs: GlobalInputs; components: { [K in ComponentId]: ComponentConfig<SettingsMap[K]> };
  edges: EdgeConfig[]; traffic: TrafficConfig; failures: FailureEvent[]; prices: UnitPrices; challengeId?: string;
}
```

**SimState** is internal, held as struct-of-arrays. The snapshot sent to the UI looks like this:

```ts
export type Health = 'off'|'idle'|'green'|'amber'|'red';
export interface ComponentMetrics {
  enabled; passThroughRps; inRps; outRps; readRps; writeRps; util /*served/cap*/; demandUtil /*offered/cap*/;
  saturatedBy: 'throughput'|'memory'|'connections'|'bandwidth'|'externalLimit'|'pool'|null;
  memGB; memCapGB; storageGB; mbpsIn; mbpsOut; p50; p99; droppedRps; rejectedByReason: Record<RejectReason,number>;
  queueDepth?; oldestAgeS?; fillPct?; waitS?; hitRate?; connections?; poolFill?: Record<string,number>;
  nodes; nodesPending; nodesRecommended; recommendedDriver?; health: Health;
  badges: Array<'throttled'|'scaling'|'flapping'|'shedding'|'failover'|'killed'|'slow'>;
  shedByPriority?: {high; low}; bucketFill?: number;
}
export interface EdgeMetrics { rate; attempts; amplification; timedOutRps; breaker?: 'closed'|'open'|'halfOpen' }
export interface SimSnapshot {
  t; tickCount; status: 'stopped'|'running'|'paused'; actualSpeed;
  components: Record<ComponentId, ComponentMetrics>; edges: Record<EdgeId, EdgeMetrics>;
  rejectedEdges: Partial<Record<ComponentId, number>>; rejectedTotals; rejectedRps;
  headlineLive: { throughputRps; successRate; successRateCum; pending; p50; p99 };
  bottleneck: { id; saturatedBy; demandUtil; fixes: [string,string] } | null;
  intervalMax: { demandUtil: Record<ComponentId,number>; p99; dropsRps };
}
```

### Canvas layout (SVG `viewBox 0 0 760 568`, coordinates from `superset-architecture.svg`)

| id | x,y,w,h | style |
|---|---|---|
| clients | 40,64,464,40 | white #8a8a8a |
| edgeNetwork | 548,64,188,40 | external (new, uses the empty top-right slot) |
| cdn / waitingRoom / rtEdge | 40/202/364,150,140,44 | blue |
| gateway | 40,226,464,40 | blue (wide) |
| app / queue / workers | 40/202/364,298,140,44 | blue |
| cache / primaryDb / replicas | 40/202/364,374,140,44 | green |
| objectStore / auditLog / analytics | 40/202/364,438,140,44 | green |
| observability | 40,500,464,32 | beige #F1EFE8 |
| identity, profileApi, partnerGateway (partnerApis shown as a badge inside it, with its own drawer tab), push, smsEmail, payments, llm | 548, y=150,196,242,288,334,380,426, 188×36 | external |
| rejected | 548,494,188,38 | #FCEBEB / #E24B4A |

The system boundary is a dashed rect at 24,120,496,428, and its labels match the SVG.

**Edges.** Paths come from the SVG. Those marked X are new.

| EdgeId | kind | path |
|---|---|---|
| clients-cdn / clients-wr / clients-rt | read / login / realtime | M110 104V148 · M272 104V148 · M434 104V148 |
| cdn-gw / wr-gw / rt-gw | read / login / realtime | M110 194V224 · M272 194V224 · M434 194V224 |
| gw-app | read/write | M110 266V296 |
| gw-identity | login | M504 246H524V168H546 |
| app-queue / queue-workers | async | M180 320H200 · M342 320H362 |
| app-cache | read | M110 342V372 |
| app-primary | write #E8A21A | M150 342V358H232V372 |
| app-replicas | read #2F7BD8 | M170 342V350H404V372 |
| workers-primary / workers-replicas | write / read | M384 342V366H312V372 · M464 342V372 |
| primary-replicas | replication, dashed | M342 396H362 |
| workers-{ext}×6 | call | M504 320H536V{214,260,306,352,398,444}H546 |
| X rt-queue | realtime | M504 186H514V284H272V296 |
| X app-object / app-audit / app-analytics / workers-analytics | rw / write / event / event | M40 330H32V460H38 · M180 336H192V460H200 · M40 338H28V490H434V484 · M504 336H512V460H506 |
| X app-{profileApi,partnerGateway,llm} | call | M150 298V290H530V{214,260,444}H546 |
| reject-{id} | red dashed | system cards: `M{x+w-10} {y+h}V540H530V513H546`; external cards: `M736 {y+18}H744V513H738` |

---

## 3. Calculation core (`src/calc`, pure functions)

**Units:** KB = 1,000 B, MB = 1e6, GB = 1e9, TB = 1e12. Mbps = 1e6 bit/s. Every value is tagged with a basis: `avg`, `peak` or `total`.

```ts
avgRps          = dau * reqPerUser / secondsPerDay
peakRps         = avgRps * peakFactor * burstFactor
splitRW(t, R)   = { writes: t/(R+1), reads: t - t/(R+1) }
egressMbps      = readsPeak * readKB * 8 / 1000
ingressMbps     = writesPeak * writeKB * 8 / 1000
storagePerDayB  = writesAvg * secondsPerDay * writeKB * 1000
storageTotalB   = writesAvg * secondsPerDay * 365 * retentionYears * writeKB * 1000   // one copy; × copies
storageAtB(tD)  = writesAvg * secondsPerDay * min(tD, 365*years) * writeKB*1000 * copies
nodesNeeded(load,cap,u) = load<=0 ? 0 : ceil(load/(cap*u) - 1e-9)
utilisation     = served/(nodes*cap)
cacheItems      = c.items ?? readsAvg * secondsPerDay
cacheDataB      = items * hotShare * itemKB*1000;  cacheMemB = cacheDataB * 1.5
cacheNodesByMem = ceil(cacheMemB / (nodeMemGB*1e9*0.75))
cacheNodes      = max(byOps, byMem)                      // the driver is shown
primaryNodes    = max(byWrites(+passed reads scaled by readCap), ceil(storageTotal/storagePerNode))   // the driver is shown
workersNeeded   = ceil(peakMsgs * processingMs/1000 / u)
rtConnections   = dau * concurrentShare * connsPerUser;  rt nodes = max(by conns, by Gbps)
littleWaitS     = depth / drainRate
```

**Linked fields:** app capacity = 1000/cpuMs; workers capacity = 1000 × batch / processingMs.

**Static loads at peak** (`calc/loads.ts`). These use the same pass-through rules as the engine. With loginShare = 0 they reduce exactly to the spec's table:

```
D=peak; W=D/(R+1); Rd=D−W; L=min(Rd, D·loginShare); S=(Rd−L)·cacheableShare; Dy=Rd−L−S
hits = cdn.on ? S·edgeHit : 0; gateway = D − hits (+handshakes); app = gateway − L − handshakes
cacheReads = Dy + (origin=app ? S−hits : 0); cache = cacheReads (+W if writeThrough/store)
replicas = cacheReads·(1−hit); primary = W (+replicas load if replicas off)
queueIn = app·jobsPerRequest + W·jobsPerWrite + W·writesViaQueueShare + RT msgs
```

### Fixtures (unit-test values)

**Scenario A (defaults):**

| Number | Value |
|---|---|
| avg / peak | **1,000 / 3,000** |
| writes avg / peak | 9.901 / **29.70** |
| reads peak | 2,970.3 |
| egress | **237.6 Mbps** |
| ingress | 2.38 Mbps |
| storage per day | 9.90 GB |
| total storage | **18.07 TB** one copy (within 1% of 18.25) / 54.2 TB with 3 copies |

**Scenario B (URL shortener preset):**
- Inputs: dau 1e8, reqPerUser **4.04**, R 100, readKB 1, writeKB **1.233**, peak 3, 1e5 s/day, 5 years, 3 copies.
- Results: avg 4,040; writes avg **40.00**; writes peak **120**; reads **12,000**; storage **9.0009 TB** one copy; egress 96 Mbps.

**Scenario C (rate limiter preset):**
- Inputs: dau 1e8, reqPerUser **1,000**, R 1, peak 1, retention 0. Cache in store mode with 1e8 items, hot 0.2, itemKB 0.05, cap 100K. Gateway cap **9,850**.
- Results: 1e6 req/s; cache ceil(1e6/60K) = **17**; counters 1e8 × 0.2 × 50 B = **1.00 GB** (1.5 GB memory); gateway ceil(1e6/(9,850 × 0.6)) = **170**.

**Formula descriptors** (`calc/formulas.ts`) take the form `{id, label, basis, template, evaluate(s) → {value, unit, substituted}}`. They drive the "i" popovers, the drawer and the challenge reveal.

---

## 4. Tick engine
- dt = 0.1 s simulated, at every speed.
- Feedback (retries, breakers, side-call failures) uses the previous tick's EWMA failure share `fEwma = 0.5·f_prev + 0.5·fEwma`.
- No RNG and no wall-clock reads, so runs are bit-for-bit deterministic.

### Traffic shapes, m(t), with P = peak × burst
Every non-flat shape peaks at exactly P.
- **flat:** 1.
- **daily:** `trough + (P−trough)·g(h)^k`, where `g = (1+cos(2π(h−peakHour)/24))/2`. k is solved by bisection so the daily mean is 1. Trough is at 04:00, peak at 20:00.
- **spike:** linear ramp to P over rampS, then `1+(P−1)e^{−s/τ}` with τ = decayS/5. Optional repeat.
- **ramp:** fromX → P over durationS, then holds.
- **custom:** points interpolated linearly, with optional repeat.

### Demand split (`stages/generate.ts`)
```
D = avg·m(t)·clientRetryAmp; W = D/(R+1); Rd = D−W; L = min(Rd, D·loginShare)
S = (Rd−L)·cacheableShare; Dy = Rd−L−S
conns = dau·concurrentShare·connsPerUser·m/P; RT = conns·msgsPerConn; H = conns/avgSessionS
```

### Routing: a DAG in topological order
```
clients, edgeNetwork, waitingRoom, cdn, rtEdge, gateway, identity, app, cache, queue, workers, replicas, primaryDb,
objectStore, auditLog, analytics, profileApi, partnerGateway, partnerApis, push, smsEmail, payments, llm, observability
```
Each class has a route template. `compile.ts` skips disabled non-endpoint hops (pass-through). A disabled endpoint sends its traffic to **Unserved**, and the card shows "would have arrived".

| Class | Template |
|---|---|
| staticRead | edgeNetwork → [WR gate] → cdn (hit ends) → gateway → app → origin (objectStore, or cache → replicas → primary) |
| dynamicRead | edgeNetwork → [WR] → gateway → app → cache (hit ends) → replicas → primaryDb |
| write | edgeNetwork → [WR] → gateway → app → primaryDb (1 − writesViaQueueShare) and app → queue → workers → primaryDb (writesViaQueueShare, acknowledged at enqueue); plus objectStore (blobShare) and auditLog |
| login | edgeNetwork → waitingRoom → gateway → identity (→ app → profileApi) |
| job | app → queue → workers → callsPerJob targets |
| realtime | edgeNetwork → rtEdge → queue → workers → delivered + callsPerRealtime targets |
| handshake | rtEdge → gateway |
| sync calls / events | app → profileApi / partnerGateway → partnerApis / llm; app, workers → analytics |

Off behaviour matches the spec for every card. App off forwards traffic without generating jobs or side calls. Clients off means zero demand. Observability off counts unserved on its own card only and never affects the success rate.

### Per-tick order
0. **Events:** failures and restores due, autoscaled nodes landing, breaker timers.
1. **Generate:** demand classes plus due client retries.
2. **Route and serve** in DAG order: `served = min(arriving, activeNodes × cap × degradation)`. Overflow goes into a buffer if the card has one; otherwise 429 (token bucket) or 503 Overloaded.
3. **Drain:** queue FIFO and waiting-room admits.
4. **Accumulate:** storage, memory and totals.
5. **Measure:** util, demand util, p50/p99, drops by reason, success rate, health, bottleneck. Autoscaling is evaluated here, and interval maxima are kept.

### Stage rules
- **edgeNetwork:** blocks `wafBlockRate` of traffic as 429 "WAF"; unlimited.
- **waitingRoom:**
  - Users per second L arrive and are admitted at `min(depth+L·dt, admitRate·dt)`.
  - Depth above maxQueue is rejected as QueueFull (users/loginShare requests).
  - Downstream session classes are scaled by admitted/L, so deferred users' requests are conserved.
  - The card shows depth, oldest age (FIFO cohorts) and wait = depth/admitRate.
- **cdn:**
  - Load = S; excess is Overloaded.
  - Hits = served × edgeHit × flush factor; misses go to the gateway.
  - Bandwidth is checked against gbpsPerNode × nodes. Util = max(request util, bandwidth util), and saturatedBy names the winner.
- **rtEdge:** accepted share `a = min(1, connCap/conns, bwCap/bw)`. Refused traffic is Overloaded. RT·a goes to the queue and H·a to the gateway. Memory = conns × memPerConnKB.
- **gateway:**
  - **Per-user limit:** U = dau·activeShare, r = D·60/U. Heavy users send m·r; normal users send `rn = r(1−h·m)/(1−h)`. Rejected = `U/60·[h·max(0,m·r−Lu)+(1−h)·max(0,rn−Lu)]` as 429.
  - Then the global token bucket, then shedding, then capacity.
  - Auth latency is added when auth is on.
- **Shedding:** if offered > T·cap, low priority is allowed `max(0, T·cap − high)` and high is allowed `min(high, cap)`. The shed amount is Overloaded "shed". A "Protecting the transaction" banner shows while shedding and high-priority success is ≥ 99%.
- **app:**
  - Applies capacity, shedding and bulkheads, then forwards reads and writes.
  - Creates jobs = `served·jobsPerRequest + writes·jobsPerWrite`. News-feed fan-out: `jobsPerWrite = avgFollowers + (hybrid?0:celebShare·celebFollowers)`.
  - Emits audit writes, events and sync calls. A failed side call fails the request, attributed to the caller.
  - **Booking:** `slotHoldsInCache` sends holds to the cache with a TTL, only `holdConfirmShare` of writes reach primary, and hotRowFactor is ignored.
- **cache:**
  - hit = `(store?1:cacheHitRate) × residency × memFit`, where memFit = min(1, usable/cacheMemB) and usable is 75% of node memory (LRU).
  - Residency drops to 0 on a flush and rises linearly back over the TTL.
  - Excess ops are Overloaded. Store mode absorbs writes. The cache starts warm.
- **queue** (`fifo.ts`):
  - A ring of up to 4,096 cohorts `{tEnq, write, job, rt}`. When full, adjacent cohorts merge deterministically.
  - In-rate above queue capacity is Overloaded.
  - Arrivals beyond maxSize are QueueFull, and the producer gets a "throttled" badge.
  - Drain bound = min(effective worker cap, the external limits remaining for the head's mix). Kafka mode: effective cap = min(workers, partitions) × cap.
  - Oldest age = t − head.tEnq. Wait = depth/drain.
- **workers:**
  - Writes go to primary (+ readsPerMsg to replicas). Jobs and realtime messages go to their targets; realtime counts as delivered.
  - With the queue off, overflow is Overloaded and calls over an external limit are 429.
- **replicas:** over capacity is Overloaded; the card shows lag.
- **primaryDb:**
  - util = `W/(nodes·cap/hotRowFactor) + Rpassed/(nodes·readCap)`; above 1 the excess is Overloaded.
  - Killing a single primary makes writes Overloaded for failoverDelayS. A replica is then promoted, and this is logged.
- **objectStore (unlimited), audit, analytics:** served, or Unserved when off. They feed storage.
- **externals:**
  - A token bucket with rate = limit and burst = limit × burstS; excess is 429. Then errorRate share becomes DependencyError.
  - partnerApis limit = count × 100.
  - LLM limit = min(limit, TPM/60/tokensPerCall), and its latency = latencyPer1k × tokens/1000.
- **observability:** Σ served × eventsPerRequest × sampling; unlimited.

### Latency
- Per hop: `p50 = min(base/(1−min(u,0.99)), timeoutCap)`.
- `p99 = k·p50`, with k = 3 when u < 0.7, rising linearly to 10 at u = 1.
- Queue hop: base + depth/drain. The waiting-room wait is shown separately.
- Path: p50 = Σ p50; p99 = Σ p50 + max(p99 − p50).
- The headline shows a rate-weighted average across paths. The UI labels all of this a teaching approximation.

### Resilience
- **Timeouts:** a piecewise-linear survival function `S(x)` built from p50 and p99 (0.5 at p50, 0.01 at p99, 0 at 2·p99). Timed-out share = S(timeout), counted as 504 against the caller. The caller's thread is held for min(latency, timeout).
- **Retries** (per caller edge, using the previous tick's failure share f):
  - Without backoff: attempts = `base·Σ_{k=0..N} f^k` in the same tick.
  - With backoff: retries go into a 512-slot ring per edge with delay `min(base·mult^{k−1}, max)` and deterministic jitter across [0.5d, 1.5d].
  - The edge label reads "×N retries", with a storm warning above ×2.
- **Circuit breaker:** a 100-slot window ring.
  - Closed → open when calls ≥ minCalls and failures exceed the threshold over windowS.
  - Open = CircuitOpen at 0 ms with no load on the dependency, for openS.
  - Half-open lets probeShare through for halfOpenS, then closes or reopens.
  - Every transition is logged. The edge icon is green, red or amber.
- **Bulkheads:**
  - Concurrency per dependency `C_d = rate·min(lat, timeout)`, plus core `served·cpuMs/1000`. Pool = nodes × threadsPerNode.
  - **Off:** if ΣC > pool, everything is scaled down ("pool exhausted", Overloaded).
  - **On:** each dependency gets pool/(n+1), so only the slow dependency fails. Fill bars appear in the drawer.
- **Autoscaling**, evaluated every evalEveryS:
  - **Dampening on:** scale out on the sustained average above outAbove with no nodes pending; new nodes land after scaleUpDelayS. Scale in below inBelow only after cooldownS.
  - **Dampening off:** acts on instantaneous util, ignores pending nodes, and removes nodes instantly, so it flaps.
  - **Flapping:** ≥ 4 reversals in 10 min. Badges and a node sparkline show it.
- **Failure injection:**
  - killNode: −1 active node.
  - killZone: −round(nodes/3) on cards with zones = 3.
  - slowDependency: ×10 latency and 20% errors for 300 s.
  - cacheFlush: residency drops to 0.
  - retryStorm: client retry {3, no backoff}.
  - Manual injections are recorded into `scenario.failures` with atS = t, so a saved file replays them.

### Storage with retention
- Per store: cumulative bytes Wc(t), sampled into an hourly ring. `storage = Wc(t) − Wc(t − retention)`. Retention 0 stores nothing.
- Retention is set per store. The simulated day is 86,400 s; in napkin mode the drawer notes the difference from the static figure.
- The storage chart overlays the static `storageAt` curve with a "retention reached" marker.

### Success rate and health
- Success rate = served/(served + rejected) over units that reached a terminal state; queued units are "pending". Both current-tick and cumulative values are shown.
- ε = 1e-9, and rejections below 1e-6 are clamped to 0, so "zero drops" is exact.
- **Health:** off = grey; idle; green ✓ when demandUtil < target; amber ! up to 0.9; red × above 0.9 or when the card itself rejects.

### Performance
- Struct-of-arrays, no allocation in tick, precompiled routes. Target ≤ 20 µs per tick.
- **Speeds in ticks per real second:**

  | Speed | Ticks per real second |
  |---|---|
  | 1× | 10 |
  | 1 day/min (1440×) | 14,400 |

  *User decision (overrides the spec's four speeds): only 1× and "1 day per minute" are offered; 10× and 60× were removed.*

- One day headless (864K ticks) in under 30 s, benchmarked. If the worker lags, the bar shows the actual speed.

---

## 5. Worker protocol
```ts
type ToWorker = {type:'init';scenario} | {type:'updateScenario';scenario;reason:'edit'|'whatIf'|'preset'}  // when paused/stopped, a dt=0 measure pass runs and a snapshot is posted
 | {type:'start'}|{type:'pause'}|{type:'resume'}|{type:'stop'} | {type:'step';ticks?} | {type:'setSpeed';speed:1|1440}
 | {type:'inject';failure} | {type:'restore';componentId} | {type:'skipTo';tS}
 | {type:'runHeadless';scenario;untilS;requestId} | {type:'snapshot'}
type FromWorker = {type:'ready'}|{type:'snapshot';s}|{type:'events';items}|{type:'status';status;actualSpeed;t}
 | {type:'headlessResult';requestId;summary;series}|{type:'error';message}
```
The loop uses a MessageChannel self-post. Each slice computes `owed = elapsed·speed·10 + carry` and runs as many ticks as fit in 8 ms. Snapshots are posted at ≤ 30 Hz and carry interval maxima.

---

## 6. UI design

### Layout (grid)

| Row | Contents |
|---|---|
| Control bar (48 px, #F1EFE8) | preset, Start, Pause/Resume, Step, Stop, speed 1× / 1 day per min (user decision: 10× and 60× removed), clock (day, time, elapsed), Reset to preset, Skip to…, Challenge, Interview, Share, Export/Import |
| Headline strip (64 px) | avg and peak req/s, reads and writes/s (peak, avg in small text), ingress and egress Mbps (peak), storage per day (avg), total storage (1 copy / × copies), **success rate** and live throughput, live p99, "Nodes ▾" list of needs/has. Every value has an "i" formula popover. |
| Main | inputs 280 px · canvas · drawer 360 px |
| Insights (140 px, collapsible) | bottleneck banner, challenge checks, guided challenge, compare runs, event log, because log, cost |

**Responsive:** below 1200 px the drawer becomes an overlay. Below 900 px the panels become tabs above the canvas (Inputs · Canvas · Details · Insights).

The **left panel** holds every global input. DAU uses a log slider plus a number box, all fields take unit-aware entry, and the napkin/exact toggle and traffic shape picker (mini preview; Custom opens a drag editor) live here.

### Canvas
- **Cards:**
  - health icon (✓ ! ×), title, on/off switch, two metric lines, a red drop pill, and a 2.5 px health-colour border;
  - off cards: grey #F4F4F4/#BDBDBD with "off · passing 3.0K/s", or "off · 120/s unserved" for endpoints;
  - per-card lines follow the spec metric table (app: in, R/W bar, util, p99, needs/has; queue: depth, oldest, fill, in/out; cache: hit, ops, memory; DB: writes, util, storage, needs (driver); externals: rate/limit, util, latency/errors);
  - Rejected sink: a stacked bar by reason plus totals.
- **Edges:** coloured by kind (reads #2F7BD8, writes #E8A21A, other #8a8a8a, replication dashed, rejected #E24B4A dashed). Each edge has a rate label, a retry amplification label, 504/s, and a breaker icon.
- **Dots** move with requestAnimationFrame via imperative `getPointAtLength`. Density = clamp(1 + 2·log10(rate), 0, 12); speed = 40 + 25·log10(rate). With reduced motion, stroke width shows the rate instead. React re-renders from snapshots at ≤ 30 fps.
- **Metrics table view:** an accessible alternative to the canvas.
- **When stopped**, the canvas shows the static plan at peak, labelled "planned (peak)".

### Drawer, sections in order
1. Header and toggle.
2. Settings and capacity (tooltip "enter the maximum, not the safe value"; "effective capacity at 60%"), type settings, edge resilience, shedding, bulkheads, notes on each default.
3. 60 s sparklines for every metric.
4. Formula with values.
5. Explain this card (what / when / trap; the text below).
6. Failure injection (manual or timed) and restore.
7. Autoscaling.
8. Rejected by reason and the storage chart.

### Explain-this-card text (`content/explain.ts`)

| Card | What | When | Trap |
|---|---|---|---|
| Clients | Users' devices sending requests along the traffic shape. | Always: it's the source. | Averages hide peaks; size for peak × burst. |
| Edge network | Provider edge (anycast, WAF, DDoS). | Public traffic, bots, attacks. | An "unlimited" edge doesn't make your origin unlimited. |
| CDN | Edge caches for cacheable reads. | Read-heavy, big static payloads, global users. | Only cacheable reads benefit; a purge is a thundering herd. |
| Waiting room | Admits users at a fixed rate, queues the rest FIFO. | Predictable spikes above a fixed downstream limit. | The admit rate must be under the weakest downstream limit; it trades errors for waiting. |
| Real-time edge | Holds long-lived connections. | Chat, presence, video. | Sized by connections and bandwidth, not req/s. |
| API gateway | TLS, auth, routing, rate limits, shedding. | Any exposed backend. | Every request pays its latency; per-user limits don't stop a global surge. |
| App services | Stateless business logic. | Always. | Scaling it pushes load onto the DB and external limits. |
| Queue | Durable FIFO buffer. | Async work, bursts, pacing to a limit. | Absorbs bursts, not sustained overload; lag is latency. |
| Workers | Queue consumers. | Work that needn't block the request. | Need spare capacity to drain backlog; they hit external limits too. |
| Cache | In-memory KV for hot reads and counters. | High R:W, repeat reads. | A flush sends full load to the DB; memory needs ×1.5. |
| Primary DB | System of record. | Durable, consistent data. | Replicas add no write capacity; storage can drive node count. |
| Replicas | Async read copies. | Reads beyond one primary. | Lag means stale reads. |
| Object store | Managed blobs. | Files and media. | Storage and egress cost; put a CDN in front. |
| Audit log | Append-only record. | Regulated actions. | Longest retention sizes the disks; never drop. |
| Analytics, search | Async ingest. | Queries that would hurt the primary. | Stale results; keep it off the sync path. |
| Observability | Metrics, logs, traces. | Always in production. | Volume scales with traffic; sample it. |
| Identity provider | External login. | Third-party sign-in. | Fixed logins/s; a 09:00 spike saturates it. |
| Profile data API | External user data. | Data owned by others. | Call it once per login and cache it. |
| Partner gateway/APIs | Partner integrations. | Integrations. | The per-client quota is below the sum of partner limits; batch calls. |
| Push | Push provider. | Alerts and campaigns. | Provider msgs/s; pace through a queue. |
| SMS and email | Messaging gateway. | OTPs and receipts. | Cost per message and throughput. |
| Payment network | Card/bank rails. | Money movement. | Hard 280/s; queue payments, use idempotency keys. |
| LLM provider | Hosted model API. | AI features. | Tokens/min binds before req/s; cost per call adds up. |
| Rejected | Every refused request. | Always. | A fast p99 can hide 20% rejections. |

### Style
- Font: Inter, falling back to system-ui; formulas in a monospace font; 13 px base; tabular numbers.
- Spacing: 4 px grid; 8 px radius.
- **Palette:**

  | Use | Hex |
  |---|---|
  | text | #1f1f1f |
  | muted | #6b6b6b |
  | lines | #8a8a8a |
  | blue cards (stroke / fill) | #378ADD / #E6F1FB |
  | green cards (stroke / fill) | #3B6D11 / #EAF3DE |
  | beige | #F1EFE8 |
  | health green / amber / red | #2E9E5B / #E8A21A / #E24B4A |
  | reason: rateLimited | #E8A21A |
  | reason: overloaded | #E24B4A |
  | reason: queueFull | #8E44AD |
  | reason: timedOut | #A0522D |
  | reason: circuitOpen | #34495E |
  | reason: unserved | #9E9E9E |
  | reason: dependencyError | #C2185B |

- Reason segments also get hatch patterns, so they don't rely on colour alone.

### Accessibility and keyboard
- Health is shown as colour, icon and text. Every metric is in an aria-label, the Metrics table and the drawer.
- An aria-live region announces bottleneck changes, at most once per 5 s.
- Contrast ≥ 4.5:1, visible focus rings.
- **Keys:** Space start/pause; `.` step; Esc stop/close; 1–2 speeds (1×, 1 day/min); arrow keys move between cards spatially; Enter opens the drawer; T toggles; +/− nodes; F failure menu; C challenge; ? help.

---

## 7. Controls and presets
- **Start** runs from the current state. **Pause/Resume** freezes and continues. **Step** advances 0.1 s while paused.
- **Stop** resets queues, waiting room, storage, memory, charts, breakers, autoscaled and killed nodes, totals and the clock. Settings and scheduled failures stay; manual injections are cleared.
- **Reset to preset** asks for confirmation if the scenario was modified. **Skip to** fast-forwards.

### Presets
All use 1e5 s/day, hit rate 0.8 and target utilisation 0.6 unless stated.

| Preset | dau, req/user, R, readKB, writeKB, peak, burst, ret, copies, conns | Shape | Key settings | Weak spot |
|---|---|---|---|---|
| Blank | Scenario A | flat | clients, gateway(1), app(4), primaryDb(1) | app 150%; primary takes reads |
| URL shortener | 1e8, 4.04, 100, 1, 1.233, 3, 1, 5, 3, 0 | daily | cdn 0.2/0.9; gateway 2; app 34; cache 1; replicas 1; primary 1; analytics | replicas 39% with the cache, **197%** without it |
| Rate limiter | 1e8, 1000, 1, 0.1, 0.05, 1, 1, 0, 1, 0 | flat | gateway cap 9,850 ×171, perUser 600/min; app 10K ×170; cache store 1e8 items 0.05 KB, **10 nodes** | cache 100% (needs 17) |
| Chat | 5e7, 20, 1, 2, 0.2, 3, 1, 5, 3, 1.5 | daily | rt share 0.2, 0.005 msg/s, **60 nodes**; queue 15 Kafka/60 partitions; workers 2000 ×70; primary 9; replicas 4; loginShare 0.01; push 0.1/msg | RT edge 15M connections vs 3M capacity |
| Video | 1e7, 6, 20, 5, 2, 3, 1, 1, 3, 1 | hourly spike, decay 600 s | rt share 0.1, 2 Mbps/conn, 10 Gbps/node, **40 nodes**; loginShare 0.05 | 2 Tbps vs 400 Gbps (connections only 50%) |
| Distributed cache | 1e7, 100, 9, 1, 1, 1, 1, 0, 1, 0 | flat | gateway off; app 5K ×4; cache store 5e7 × 1 KB, **1 node** 16 GB | 15 GB needed vs 12 GB usable, so 20% misses become Unserved |
| Notification | 1e7, 2.4, 1, 1, 0.5, 5, 2, 1, 3, 0 | spike 10:00 | jobsPerWrite 2.3; writesViaQueueShare 100%; queue 1e6; **workers 14**; push limit 5,000 (quota note); sms 0.05, partner 0.02 | queue 3,960/s in vs 2,800/s drain, then backpressure |
| News feed | 2e8, 50, 100, 5, 1, 3, 1, 5, 3, 0 | daily | cdn 0.5; app 560; fanout 100 + celeb 1e-4 × 2e7, hybrid off; queue 40; workers 5K ×120; cache 2; replicas 10 ×50K | celebrity fan-out pushes workers far above 100% (hybrid fixes it) |
| File storage | 1e7, 20, 10, 2000, 2000, 3, 1, 5, 3, 0 | daily | cdn 0.8, origin objectStore, **1 node** 40 Gbps; blobShare 1; gateway 2 | CDN 70 Gbps vs 40; storage 66 PB; egress ~87 Gbps |
| Grant payout | 3e6, 8, 7, 4, 2, 10, 2, 7, 3, 0 | spike 09:00, start 08:50 | loginShare 0.125; **WR off** (admit 200, max 500K); cdn 0.3; gateway 1 (60/min); identity 300/s, 100 ms, timeout 2 s; app 10; jobsPerWrite 1, auditPerWrite 1; carriesWrites; queue 2e6; workers 6; payments 1 + push 1 per job; payments 280; cache 1; replicas 2; primary 1; audit 1 | identity 200% at 09:00; payments backlog |
| Clinic booking | 3e5, 15, 9, 4, 1, 10, 3, 7, 3, 0 | spike 08:00 | loginShare 1/15; WR on, admit 60; identity 300; primary hotRowFactor 40; holds off; cache 450K slots | 90 writes/s vs 75 on hot rows |
| AI helpline | 5e5, 20, 4, 2, 4, 3, 1, 1, 3, 1 | daily | rt 0.1 (50K sessions), 0.01 msg/s; queue 1e5; workers 10; llm 1 per msg, 50/s, 1,500 tokens, 2M TPM (22/s effective); partner 0.1; loginShare 0.05 | LLM 500 vs 22/s; queue fills; ~$1.50/s |

- The enabled-component matrix follows the spec exactly, except that payout ships with the waiting room off.
- "Queue + workers" maps to both cards. "Notifications" maps to push + smsEmail.
- **"External APIs" per preset:**

  | Preset | External APIs switched on |
  |---|---|
  | Notification | partnerGateway, partnerApis |
  | Payout | payments |
  | Booking | partnerGateway, partnerApis |
  | AI | llm, partnerGateway, partnerApis |

- `presetsWeakSpot.test.ts`: at peak, only the weak-spot card is red.

### Grant payout proof
Logins `L = 30·m(t)` peak at 600/s.

**Waiting room off:**
- Identity sees 600/300: 300/s get 429. *(Updated to match the engine: external latency no longer inflates at the quota — the limit is enforced by 429s — so there are no 504s here; the earlier draft expected about 150/s.)*
- Queued writes are acknowledged at enqueue: the headline p99 counts only the queue's enqueue latency, not its backlog, so it stays under 1 s while the backlog grows.
- Saturated from about 09:00:15 to 09:09, roughly 73K refused.
- Payments queue backlog grows (560/s drain vs 1,200/s in).

**Waiting room on (admit 200 users/s):**
- Downstream is at most 1,600 req/s.
- Identity at 66.7%: p50 300 ms, p99 900 ms, 2·p99 below the timeout, so no timeouts.
- The WR queue peaks at about 144K users (under the 500K max) and clears by about 09:40.
- App at 22%. Gateway: per-user rate 0.32/min (heavy users 3.2) against a 60/min limit, so no 429s.
- Queue in 400/s vs a 560/s drain bound. Payments at 71%.
- **Zero rejected.**

### Teaching demos
All use Scenario A inputs, flat shape, Blank components + cache + replicas + profileApi. App: 10 nodes, `profileApi` 0.15 calls/request (150/s vs a 200 limit, 80 ms), timeout 1 s, pool 200/node.

1. **Retry storm:** 3 retries, no backoff, breaker off. Slow dependency injected at 00:01. Amplification reaches about ×2.3, 429s appear, the app pool fills (20 threads/node, see R2), and success falls to about 70%. *Engine-measured; the original "below 40%" is not reached by the fluid model.*
   - **Step 2, backoff on:** exponential backoff with jitter plus a retry budget (retries ≤ 20% of new calls per tick, the excess fails at once). Peak amplification ×1.2; retries no longer hold threads (R2), so the pool recovers and success stays about 93%.
2. **Breaker saves the day:** the same with the breaker on. It opens about 10–25 s after injection (the window must first see ≥ 50% failures), then only the 15% of requests that need the profile fail fast (success 85%), and half-open probes show in the event log.
3. **Flapping autoscaler:** app autoscale on (2–40 nodes, 120 s delay), dampening off, with a ±25% 5-minute wave. It flaps (≥ 4 reversals in 10 min). Turning dampening on steadies it.

---

## 8. Educational features
1. **Challenge mode:**
   - Derived numbers and node recommendations are masked.
   - The learner estimates avg and peak req/s, writes/s and reads/s at peak, egress, storage (one copy and with copies), and nodes for 3 cards.
   - Unit-aware parse; tolerance ±5/10/25% (default 10%).
   - Check marks each ✓ / ~ / ✗ with the signed error and the substituted formula. Logic lives in the pure `checkEstimates()`.
2. **"Because" prompts:** turning a card on asks for a reason. The session log `{wallTime, simT, action, componentId, reason, keyMetrics}` exports as Markdown or JSON.
3. **Bottleneck finder:**
   - The first saturated hop (demandUtil ≥ 1 or dropping) on the busiest route; otherwise a warning for the highest card above 0.9.
   - It states what saturated, and two fixes from `content/fixes.ts` with numbers from what-if calls to `calc/loads.ts`. Example: replicas → "add N replicas" / "turn on the cache (80% hit → X%)".
4. **Explain this card:** see §6.
5. **What-if sliders:** updateScenario at most 10/s while dragging, numbers tween over 300 ms.
6. **Compare runs:** a RunRecord holds a scenario and summary (peak p99, drops by reason, success rate, nodes, storage, peak queue, cost). Runs are shown side by side with Δ and a settings diff, and can be re-simulated headless to the same time.
7. **Guided challenges:**
   - Spec: `{presetId, level, setup?, limits?, window, conditions[]}`. A headless evaluator returns pass/fail per condition.
   - **Payout:** open the gates (zero drops, identity < 0.7) / pay everyone (oldest message < 120 s with ≤ 8 workers) / double SMS (burst ×4, p99 < 2 s, ≤ 12 app nodes).
   - **URL shortener:** cache off with ≤ 5 replicas / cache flush survived with ≤ 3 replicas / peak ×10 under a cost cap.
   - **Booking:** survive 08:00 with zero drops, p99 < 500 ms, ≤ 12 app nodes / primary < 0.6 without adding primaries / identity slow, success ≥ 95%.
   - Every other preset gets three: size it, survive a failure, stay under a cost or node cap.
8. **Interview mode:** a 45:00 timer with phases 5 / 5 / 15 / 13 / 7 and a prompt per phase. It ends with a four-part closing summary saved to the log.
9. **Cost lens:**
   - Monthly cost = nodes × hourly price × 730 + storage GB-month + egress + external calls + observability.
   - Default prices: gateway 0.20, app 0.10, queue 0.25, workers 0.10, cache 0.35, primary 1.00, replicas 0.80, analytics 0.50, rtEdge 0.30 per node-hour; CDN egress 0.02/GB; object store 0.023/GB-month + 0.09/GB egress; audit 0.03/GB-month; SMS 0.0075; payments 0.01; identity 0.001/login; LLM 0.002 per 1K tokens.
10. **Units guard:** `Quantity {value, unit, basis}`; every number renders through `<QuantityText>` with avg/peak tags. A lint rule bans raw numbers in JSX.

## 9. Persistence
- **localStorage:** `sds:v1:scenario` (autosaved, debounced 500 ms), `runs` (last 20), `log`, `prefs`.
- **JSON export/import:** `{schemaVersion, scenario}`, checked with zod and `migrate.ts`.
- **Share by URL:** `#s1=` + base64url(deflate-raw) via `CompressionStream`. Warns above 8,000 characters. Runs and logs never go in the URL.

## 10. Testing strategy
- **Unit tests:**
  - throughput, bandwidth, storage: A, B and C within 1%; retention flattening; retention 0; exact-mode seconds per day.
  - nodes: C cache 17, gateway 170; primary storage driver.
  - cache: 1.00 GB counters; memFit.
  - loads: pass-through.
  - traffic: daily mean 1, max P.
  - formulas: substituted text equals the value.
  - presets: B and C within 1%; enabled matrix; weak spot.
  - challengeCheck, units, share round trip.
- **Engine tests:**
  - `passthrough` (every component off; endpoints count unserved), `capacityEdit` (changes within one tick, also while paused);
  - `queue` (grows, hits max, QueueFull with throttled producer, drains FIFO, Little's law);
  - `rejected` (reasons sum to the total, success rate);
  - `storage` (grows, then flat);
  - `rateLimit`, `breaker`, `retry`, `autoscale`, `shedding`, `bulkhead`, `timeout`, `failures`;
  - `toggleVisible` (rate limit, breaker, backoff and dampening each change metrics);
  - `controls` (fake clock: start, pause, step 0.1 s, stop resets, speeds 10 / 14,400 ticks per second — the two speeds kept by user decision);
  - `payout` (without the WR identity ≥ 1 with 429s at 09:01; with it, zero drops 08:50–10:30);
  - `determinism` (JSON round trip gives identical snapshots after 36K ticks);
  - `bottleneck`;
  - `perf.bench` (tick p99 < 1 ms; 864K ticks < 30 s).
- **Playwright smoke:**
  1. Headline shows 1,000 / 3,000 / 29.7 / 238 Mbps / 18.1 TB.
  2. Start, Pause, Step, Stop.
  3. Payout preset: skip to 09:02 and identity is red; turn on the waiting room and success is 100%.
  4. Open the drawer.
  5. Challenge mode check.
  6. Export and import JSON; the headline is unchanged.
  7. Keyboard walk through the cards.

## 11. Milestones and traceability

| # | Milestone | Done when |
|---|---|---|
| 1 | Calculation core | model, calc, formulas, A–C tests green, URL and rate-limiter preset inputs |
| 2 | Tick engine in a worker | stages, pass-through, overflow, FIFO and WR, rejected by reason, storage retention, latency, protocol and loop, determinism, bench |
| 3 | Canvas and cards | SVG layout, panels, health, dots, labels, Rejected sink, drawer basics, Metrics table |
| 4 | Controls and presets | control bar, speeds, clock, Skip to, shapes, 11 presets + Blank, demos, persistence and share |
| 5 | Resilience | rate limit, shedding, timeouts, retries, breaker, bulkheads, backpressure, autoscale, failure UI |
| 6 | Educational | challenge, because log, bottleneck finder, compare runs, guided challenges, interview, cost lens, units guard, Playwright |

| Acceptance criterion | Design | Tests |
|---|---|---|
| Defaults: 1,000 / 3,000 / ~30 writes / ~240 Mbps / 18.25 TB | §3 A, §6 | throughput, bandwidth, storage, e2e |
| URL and rate limiter reproduce B and C within 1% | §3, §7 | presets, nodes, cache |
| Off = pass-through; endpoints = unserved | §4 routing | passthrough, loads |
| Nodes/capacity edit changes util and colour within one tick | §4, §5 | capacityEdit |
| Queue grows, reaches max, rejects, drains FIFO | §4 queue | queue |
| Rejected sink by reason; success rate drops | §4, §6 | rejected, e2e |
| Storage grows to retention, then flat | §4 storage | storage |
| Rate limit, breaker, backoff, dampening act visibly | §4, §7 demos | rateLimit, breaker, retry, autoscale, toggleVisible |
| Start/stop/pause/step and 2 speeds (user decision; the spec had 4) | §5, §7 | controls, e2e |
| Payout saturates without the WR, zero drops with it | §7 proof | payout, e2e |
| Challenge mode marks estimates and shows formulas | §8.1, §3 | challengeCheck, e2e |
| JSON save/reload gives the same results | §4, §9 | determinism, share, e2e |

## Reviewer amendments (these override the sections above)

### Blocking, all adopted
- **B1. CDN origin.** The default is `cdn.origin = 'app'` (misses go app → cache → replicas → primary). `'objectStore'` is set only in Files, Chat, Video and Feed, where the object store is on. New test: every preset's origin is an enabled endpoint.
- **B2. Resilience defaults table** (add to §2):
  - internal edges: `timeoutMs: null` (no timeout, no latency cap);
  - edges to externals: 2,000 ms;
  - every edge: `retry.max = 0` and the breaker off;
  - every external: `errorRate = 0`.

  New test: payout with the waiting room on has zero 504s.
- **B3. Cache memory.**
  - **cacheAside mode:** the hit rate equals the global input. Memory is advisory only: the panel shows "297 GB of 12 GB, needs 25 (memory)", but hits are not reduced and the card doesn't go red.
  - **store mode** (Rate limiter, Distributed cache): memFit applies.
  - **Overridden by the user's decision (later):** memory is realistic in both modes. memFit = min(1, usable ÷ hot-set memory) scales the hit rate (cacheAside: cacheHitRate × residency × memFit; LRU approximation), misses go to replicas/primary, and memory demand (needed ÷ usable) drives utilisation, so a hot set that doesn't fit is red with saturatedBy "memory" and fixes "add N cache nodes (memory)" / "lower the hot share or the item size". Defaults changed so caches fit: `items` defaults to one object per daily active user (was reads per day), `nodeMemGB` to 64. Feed uses hotShare 5%; File storage caches 2 KB metadata items. Distributed cache keeps 16 GB nodes and its memory weak spot.

  New test: memFit = 1 for every preset except Distributed cache.
- **B4. Full node table per preset.** `presets/*.ts` lists `{nodes, capacity}` for every enabled card. Each is sized so non-weak-spot cards stay below 90% at peak. Specific values:

  | Preset | Values |
  |---|---|
  | Chat | loginShare 0.005, push 0.005 per message, app 100, gateway 7 |
  | Feed | gateway 28 |
  | AI | rtEdge 2 |
  | Video | app 6 |
  | Files | app 7 (gateway 4, see R6) |
  | Notification | app 8 |

  The weak-spot test becomes "red cards ⊆ the allowed set for that preset":

  | Preset | Allowed red cards |
  |---|---|
  | Payout | identity, payments |
  | Feed | workers, queue |
  | AI | llm, queue |
  | Others | only the weak-spot card |
- **B5. Storage criterion.**
  - Retention fields take fractional values with a years/days/hours unit switch (minimum 1 h). The engine keeps retention in seconds.
  - Engine test: retention 1 h, run 2 h headless (72K ticks). Storage grows, then stays flat within ±1%.
  - A guided step demonstrates it with retention 1 day at 1 day per minute.
- **B6. Visible rate limiting.**
  - The gateway gets an explicit `rateLimit.enabled` switch (per-user and global).
  - **Demo 4, "Rate limit on/off":** Blank + cache + replicas; spike with burst ×2 (6,000 peak); global limit 4,500/s with burst 4,500 (app capacity 5,000/s).
    - On: about 1,500/s get 429, and the app holds at 90% with no drops.
    - Off: the app returns 503s.
  - Demo 1 gets a "turn backoff on" step. Pass check: peak amplification falls below ×1.5.
- **B7. Card fit.** Card positions are scaled uniformly (x × 1.3, y × 1.8 from the SVG). Each card has two levels of detail:
  - **Always shown:** icon, title, toggle, primary rate, a utilisation bar with %, and a drop pill.
  - **At zoom ≥ 1.5× or on hover/focus:** adds the R/W bar, p99, needs/has and a sparkline.
  - Everything is always in the drawer and the Metrics table.

### Recommended, adopted
**Numbers and preset values**
- **R1.** Keep 18.07 TB. The strip shows "18.1 TB (1 copy, avg)"; the popover shows the napkin 18.25 TB. Unit test: within 1% of 18.25.
- **R2.** Demo 1: `threadsPerNode: 20` (engine-calibrated; 40 leaves room for every slow attempt), and only synchronous retries without backoff hold the thread across attempts. The pool is then exhausted (≈ 150 × 2.3 × 0.9 s ≈ 310 > 200), so success falls to about 70%.
- **R3.** Drawer notes on the calibrated inputs (req/user 4.04, write KB 1.233, gateway cap 9,850): "calibrated to reproduce cheat-sheet Scenario B/C".
- **R4.** Notification: queue `maxSize: 100000`, so the preset actually reaches QueueFull and backpressure.
- **R5.** Rate limiter: 8 cache nodes (125%), so drops are visible.
- **R6.** Gateway bandwidth counts toward utilisation; Files uses 4 gateway nodes.

**Engine rules**
- **R7.** Analytics and observability unserved is counted on their own card only. Audit unserved counts against the success rate.
- **R8.** Hot updates: a parameter change patches in place. A toggle recompiles routes but keeps queues, storage, breakers and totals, keyed by component id.
- **R9.** Manual injections are written into `scenario.failures` (so export replays them). Stop clears only manual injections.
- **R10.** Dependency error (502) is kept and shown as an extension in the legend.
- **R11.** Primary storage sizing uses one copy per primary. A storage shortfall affects "needs N (storage)" only, never health or drops.
- **R12.**
  - Queue retentionH: messages older than it expire as TimedOut (504).
  - DB poolSize: display-only connections.
  - zones = 3 for gateway, app, cache, replicas, queue, workers and rtEdge; zones = 1 for primary.
  - A waiting room with loginShare = 0 passes traffic through.
- **R13.** The daily curve peaks at peak × burst (documented in the drawer). P ≤ 1 falls back to flat. Daily presets start at 19:30.
- **R14.** First load is Blank with Scenario A. While stopped, the success rate shows the static plan, labelled "planned".

**Canvas**
- **R15.** Reject arrows run in the column gutters (x 186–196 and 348–358), and only active ones are drawn. App→external lines are offset 6 px from the workers' lines. Add a clients→edgeNetwork link.
- **R16.** The custom-curve editor gets a keyboard-editable points table.

**Cut to reduce risk**
- **R17.**
  - No lint rule against raw numbers in JSX.
  - Guided challenges fully specified for Payout, URL and Booking; the other presets use the template (size it / survive a failure / stay under a cap).
  - Compare-runs re-simulation is deferred.
  - Queue cohorts use fixed 1 s buckets.

### Implementation notes for milestones 5 and 6 (user decisions and deviations)
- **Insights** is docked at the bottom: a 32 px bar (bottleneck banner, collapsed by default) that expands to 35vh with tabs Bottleneck, Events, Challenge, Guided, Compare, Cost, Log. Interview mode lives in the Challenge tab; its timer also shows in the control bar.
- **Resilience UI:** clicking an edge with resilience settings opens the caller's drawer with that edge's editor expanded. Edge labels read "×N retries" and add "⚠ storm" above ×2; the Bottleneck tab lists storms and "Protecting the transaction" (per-priority bars from `highSuccess`). The gateway card shows the global rate-limit bucket. The drawer's "Resilience now" section shows thread-pool fill per dependency and shedding by priority.
- **Queue, workers or waiting room with no input** show "nothing routed here", and the drawer offers one-click fixes (route writes through the queue, add async jobs, set a login share).
- **Writes via the queue (schema v2):** `app.writesViaQueueShare` (0–100%, default 0) replaces `queue.carriesWrites` (v1 true → 100%, false → 0). That share of writes goes app → queue → workers → primary and is acknowledged at enqueue; the rest goes app → primary. The write-path latency weights enqueue vs primary latency by the share. Edited in the App services drawer (slider + number) and shown linked in the Queue drawer. Jobs per request/write stay separate follow-up work.
- **Read and worker shares:** `primaryDb.primaryReadShare` (0–100%, default 0; read-your-writes reads go to the primary at readCapacityPerNode, the rest to replicas; replicas off = all to the primary). `workers.primaryWriteShare` (default 100%) of queued writes are written to the primary, the rest complete at the workers; `workers.primaryWritesPerJob` (default 0) lets async jobs write to the primary (follow-up work, not request units). app→primary carries writes + direct reads; workers→primary carries worker writes, job writes and direct reads. No preset changed.
- **Workers pull from the queue:** behind an enabled queue the drain bound holds every worker limit (consumers × per-worker rate, thread pool = threads ÷ hold time per message using the previous tick's latencies, bulkhead shares, external limits). Workers never reject there; the excess stays in the queue. Workers' demandUtil = drained ÷ capacity (≤ 1); draining a backlog is amber ("100% · draining backlog N"), never red. A growing backlog is reported as the queue bottleneck with its drain limiter (worker capacity, thread pool, or an external), after any card that is saturated or rejecting. Queue off: overflow is rejected at the workers as before. Push's weak spot is now the queue backlog; allowed-red for Push and Feed is the queue only.
- **Off cards on the canvas:** edges touching an off card have no label and no hit area; pass-through routes are faint, dashed and unlabelled. Reject arrows from off cards remain only for endpoints counting unserved traffic.
- **Card tooltip:** an HTML overlay (max 280 px, wrapping, grows with content) beside the card, flipped left or up to stay in the canvas; the Rejected card has one too.
- **Cost lens:** stable basis (acceptance review). Nodes are priced as provisioned (time-weighted node count over the run when autoscaling) × $/h × 730. Calls, egress and events are priced at one day's volume (average rate × 86,400 s, the integral of the traffic shape) × event days per month (default 30, Payout 1, Booking 22; editable). A "worst case: a month at peak" toggle prices 30 days at the peak rate. Compare runs and guided cost caps use this basis. Object store and audit storage use 30 days of data. Observability has no spec price; $0.50 per million events is assumed and stated in the UI.
- **Guided challenges:** windows are simulated seconds from the preset's start (payout 0–6,000 s, URL 0–2,400 s, booking 0–1,500 s, templates to 5 min past the preset's peak). Node limits are checked as conditions. "Stay under a cap" templates compare with the unmodified preset's peak monthly cost (×1.5; URL level 3 uses ×3). Only payout level 1 is verified solvable by a test (fails with the waiting room off, passes with it on).
- **Challenge mode** masks the derived headline numbers, node recommendations, fixes and formulas. The three node estimates are for the first three enabled cards among app, gateway, replicas, primary, cache, workers, CDN, real-time edge and queue.
- **Units guard:** headline numbers render through `QuantityText` (with a 300 ms tween); no lint rule (R17). Compare-runs re-simulation stays deferred (R17).

## Verification (end to end)
- `pnpm install && pnpm typecheck && pnpm lint && pnpm test && pnpm bench && pnpm build`.
- `pnpm e2e` (Playwright smoke).
- `pnpm dev`, then a manual check with the Playwright MCP browser: defaults headline; toggle each card; payout with and without the waiting room; the three demos; export and import.

### User decision: "because" prompts are opt-in
The "because" prompt (§8.2) no longer appears every time a card is turned on. It is asked in challenge mode and interview mode, or always when the learner ticks "Ask why when I turn a card on" in the Log tab (saved in `localStorage` as `sds:v1:askBecause`). Otherwise turning a card on or off is just recorded in the session log.

- **App sync calls to every external.** `app.settings.syncCalls` covers all callable externals (missing keys = 0). New call edges app→identity/push/smsEmail/payments carry resilience, bulkhead pools and wanted vs served like the others; `syncCalls.partnerApis` goes through the partner gateway, as workers' direct partner calls do. App→external lines run in their own lane at x 530 (6 left of the workers' 536) and enter each card 6 above the workers' line; they are drawn only while calls are wanted. Scenarios saved without the new edges get them added on load.

- **Reject routing (supersedes R15's gutter lanes).** System cards leave their right edge at 70% height into dedicated reject trunks — x 186 (column 0), x 353 (column 1), x 508 (column 2 and the wide cards); the top row's left/middle cards run under the row at y 210 to the right trunk, since the gateway spans the width. The left/middle trunks drop to a bus at y 495 that joins the right trunk; the right trunk enters the Rejected box once, at its left side (one arrow). External cards keep their bus on the right and enter from the right. No other edge uses these lines (`tests/unit/rejectRouting.test.ts`), and edge labels avoid them.
