# System design load simulator: specification

Dec 4, 2026 · Mikael

## Purpose and learning goals

A single-page web app that turns the superset reference architecture into a live load simulator. The learner sets traffic inputs, switches components on and off, edits their capacity, then presses Start and watches load flow layer by layer, so napkin numbers become something they can see and break.

**Who it is for:** engineers preparing for system design interviews, and leads teaching capacity planning.

**After 30 minutes with it, a learner should be able to:**

1. Turn DAU, requests per user, read:write ratio and payload into average and peak req/s, bandwidth and storage, and check them against the simulator.
2. Explain why each component exists, by switching it off and watching what breaks.
3. Size a component (nodes, memory, partitions, consumers) so that utilisation stays under 60% at peak.
4. Tell a burst from sustained overload: a queue absorbs the first and grows without limit under the second.
5. Trace a bottleneck to the first saturated component, and name the fix (cache, replica, partition, waiting room, queue).

## Screen layout

One screen, five regions: inputs on the left drive everything, the canvas in the centre shows load moving through the architecture, and the drawer on the right explains whichever card is selected.

![Screen layout: 5 regions, example cards](images/screen-layout.png)

The canvas uses the superset diagram's layout and colours (request path, data, external), so the learner's mental model and the simulator match. On narrow screens the side panels collapse into tabs above the canvas.

## Canvas: the superset architecture

The canvas always shows the same superset of components; a preset or the learner decides which are on. Blue cards are the request and compute path, green cards hold data, the right-hand column holds external systems with fixed limits, and every refusal flows to the Rejected sink.

![Superset architecture: 14 system cards, 7 external, 1 rejected sink](images/superset-architecture.png)

Cards keep these positions in every preset, so the learner builds one mental map; a switched-off card stays in place, greyed, passing its traffic straight through.

## Global inputs

Every number on screen derives from these inputs; changing one recalculates the whole system instantly, even while the simulation is stopped. Defaults reproduce Scenario A from the cheat sheet (10M DAU, 1,000 req/s average).

| Input | Unit | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| Daily active users (DAU) | users | 10,000,000 | 1K to 1B | Log-scale slider plus a number box |
| Requests per user per day | req | 10 | 1 to 1,000 | Includes calls per action (login, view, submit) |
| Read:write ratio | R:1 | 100 | 1 to 10,000 | Writes = total ÷ (R + 1) |
| Read payload | KB | 10 | 0.1 to 10,000 | Response size, drives egress bandwidth |
| Write payload | KB | 10 | 0.1 to 100,000 | Stored item size, drives storage and ingress |
| Peak factor | × | 3 | 1 to 20 | 2–3 for normal days, 10 for events |
| Burst factor | × | 1 | 1 to 5 | Extra spike on top of peak (e.g. ×2 after an SMS blast) |
| Seconds per day | s | 100,000 | fixed or 86,400 | Toggle: napkin (10⁵) or exact |
| Retention | years | 5 | 0 to 20 | 0 = data expires (e.g. rate-limit counters) |
| Copies | × | 3 | 1 to 5 | 1 primary + replicas; object storage uses its own setting |
| Cache hit rate | % | 80 | 0 to 99 | Applies where a cache sits on the read path |
| Target utilisation | % | 60 | 30 to 90 | Headroom used when recommending node counts |
| Concurrent connections per user | conns | 0 | 0 to 3 | For real-time designs (chat, video) |

**Derived headline numbers**, shown in a strip at the top and recalculated live: average req/s, peak req/s, reads/s and writes/s at peak, ingress and egress Mbps at peak, storage per day, total storage over the retention period (one copy and with copies), success rate, and recommended node counts per component.

## Components

The canvas holds the components of the superset architecture. Each one has an **on/off toggle**, a **node count**, a **per-node capacity** in the same unit as its load, and its own type-specific settings. Every value is editable inline on the card or in a side drawer.

