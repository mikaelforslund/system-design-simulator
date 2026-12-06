# System design load simulator: build bundle

This bundle is the input for building the simulator with Claude Code.

## Contents

| File | What it is |
| --- | --- |
| `SPEC.md` | The full specification: inputs, components, simulation model, resilience mechanisms, formulas, controls, presets, educational features, technical design, acceptance criteria |
| `images/screen-layout.png` (+ `.svg`) | The five screen regions and example cards |
| `images/superset-architecture.png` (+ `.svg`) | The canvas: every component and its default position and connections |

## How to use with Claude Code

1. Unzip into an empty folder and open it in Claude Code.
2. Start with a prompt like:

   > Read `SPEC.md` and look at both images in `images/`. Propose a project structure and a build plan in milestones, then build milestone 1. Use the Scenarios A–C test fixtures in the Technical design section as unit tests for the formulas before building any UI.

3. Suggested milestones:
   1. **Calculation core** (pure TypeScript): global inputs → per-component load, bandwidth, storage, nodes. Unit tests against Scenarios A–C.
   2. **Tick engine** in a Web Worker: routing, pass-through toggles, capacity, overflow, FIFO queues, rejected-by-reason, retention.
   3. **Canvas and cards**: SVG layout matching `superset-architecture.svg`, live panels, animated edges, Rejected sink.
   4. **Controls and presets**: start, stop, pause, step, speeds, traffic shapes, the 11 presets.
   5. **Resilience mechanisms**: rate limiting, load shedding, timeouts, retries with backoff, circuit breaker, bulkheads, autoscaling dampening, failure injection.
   6. **Educational features**: challenge mode, "because" prompts, bottleneck finder, compare runs, interview mode.
4. Check each milestone against the acceptance criteria at the end of `SPEC.md`.

## Key rules to keep in mind

- **Toggle semantics:** on = the component calculates with its own parameters; off = pass-through (forwards traffic unchanged, no limits, no latency). Endpoints switched off count traffic as unserved.
- **Capacity is the 100% ceiling.** The 60% target utilisation is applied only for sizing and health colours.
- **Storage uses average write rate and levels off at the retention period.** Real-time sizing uses peak.
- **Defaults are teaching values,** editable everywhere.
