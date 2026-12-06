# System design load simulator

An interactive, browser-based simulator for practising system design. You size a system with napkin maths, then watch traffic flow through it in real time and see where it breaks: queues fill, caches miss, external APIs throttle, retries storm and requests get rejected.

It runs entirely in the browser. There is no backend, no account and no network calls. External services (identity providers, payment networks, LLM APIs and so on) are **simulated models** with limits, latency and error rates; nothing is ever called for real.

![The simulator running the Grant payout preset at 09:02: the identity provider is saturated by the morning spike, payments are backing up in the queue and rejected requests flow to the Rejected box](docs/images/simulator-running.png)

*Grant payout at 09:02, running: the identity provider is at 177% from the morning login spike, so 231 req/s are rejected with 429s, and the payment network's 280/s limit leaves a 58K-message backlog in the queue.*

> The numbers are a teaching approximation (a fluid-flow model, not a packet-level simulation). They are good for building intuition about capacity, bottlenecks and resilience patterns, not for production capacity planning.

---

## Contents

- [Quick start](#quick-start)
- [What you can do](#what-you-can-do)
- [The screen](#the-screen)
- [Components](#components)
- [Presets and teaching demos](#presets-and-teaching-demos)
- [Resilience patterns and failure injection](#resilience-patterns-and-failure-injection)
- [Learning features](#learning-features)
- [Saving and sharing](#saving-and-sharing)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [How the simulation works](#how-the-simulation-works)
- [Project structure](#project-structure)
- [Development](#development)
- [Design documents](#design-documents)

---

## Quick start

Requirements: **Node.js 22+** and **pnpm** (the repo pins pnpm via `packageManager`; `corepack enable` sets it up).

```bash
pnpm install
pnpm dev          # http://localhost:5173
```

Production build:

```bash
pnpm build        # type-checks, then builds to dist/
pnpm preview      # serves dist/ locally
```

The build is a static site: `dist/` can be hosted on any static host (GitHub Pages, Netlify, S3, …).

---

## What you can do

1. **Size it on paper.** Enter daily active users, requests per user, read:write ratio, payload sizes, peak and burst factors, retention and copies. The headline strip shows avg/peak req/s, reads and writes, ingress and egress, storage per day and total storage, each with an **ⓘ** popover showing the formula with your numbers substituted.
2. **Build the architecture.** Switch components on and off on the canvas, set node counts and per-node capacity, and configure how traffic is routed (cache hit rate, share of writes going through the queue, reads hitting the primary, calls to external services, and more).
3. **See the plan.** While stopped, the canvas shows the static plan at peak: utilisation, health colours, edge rates, what would be rejected and the bottleneck.
4. **Run it.** Press **Start** and traffic follows the chosen traffic shape (flat, daily curve, spike, ramp or a custom curve) through simulated time. Watch queues grow and drain, storage accumulate, autoscalers react and the success rate move.
5. **Break it.** Inject failures (kill a node or a zone, slow a dependency, flush the cache, trigger a retry storm) and turn resilience patterns on and off to see their effect.
6. **Learn from it.** Use challenge mode to test your estimates, follow guided challenges, run a timed interview, compare runs and read the cost lens.

---

## The screen

| Area | What it shows |
|---|---|
| **Control bar** (top) | Preset and demo menu, Start / Pause / Step / Stop, speed (1× or 1 day per minute), simulated clock, Skip to…, Reset to preset, Challenge, Interview, Metrics table, zoom, Share, Export / Import, Help |
| **Headline strip** | Derived numbers (avg/peak req/s, reads/writes, ingress/egress, storage), success rate, throughput, p99 and a "Nodes" list of needed vs provisioned nodes. Values are labelled *planned at peak* while stopped and *live* or *paused* while running |
| **Inputs** (left) | All global inputs, retention, the napkin (100,000 s/day) or exact (86,400 s/day) toggle, and the traffic shape picker with a preview |
| **Canvas** (centre) | The architecture. Each card shows its rate, a utilisation bar, health (colour + icon), drops and key metrics; stacked cards with **×N** have several nodes. Lines show traffic with moving dots while running; dashed red lines lead to the **Rejected** box |
| **Drawer** (right) | Settings and capacity for the selected card, edge resilience (timeouts, retries, circuit breakers), live metrics and 60 s sparklines, the formula with values, "Explain this card", failure injection and autoscaling |
| **Insights** (bottom, collapsible) | Bottleneck finder, challenge checks, guided challenges, compare runs, event and session log, cost |

![The Chat preset while stopped: the canvas shows the planned peak, the real-time edge is red at 500% of its connection capacity, and the Insights panel's bottleneck finder suggests two fixes](docs/images/simulator-planned.png)

*Chat while stopped: the canvas shows the static plan at peak. The real-time edge needs 15M connections but has capacity for 3M, and the bottleneck finder in the Insights panel suggests two fixes with numbers.*

The **Metrics table** view is an accessible alternative to the canvas with every number in a table.

---

## Components

**Your system**

| Card | Role |
|---|---|
| Clients | The source of traffic, following the traffic shape |
| CDN | Edge caches for cacheable reads (origin: app or object store) |
| Waiting room | Admits users at a fixed rate and queues the rest FIFO |
| Real-time edge | Long-lived connections (chat, presence, video), sized by connections and bandwidth |
| API gateway | Auth, per-user and global rate limits, load shedding |
| App services | Stateless business logic; creates jobs, audit entries, analytics events and synchronous external calls |
| Queue | Durable FIFO buffer with a maximum size, optional Kafka-style partitions |
| Workers | Pull from the queue as fast as they can; write to the primary and call external services |
| Cache | Cache-aside or store mode; the effective hit rate drops when the hot set doesn't fit in memory |
| Primary DB | System of record; sized by writes and by storage |
| Read replicas | Async read copies with replication lag |
| Object store | Unlimited blob storage |
| Audit log | Append-only regulated record |
| Analytics, search | Async ingest of events and search-index updates |
| Observability | Metrics, logs and traces collected from every card (sampled) |

**External services (simulated)**: Edge network, Identity provider, Profile data API, Partner gateway and Partner APIs, Push, SMS and email, Payment network, LLM provider. Each has a rate limit (a token bucket), latency and error rate. The LLM's effective limit comes from tokens per minute ÷ tokens per call.

**Turning a card off** makes it pass traffic straight through (for example, cache off sends all reads to the replicas). Turning off an *endpoint* (a database, store or external service) makes the traffic sent to it count as *unserved*.

**Requests that are refused** go to the **Rejected** box, broken down by reason: rate limited (429), overloaded (503), queue full (503 backpressure), timed out (504), circuit open (503 fail fast), unserved, and dependency error (502).

---

## Presets and teaching demos

Pick these from the menu at the top left. Each preset is a classic system design interview problem with realistic inputs and a deliberate **weak spot** for you to find and fix.

| Preset | Weak spot |
|---|---|
| Custom | Starts from the cheat-sheet "Scenario A" inputs (1,000 avg / 3,000 peak req/s); app services overloaded |
| URL shortener | Replicas without the cache |
| Rate limiter | Counter cache under-provisioned |
| Chat | Real-time edge connections (15M wanted vs 3M capacity) |
| Video conferencing | Real-time edge bandwidth |
| Distributed cache | Hot set doesn't fit in memory |
| Notification platform | Queue fills faster than workers drain it, then backpressure |
| News feed | Celebrity fan-out overwhelms workers (hybrid fan-out fixes it) |
| File storage | CDN bandwidth and storage volume |
| Grant payout | Identity provider saturated by the 09:00 spike (the waiting room fixes it); payments backlog |
| Clinic booking | Hot rows on the primary at 08:00 |
| AI helpline | LLM tokens-per-minute limit; queue fills |

**Teaching demos** each show one resilience pattern:

1. **Retry storm**: a slow dependency plus 3 retries without backoff multiplies load and exhausts the app's thread pool. **1b** adds backoff.
2. **Breaker saves the day**: the same, with a circuit breaker that opens and fails fast, so only the requests that need the slow dependency fail.
3. **Flapping autoscaler**: autoscaling without dampening flaps; turn dampening on to steady it.
4. **Rate limit on / off**: a global rate limit sheds the spike with 429s and keeps the app healthy; without it, the app returns 503s.

---

## Resilience patterns and failure injection

Configured per card or per call edge in the drawer:

- **Rate limiting** at the gateway: per-user and global token bucket.
- **Load shedding**: drops low-priority reads first to protect writes, logins and jobs.
- **Timeouts** per edge.
- **Retries** with optional exponential backoff and jitter; the edge label shows amplification and warns of a storm.
- **Circuit breakers** per external call edge: error threshold, window, minimum calls, open time, half-open probes. The edge shows a green / red / amber icon, and every transition goes to the event log.
- **Bulkheads**: a separate thread pool per dependency, so one slow service doesn't block the others.
- **Backpressure**: a full queue rejects new work and throttles the producer.
- **Autoscaling** with a scale-up delay, min/max and optional dampening (sustain window and cooldown).

**Failure injection** (drawer → Failure injection, now or at a set time): kill a node, kill a zone, slow a dependency (×10 latency and 20% errors for 5 minutes by default), flush the cache, or trigger a retry storm. **Restore** ends a failure early. Injections are saved with the scenario, so an exported run replays them.

---

## Learning features

- **Challenge mode**: hides every derived number. Enter your own estimates (peak req/s, writes, egress, storage, nodes) and press **Check** to see each marked ✓, ~ or ✗, with the % error and the formula with the real values.
- **Bottleneck finder**: names the first saturated card on the busiest path, what saturated it (throughput, memory, connections, bandwidth, external limit…) and two concrete fixes with numbers.
- **Explain this card**: what it is, when to use it, and the common trap.
- **Guided challenges**: goals per preset, such as "survive 09:00 with zero drops and ≤ 12 app nodes", checked automatically.
- **Compare runs**: save runs and compare them side by side with deltas and a settings diff.
- **Interview mode**: a 45-minute timer through the interview phases with a prompt for each, ending in a closing summary.
- **"Because" prompts and session log**: optionally record *why* you turned a card on. The log exports as Markdown or JSON. The prompt appears in challenge and interview mode, or always if you tick "Ask why when I turn a card on" in the Log tab.
- **Cost lens**: estimated monthly cost from nodes, storage, egress and external calls, with editable unit prices.

---

## Saving and sharing

- **Autosave**: the current scenario is saved in your browser (`localStorage`) and restored on reload.
- **Export / Import**: the scenario as a versioned JSON file. Older files are migrated on import, and the same file gives the same results.
- **Share**: copies a link with the whole scenario compressed into the URL hash (`#s1=…`). Nothing is uploaded anywhere.

---

## Keyboard shortcuts

| Key | Action |
|---|---|
| Space | Start / pause |
| `.` | Step 0.1 s (while paused) |
| Esc | Close the drawer / stop |
| 1 / 2 | Speed 1× / 1 day per minute |
| Arrow keys | Move between cards |
| Enter | Open the selected card |
| T | Turn the selected card on or off |
| + / − | Add or remove a node |
| F | Failure menu |
| ? | Help |

---

## How the simulation works

- **Engine**: a deterministic fluid-flow model that advances in 0.1 s ticks inside a **Web Worker**, so the UI stays smooth. There is no randomness or wall-clock time in the engine, so the same scenario always gives the same results.
- **Routing**: each request class (static read, dynamic read, write, login, job, real-time message, handshake) has a route through the architecture, compiled into a DAG. Disabled cards are skipped (pass-through); disabled endpoints count as unserved.
- **Per tick**: scheduled events (failures, autoscaled nodes landing, breaker timers) → generate demand from the traffic shape → route and serve in DAG order, with overflow buffered, rate limited or rejected → drain queues and the waiting room → accumulate storage and totals → measure utilisation, latency, success rate, health and the bottleneck.
- **Queues** are FIFO cohorts, so "oldest message age" and Little's law hold. **Storage** respects retention, so it grows and then flattens.
- **Latency** per hop rises with utilisation (p50 = base ÷ (1 − u), p99 = k × p50, with k from 3 to 10). The path latency is the sum along the route.
- **Static calculation**: `src/calc` computes the same loads analytically. It powers the headline strip, sizing recommendations, challenge checks and the "planned" view, and a test checks that it equals the engine at steady state.
- **Speed**: 1× runs 10 ticks per real second; "1 day/min" runs 14,400. A full simulated day runs headless in under 30 seconds (this powers **Skip to…**).

---

## Project structure

```
src/
  model/      ids, types, defaults, units, zod schema and migration
  calc/       pure static formulas (throughput, bandwidth, storage, nodes, cache, loads, formulas)
  engine/     tick engine: compile, state, traffic, latency, FIFO, storage, failures, measure
    stages/     one module per card group (edge, gateway, app, cache, queue, workers, datastores, externals…)
    resilience/ rate limit, shedding, timeouts, retries, breaker, bulkhead, autoscale
  worker/     Web Worker entry, message protocol and run loop
  presets/    the presets and teaching demos
  content/    names, "explain this card" text, demo notes
  edu/        challenge checks, guided challenges, interview, compare runs, cost, session log
  store/      UI state (zustand), persistence, share links, plan snapshot
  ui/
    layout/   app shell, control bar, headline strip, inputs, insights, keyboard
    canvas/   SVG canvas, cards, edges, dots, Rejected box, metrics table
    drawer/   settings form, sparklines, storage chart
    insights/ bottleneck, challenge, guided, compare, log, cost tabs
    common/   shared inputs, dropdown, popovers
  styles/
tests/
  unit/       formulas, presets, routing, layout, persistence
  engine/     engine behaviour (queues, storage, resilience, determinism, presets…)
  e2e/        Playwright end-to-end tests
docs/DESIGN.md        the design, reviewer amendments and later decisions
simulator-spec/       the original specification and reference layouts
```

---

## Development

| Command | What it does |
|---|---|
| `pnpm dev` | Start the dev server on port 5173 |
| `pnpm build` | Type-check and build to `dist/` |
| `pnpm preview` | Serve the production build |
| `pnpm typecheck` | TypeScript (strict) |
| `pnpm lint` | ESLint, including a rule banning `Math.random` / `Date.now` in the engine and calc |
| `pnpm test` | Vitest unit and engine tests |
| `pnpm bench` | Performance benchmarks (tick time, one simulated day headless) |
| `pnpm e2e` | Playwright end-to-end tests (starts the dev server itself; install browsers first with `pnpm exec playwright install chromium`) |

**Stack**: Vite, React 19, TypeScript (strict), zustand for UI state, zod for import validation, Vitest and Playwright. There is no chart library; sparklines and charts are hand-drawn SVG.

**Conventions**

- The engine and the static calculation must stay **deterministic** and **in agreement**: when you change a rule in `src/engine`, change `src/calc/loads.ts` too. The equivalence test will tell you if they drift.
- Every preset's weak spot is covered by a test: only the intended cards may be red at peak.
- Units: KB = 1,000 B, Mbps = 10⁶ bit/s, and every value is tagged as avg, peak or total.

---

## Design documents

- [`simulator-spec/SPEC.md`](simulator-spec/SPEC.md): the original product specification and acceptance criteria.
- [`docs/DESIGN.md`](docs/DESIGN.md): the technical design, data model, engine rules, UI design, reviewer amendments and every later design decision.