| Component | Load unit | Default per-node capacity | Type-specific settings |
| --- | --- | --- | --- |
| Clients | req/s generated | – (source) | Traffic shape (see Controls) |
| CDN | req/s | 50,000 | Cacheable share of reads (%), edge hit rate (%) |
| Waiting room | users/s admitted | set by admit rate | Admit rate (users/s), max queue length, average wait shown |
| Real-time edge | concurrent connections | 50,000 per node | Messages per connection per second |
| API gateway | req/s | 10,000 | Rate limit per user (req/min), auth on/off |
| App services | req/s | 500 | CPU ms per request, memory per request (KB) |
| Queue | msgs/s in and out | 10,000 | Max size (messages), retention, partitions (Kafka mode), FIFO always on |
| Workers | msgs/s | 200 | Processing time per message (ms), batch size |
| Cache | ops/s | 100,000 | Memory per node (GB), item size, TTL, eviction (LRU) |
| Primary DB | writes/s | 3,000 | Storage per node (TB), connection pool size |
| Replicas | reads/s | 5,000 | Replication lag (ms) |
| Object store | req/s | unlimited (managed) | Storage class; copies fixed at 1 (managed durability) |
| Audit log | writes/s | 5,000 | Append-only; retention |
| Analytics, search | events/s | 20,000 | Ingest delay (s) |
| Observability | events/s | unlimited | Sampling rate (%) |

External dependencies (identity provider, notifications, partner APIs, payments, LLM) are described in **External systems** below.

**On/off toggle:** **On** = the component calculates with its own parameters (capacity, hit rate, buffering, latency, limits). **Off** = **pass-through**: it forwards everything it receives, unchanged, to the next component, adding no capacity limit, no cache hits, no buffering and no latency. The card goes grey, shows the rate passing through, and the next component downstream takes the full load, so the learner sees exactly what the component was absorbing:

- **CDN off:** every read passes to the gateway.
- **Waiting room off:** the full spike passes to the gateway and identity.
- **Gateway off:** requests pass to the app with no rate limiting or auth.
- **Cache off:** a 0% hit rate, so every read passes to replicas.
- **Replicas off:** reads pass to the primary.
- **Queue off:** messages pass straight to the workers at the arrival rate, with no buffering, so the workers see the spike.
- **Workers off:** jobs pass to their targets (DB, notifications, external) with no processing limit.
- **Endpoints off** (primary DB, object store, audit log, external systems): traffic passes to a sink and is counted as **unserved**. The card shows what would have arrived.

**Defaults are teaching values, not vendor specs.** The drawer shows each one with a short note, and the learner is told to replace it with measured numbers.

**Capacity vs target utilisation:** per-node capacity is the 100% ceiling, the rate at which a load test makes a node fail. The 60% target utilisation is applied on top of it, never baked in:

- **Sizing:** nodes needed = peak ÷ (capacity × 60%).
- **Health colour:** green below 60%, amber 60–90%, red above 90%.
- **On the card:** an "effective capacity at 60%" line.

Entering a capacity that is already at 60% would count the headroom twice, so the field's tooltip says "enter the maximum, not the safe value". Above 100%, the excess is queued or rejected.

## External systems

External dependencies are separate cards outside the system boundary, because their limits are set by someone else and can't be scaled by the learner, only respected. The names are generic, so the simulator fits any organisation.

| Card | Called by | Default limit (editable) | Parameters |
| --- | --- | --- | --- |
| Identity provider | Gateway, on login | 300 logins/s | Latency, error rate, session length |
| Profile data API | App, after login | 200 calls/s | Latency, fields per call |
| Partner API gateway | App or workers, to partner APIs | 500 calls/s | Latency added, quota per client |
| Partner APIs | Through the partner gateway | 100 calls/s each | Latency, error rate, batch vs real-time |
| Push notification service | Workers | 1,000 msgs/s | Delivery delay, opt-in share |
| SMS and email gateway | Workers | 500 msgs/s | Delivery rate, cost per message |
| Payment network | Payment workers | 280 payments/s | Settlement delay, failure rate |
| LLM provider | App or workers | 50 req/s, tokens per minute | Latency per 1K tokens, cost per 1K tokens |
| Edge network | In front of everything | Unlimited | Edge hit rate, WAF block rate, waiting room |

**Every external card enforces its limit:** traffic above the limit is rejected (HTTP 429) or queued only if the caller has a queue. Its latency and error rate feed the timeout, retry and circuit-breaker behaviour described in Resilience mechanisms. External cards can't be scaled. The only fixes are to call them less (cache, batch, a waiting room) or to raise the quota, which the learner sets as a deliberate choice with a note.

## Per-component panel

Every card shows a compact live panel. The colour of the card's border is its health: green under the target utilisation, amber up to 90%, red above 90% or dropping requests. Clicking a card opens the drawer with the full numbers and a 60-second sparkline of each metric.

| Metric | Shown as | Applies to |
| --- | --- | --- |
| Throughput in / out | req/s, with a small sparkline | All |
| Read vs write split | Two-colour bar plus reads/s and writes/s | Gateway, app, cache, DB, replicas, object store |
| Utilisation | % of nodes × per-node capacity | All with a capacity |
| Memory used | GB used of GB available | Cache, app, real-time edge, queue |
| Storage used | GB or TB, growing over simulated days | Primary DB, object store, audit log, analytics |
| Bandwidth | Mbps in and out | CDN, gateway, object store, real-time edge |
| Latency | p50 and p99 in ms | All on the request path |
| Errors and drops | req/s rejected (429, 503, timeouts) | All |
| Queue depth | Messages waiting, oldest message age, fill % of max size | Queue, waiting room |
| Hit rate | % | CDN, cache |
| Connections | Open connections | Real-time edge, DB (pool) |
| Recommended nodes | "needs 7, has 4" | All scalable components |

Arrows between cards animate with dots whose speed and density follow the req/s on that edge, and each arrow carries a small label with its rate, so the learner sees where traffic goes without opening anything.

**Rejected requests are made visible, never silent.** A **Rejected** sink sits at the bottom right of the canvas. Every component that refuses traffic sends a red dashed arrow there, labelled with its rate. The sink shows a stacked bar and running totals by reason:

| Reason | Code | Comes from |
| --- | --- | --- |
| Rate limited | 429 | Gateway per-user or global token bucket; an external limit |
| Overloaded | 503 | A component above 100% with no buffer; load shedding |
| Queue full | 503 (backpressure) | A queue at its max size |
| Timed out | 504 | A dependency slower than the caller's timeout |
| Circuit open | 503 (fail fast) | An open circuit breaker |
| Unserved | – | An endpoint switched off |

Each card's panel also shows its own rejected/s, split by reason. The headline strip shows the success rate (% of requests served) next to the throughput, so a design that looks fast but rejects 20% of requests can't hide it.

## Simulation model

The engine is a fluid-flow model stepped in fixed ticks, not a per-request event simulator. Rates (req/s) move along edges, and only queues and waiting rooms hold discrete counts. This keeps 1M req/s smooth in a browser while staying honest about saturation and backlog.

**Each tick** (default 100 ms of simulated time, run at 1× to 60× speed):

1. **Generate:** Clients emit the current demand from the traffic shape: average req/s × shape(t), split into reads and writes by the read:write ratio.
2. **Route:** demand flows along the enabled path for its type (the routes table below). A component that is off passes its traffic through unchanged to the next component.
3. **Serve:** each component serves min(arriving rate, nodes × per-node capacity). With a cache or CDN, hits are answered there and only misses go downstream.
4. **Overflow:** what exceeds capacity is queued if the component has a buffer (queue, waiting room). Otherwise it is rejected (429 at the gateway, 503 elsewhere) and counted as dropped.
5. **Drain:** queues release FIFO at the consumer rate (workers × per-worker rate). The waiting room admits at its admit rate. When a queue reaches its max size, new messages are rejected (backpressure) and the producer card shows it.
6. **Accumulate:** storage grows by writes/s × write payload × copies for each simulated second, and data older than the retention period is deleted, so storage levels off once the retention window is reached; memory follows cache items (bounded by TTL and eviction) and queue depth.
7. **Measure:** utilisation, latency and drops are recorded for each card, and the bottleneck is the first saturated component on the busiest path.

**Routes by request type:**

| Request | Path when everything is on | When a component is off (pass-through) |
| --- | --- | --- |
| Static read | Client → CDN | Gateway → app → object store |
| Dynamic read | Client → gateway → app → cache → (miss) replicas | Replicas off → primary; cache off → replicas |
| Write | Client → gateway → app → primary DB → replicas (async) | Queue on: app → queue → workers → primary |
| Async job | App → queue → workers → DB / external / notifications | Queue off: passes straight to the workers at the arrival rate |
| Login | Client → waiting room → gateway → identity | Waiting room off: straight to identity |
| Real-time message | Client → real-time edge → queue → workers → connected clients | Queue off: passes straight to the workers, unbuffered |

**Latency model:** each component adds a base service time (editable), and queueing delay rises with utilisation as service time ÷ (1 − utilisation), capped at the timeout. A queue adds depth ÷ drain rate (Little's law). p99 is shown as 3× p50 below 70% utilisation, widening towards 10× as it nears 100%. The drawer labels this as a teaching approximation.

**Failure behaviour:** a dependency in error or timeout returns errors at its error rate. Retries multiply load by (1 + retries) unless backoff is on. A circuit breaker, when on, opens after 50% errors over 10 s and sheds those calls instantly. All of this is visible, so retry storms can be demonstrated.

## Resilience mechanisms

Each mechanism is a setting on a card or an edge, simulated every tick and drawn so the learner sees it act. They can be switched on one at a time to show what each one buys.

| Mechanism | Where it lives | How it is simulated | How it is shown |
| --- | --- | --- | --- |
| **Rate limiting** | Gateway (per user and global), external cards | A token bucket: rate + burst size. Per user: a "heavy user share" (default 1% of users sending 10× the average) drives how many requests exceed the per-user limit. Global: tokens refill at the global rate | A bucket gauge on the gateway card; a 429/s counter; a red dashed arrow to Rejected |
| **Load shedding** | Gateway, app | Requests carry a priority (e.g. booking = high, browsing = low). Above the shed threshold (default 85% utilisation), the lowest priority is rejected first | Per-priority throughput bars; shed/s in the panel; the "protect the transaction" banner |
| **Timeouts** | Every edge to a dependency | Calls slower than the timeout fail as 504 and free the caller's thread | Timed-out/s on the edge label |
| **Retries with backoff and jitter** (dampening) | Every caller edge | Failed calls retry up to N times. Without backoff, retries land in the same tick and multiply load by up to (1 + N). With exponential backoff and jitter, they are spread over the following ticks | An amplification factor on the edge (e.g. "×2.7 retries"); a retry-storm warning |
| **Circuit breaker** | Each edge to a dependency | A per-edge state machine. **Closed** → **open** when the error rate exceeds the threshold (default 50% over 10 s). Open = fail fast for the open duration (default 30 s), with no load on the dependency. **Half-open** = let a few probe calls through; success closes it, failure reopens it | An icon on the edge (green closed, red open, amber half-open); state changes in the event log; the dependency's load drops visibly when open |
| **Bulkheads** | App, workers | A separate connection or thread pool per dependency. A slow dependency fills only its own pool | Pool fill bars in the drawer; other paths stay green |
| **Backpressure** | Queues, real-time edge | A full queue rejects new messages, and the producer is slowed or told to retry later | Queue fill %; producer card shows "throttled" |
| **Autoscaling dampening** | Scalable components | Scale out above the target for a sustained window. Scale in only after a cool-down (default 5 min), with hysteresis (e.g. out above 70%, in below 40%) so nodes don't flap | Node-count sparkline; "scaling" badge; a flapping warning when the dampening is off |
| **Waiting room** | In front of login or booking | Admits users at a fixed rate and queues the rest FIFO | Queue length and estimated wait on the card |

**Teaching demos built in:** "retry storm" (retries without backoff on a slow dependency, the breaker off), "breaker saves the day" (the same with the breaker on), and "flapping autoscaler" (dampening off). Each is a one-click scenario with a short explanation.

## Calculations

The static calculator and the running simulation use the same formulas, so a learner's napkin answer can be checked against both. Each derived number on screen has an "i" that opens its formula with the current values substituted.

**Throughput**

```
avg req/s = DAU × requests per user ÷ seconds per day
peak      = avg × peak factor × burst factor
writes/s  = total req/s ÷ (R + 1)
reads/s   = total req/s − writes/s
```

**Load per component** (at peak)

| Component | Load formula |
| --- | --- |
| CDN | reads × cacheable share |
| Gateway, app | total − CDN hits |
| Cache | dynamic reads (+ writes if write-through) |
| Replicas | dynamic reads × (1 − cache hit rate) |
| Primary DB | writes (+ reads when there are no replicas) |
| Queue in | async jobs per request × req/s |
| Workers needed | peak msgs/s × processing time (s) ÷ target utilisation |
| Real-time edge | DAU × concurrent share × connections per user |

**Bandwidth and storage**

```
egress Mbps  = reads/s × read KB × 8 ÷ 1000
ingress Mbps = writes/s × write KB × 8 ÷ 1000
storage      = avg writes/s × seconds per day × 365 × years × write KB × copies
```

Storage uses the **average** write rate, while capacity sizing uses the **peak**. The UI labels each number "avg" or "peak" so the two are never mixed.

**Retention shapes storage over time.** While the simulation runs, storage climbs until the elapsed time reaches the retention period. After that, deletes match new writes and storage stays flat at its steady state:

```
storage(t) = avg writes/s × seconds per day × min(t_days, 365 × years) × write KB × copies
```

Retention is set per data store. The primary DB, object store, audit log (often longest, e.g. 7 years) and analytics each have their own. Cache entries and rate-limit counters use a TTL instead, so their memory stays bounded by the number of active keys. Retention 0 means the data is never stored: it passes through. The storage chart marks the point where retention is reached, so the learner sees why "5 years" is the number that sizes the disks.

**Nodes and utilisation**

```
nodes needed = ceil( peak load ÷ (per-node capacity × target utilisation) )
utilisation  = served load ÷ (nodes × per-node capacity)
```

Primaries are sized by whichever is larger: writes ÷ per-node write capacity, or storage ÷ per-node storage. The card shows which of the two drove the number.

**Cache memory** = hot items (20% of items, the 80/20 rule) × item size × 1.5 for overhead, against about 75% of node memory usable.

**Queues** follow Little's law: wait = depth ÷ drain rate. Depth grows by (in − out) × Δt when arrivals exceed the drain rate.

## Controls

A control bar sits above the canvas; the simulation runs only while started, but the static numbers update at any time.

| Control | Behaviour |
| --- | --- |
| Start | Runs the tick engine from the current state |
| Stop | Halts and resets queues, storage and charts to zero; keeps the settings |
| Pause / resume | Freezes time without resetting, so the learner can inspect cards |
| Step | Advances one tick while paused |
| Speed | 1×, 10×, 60× (1 simulated minute per real second) and 1 day per minute, for watching storage grow |
| Clock | Simulated time of day and elapsed time |
| Reset to preset | Restores the chosen preset's settings |

**Traffic shapes** (Clients card):

- **Flat:** constant at average.
- **Daily curve:** night trough at 0.3× and evening peak at the peak factor.
- **Spike at a time:** e.g. 08:00, ramping to peak × burst in 30 s and decaying over 1 hour. Models a booking opening or a payout day.
- **Ramp:** linear growth to test autoscaling lag.
- **Custom:** drag points on a 24-hour curve.

**Failure injection** (each from a card's menu, timed or manual):

- **Kill a node:** capacity drops by one node. Replicas promote after a failover delay (default 30 s).
- **Kill a zone:** removes a third of the nodes in every multi-zone component.
- **Slow dependency:** an external API's latency ×10 with 20% errors, to show the value of timeouts, breakers and bulkheads.
- **Cache flush:** the hit rate drops to 0 and recovers over the TTL. Shows a thundering herd on replicas.
- **Retry storm:** clients retry 3× without backoff.

**Autoscaling** (optional per component): a target utilisation, a minimum and maximum, and a scale-up delay (default 120 s). It shows why autoscaling alone misses an 8am spike, and why pre-scaling or a waiting room catches it.

## Presets

Eleven presets load a scenario: global inputs, the components that are switched on, and a traffic shape. Each preset ships with one deliberate weak spot for the learner to find and fix.

| Preset | Key inputs | Traffic shape | Weak spot to find |
| --- | --- | --- | --- |
| URL shortener | 100M DAU, 100:1, 1 KB | Daily curve | Replicas undersized without the cache |
| Rate limiter | 1M req/s, counters only | Flat | Too few Redis primaries |
| Chat | 50M DAU, 1.5 connections per user, 1:1 | Daily curve | Real-time edge sized by req/s, not connections |
| Video conferencing | 1M concurrent, SFU | Spike at the top of the hour | Bandwidth, not req/s, is the limit |
| Distributed cache | 50M items, 1 KB | Flat | Memory per node, with overhead |
| Notification platform | 10M pushes per hour | Spike (campaign) | Queue with no consumers to spare |
| News feed | 200M DAU, fan-out on write | Daily curve | Fan-out writes for very popular accounts |
| File storage | 10M DAU, 2 MB uploads | Daily curve | Storage and egress, not compute |
| Grant payout | 3M eligible, 9am SMS | Spike at 09:00, ×2 burst | Payment network at 280/s; no waiting room in front of the identity provider |
| Clinic booking | 300K in the first hour, 450K slots | Spike at 08:00 | Hot slots; no hold with a TTL |
| AI helpline | 50K concurrent sessions, LLM calls | Daily curve | External LLM rate limit and cost per call |

Components switched on per preset:

| Component | URL | Rate | Chat | Video | Cache | Push | Feed | Files | Pay | Book | AI |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Clients | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| CDN | ✓ |  |  |  |  |  | ✓ | ✓ | ✓ | ✓ |  |
| Waiting room |  |  |  |  |  |  |  |  | ✓ | ✓ |  |
| Real-time edge |  |  | ✓ | ✓ |  |  |  |  |  |  | ✓ |
| API gateway | ✓ | ✓ | ✓ | ✓ |  | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| App services | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Queue + workers |  |  | ✓ |  |  | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Cache | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Primary DB | ✓ |  | ✓ | ✓ |  | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Replicas | ✓ |  | ✓ |  |  |  | ✓ | ✓ | ✓ | ✓ |  |
| Object store |  |  | ✓ | ✓ |  |  | ✓ | ✓ |  |  |  |
| Audit log |  |  |  |  |  |  |  |  | ✓ | ✓ | ✓ |
| Analytics, search | ✓ |  |  |  |  | ✓ | ✓ | ✓ |  |  | ✓ |
| Identity provider |  |  | ✓ | ✓ |  |  | ✓ | ✓ | ✓ | ✓ | ✓ |
| Notifications |  |  | ✓ |  |  | ✓ | ✓ |  | ✓ | ✓ |  |
| External APIs |  |  |  |  |  | ✓ |  |  | ✓ | ✓ | ✓ |
| Observability | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

A **Blank** preset starts with everything off except Clients, gateway, app and primary DB, so a learner can build up from the minimum.

## Educational features

These turn the simulator from a calculator into a teacher, and they are what makes it worth building.

1. **Napkin first, then reveal.** In challenge mode the derived numbers are hidden. The learner types their estimates (peak req/s, writes/s, storage, nodes), presses Check, and sees each one marked against the real value with a ± tolerance and the formula that gets there.
2. **"Because" prompts.** Toggling a component on asks for a one-line reason ("Cache, because replicas would need 12 nodes"). The reason is kept in a session log that can be exported, which trains the habit the interview rewards.
3. **Bottleneck finder.** A banner names the first saturated component, what saturated (CPU, memory, connections, bandwidth or an external limit) and two likely fixes, e.g. "Replicas at 140%: add 3 replicas, or turn on the cache (80% hit rate brings them to 28%)."
4. **Explain-this-card.** Every card's drawer has a three-line explanation: what it is, when you need it, and the trap.
5. **What-if sliders.** Dragging a global input while running animates the change, so the learner sees the effect, e.g. halving the read:write ratio and watching the primaries turn red.
6. **Compare runs.** Snapshot a run, change one thing, run again, and see the two side by side: peak latency, drops, nodes and storage.
7. **Guided challenges.** Short goals with a pass condition. For example: "Survive the 08:00 spike with zero drops and p99 under 500 ms using at most 12 app nodes." Each preset has three challenges of rising difficulty.
8. **Interview mode.** A 45-minute timer with the phases (questions 5, numbers 5, design 15, deep dive 13, summary 7) and a final prompt to type a four-part closing summary.
9. **Cost lens (optional).** A rough monthly cost per component from editable unit prices, so the trade-off between a cache and more replicas shows up in money as well as latency.
10. **Units guard.** Numbers always carry units, and average and peak are labelled, preventing the usual mixing errors.

## Technical design

A client-only single-page app with no backend: everything runs in the browser, and state is saved to local storage and exportable as JSON. This keeps it free to host and easy to share as one link.

| Part | Choice | Why |
| --- | --- | --- |
| UI | TypeScript + React, or plain TS with Web Components | Cards and drawers are components; either works |
| Canvas | SVG for cards and arrows, with dots animated by `requestAnimationFrame` | Crisp at any zoom; ~25 cards needs no WebGL |
| Engine | Pure TS module, run in a Web Worker | Keeps the UI at 60 fps; it is testable without a browser |
| Charts | Sparklines drawn in SVG; drawer charts with a small library | Small bundle |
| State | One serialisable `Scenario` object plus a `SimState` per tick | Save, share by URL and compare runs |
| Tests | Unit tests on every formula, using Scenarios A–C (below) as fixtures | Numbers must match exactly |

**Data model (sketch):**

```
Scenario {
  inputs: { dau, reqPerUser, readWriteRatio, readKB, writeKB,
            peakFactor, burstFactor, secondsPerDay, retentionYears,
            copies, cacheHitRate, targetUtil, connsPerUser }
  components: { [id]: { enabled, nodes, capacityPerNode, baseLatencyMs,
                        settings: {...type-specific}, autoscale?: {...} } }
  edges: [{ from, to, kind: "read"|"write"|"async"|"login"|"realtime" }]
  traffic: { shape, points? }
  failures: [{ at, componentId, kind }]
}

SimState (per tick) {
  t, perComponent: { [id]: { inRps, outRps, readRps, writeRps, util,
    memGB, storageGB, mbpsIn, mbpsOut, p50, p99, dropped, rejectedByReason,
    queueDepth } }
  bottleneck: componentId | null
}
```

**Test fixtures (from the napkin cheat sheet):**

| Scenario | Inputs | Expected |
| --- | --- | --- |
| A (default) | 10M DAU, 10 req/user, 100:1, 10 KB, 5 years, peak ×3, 3 copies | 1,000 req/s avg, 3,000 peak; ~10 writes/s avg, ~30 peak; 18.25 TB one copy (~55 TB × 3); ~240 Mbps egress |
| B (URL shortener) | 40 writes/s avg, 100:1, peak ×3 | 120 writes/s peak, 12K reads/s, ~9 TB |
| C (rate limiter) | 1M req/s, counters in Redis | ~17 Redis primaries, ~1 GB of counters, ~170 gateway nodes |

**Performance targets:** a tick of the engine under 1 ms for all cards; the UI redraws at most 30 times a second, whatever the simulation speed; and a full day at 60× speed runs in under 30 seconds.

**Accessibility:** every metric is also available as text. Health is shown by colour plus an icon (✓, !, ×), and everything can be done from the keyboard.

## Acceptance criteria and out of scope

**Done when:**

- [ ] With the default inputs, the headline strip shows 1,000 req/s average, 3,000 at peak, about 30 writes/s at peak, about 240 Mbps egress and 18.25 TB of storage for one copy over 5 years (Scenario A)
- [ ] The URL shortener and rate limiter presets reproduce Scenarios B and C within 1%
- [ ] Every component can be switched off, and it then passes its traffic through unchanged; an endpoint switched off counts its traffic as unserved
- [ ] Editing nodes or per-node capacity changes utilisation and colour within one tick
- [ ] A queue with arrivals above its drain rate grows, reaches its max size, rejects new messages, and drains FIFO after the spike
- [ ] Rejected requests appear in the Rejected sink, split by reason, and the success rate drops accordingly
- [ ] Storage grows until the retention period and then stays flat
- [ ] Rate limiting, circuit breaker, retries with backoff and autoscaling dampening each change the simulation visibly when toggled
- [ ] Start, stop, pause, step and the four speeds behave as specified
- [ ] The grant payout preset shows the identity provider saturating at 09:00 without the waiting room, and zero drops with it on
- [ ] Challenge mode marks typed estimates against the real values and shows each formula
- [ ] A scenario saved to JSON and reloaded gives the same results

**Out of scope for v1:** per-request tracing, real network or cloud measurements, multi-region replication and consistency models, accounts or a backend, and collaborative editing. Possible later additions: multi-region with latency between regions, sharding with hot-key skew, and consistency trade-offs (CAP) as a toggle.
