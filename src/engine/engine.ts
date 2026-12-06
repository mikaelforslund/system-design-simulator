// Headless engine: plain TS, no DOM, deterministic (no RNG, no wall clock). The worker loop and the
// tests drive it the same way.
import { workerConsumers } from '../calc/loads';
import { cloneScenario } from '../model/defaults';
import { COMPONENT_IDS, type ComponentId } from '../model/ids';
import type { FailureEvent, Scenario } from '../model/types';
import { compile, type Compiled } from './compile';
import { restoreComponent, type ZoneLedger } from './events';
import { measureLatency } from './measure';
import { buildSnapshot } from './snapshot';
import { Flow, IDX, SimState, type Sim } from './state';
import { StoreAccumulator } from './storage';
import { DT, tick } from './tick';
import type { EngineEvent, SimSnapshot } from './types';

export interface HeadlessSample {
  t: number;
  successRate: number;
  throughputRps: number;
  p99: number;
  rejectedRps: number;
}

export interface HeadlessSummary {
  t: number;
  successRateCum: number;
  peakP99: number;
  peakDropsRps: number;
  rejectedTotals: Record<string, number>;
  peakQueueDepth: number;
  storageGB: Partial<Record<ComponentId, number>>;
  nodes: Partial<Record<ComponentId, number>>;
}

export class Engine implements Sim {
  s: Scenario;
  c: Compiled;
  st: SimState;
  f = new Flow();
  readonly dt = DT;
  private zones: ZoneLedger = new Map();
  private manualSeq = 0;

  constructor(scenario: Scenario) {
    this.s = cloneScenario(scenario);
    this.c = compile(this.s);
    this.st = new SimState(this.c.edgeIds.length, this.c.retentionS);
    this.initNodes();
  }

  get t(): number {
    return this.st.t;
  }

  private initNodes(): void {
    for (const id of COMPONENT_IDS) {
      const i = IDX[id];
      this.st.nodesActive[i] = this.s.components[id].nodes;
      this.st.cfgNodes[i] = this.s.components[id].nodes;
    }
  }

  step(n = 1): void {
    for (let k = 0; k < n; k++) tick(this, this.zones);
  }

  /** Run until simulated time ≥ tS. */
  runUntil(tS: number): void {
    const target = Math.round(tS / this.dt);
    while (this.st.tick < target) tick(this, this.zones);
  }

  /**
   * Hot update (R8): parameter changes patch in place; toggles recompile routes but keep queues,
   * storage, breakers and totals. A node edit resets that card's autoscaler. While paused, a dt = 0
   * measure pass refreshes utilisation and colour immediately.
   */
  updateScenario(next: Scenario): void {
    // Manual injections made since the UI last sent its scenario stay in force (R9).
    const known = new Set(next.failures.map((f) => f.id));
    const keep = this.s.failures.filter((f) => f.manual && !known.has(f.id));
    this.s = cloneScenario(next);
    this.s.failures.push(...keep);
    this.c = compile(this.s);
    // retention changes rebuild the affected store accumulators
    const st = this.st;
    for (const k of ['primaryDb', 'objectStore', 'auditLog', 'analytics'] as const) {
      if (st.stores[k].retentionS !== this.c.retentionS[k]) st.stores[k] = new StoreAccumulator(this.c.retentionS[k]);
    }
    if (st.edgeRate.length !== this.c.edgeIds.length) {
      st.edgeRate = new Float64Array(this.c.edgeIds.length);
    }
    for (const id of COMPONENT_IDS) {
      const i = IDX[id];
      const n = this.s.components[id].nodes;
      if (n !== st.cfgNodes[i]) {
        st.autoscalers[i]?.reset(n);
        st.cfgNodes[i] = n;
      }
      const base = st.autoscalers[i]?.nodes ?? n;
      st.nodesActive[i] = Math.max(0, base - st.killed[i]!);
    }
    this.remeasure();
  }

  /** dt = 0 measure pass: utilisation and health from the last offered load and current capacity. */
  remeasure(): void {
    const { st, c } = this;
    for (let i = 0; i < st.inRps.length; i++) {
      if (!c.on[i]) {
        st.util[i] = 0;
        st.demandUtil[i] = 0;
        continue;
      }
      if (i === IDX.queue || i === IDX.waitingRoom) continue; // fill-based
      const nodes = i === IDX.workers ? workerConsumers(this.s, st.nodesActive[i]!) : st.nodesActive[i]!;
      const newCap = Number.isFinite(c.extLimit[i]!) ? c.extLimit[i]! : nodes * c.capPerNode[i]!;
      if (!Number.isFinite(newCap)) continue;
      const old = st.cap[i]!;
      if (old > 0 && Number.isFinite(old)) st.demandUtil[i] = newCap > 0 ? (st.demandUtil[i]! * old) / newCap : Infinity;
      else st.demandUtil[i] = newCap > 0 ? st.inRps[i]! / newCap : st.inRps[i]! > 0 ? Infinity : 0;
      st.util[i] = Math.min(1, st.demandUtil[i]!);
      st.cap[i] = newCap;
    }
    measureLatency(this);
  }

  /** Manual injection (R9): recorded into scenario.failures at the current time so export replays it. */
  inject(failure: Omit<FailureEvent, 'id' | 'atS'> & { id?: string; atS?: number }): FailureEvent {
    const f: FailureEvent = {
      id: failure.id ?? `manual-${++this.manualSeq}`,
      atS: failure.atS ?? this.st.t,
      componentId: failure.componentId,
      kind: failure.kind,
      durationS: failure.durationS,
      manual: true,
    };
    this.s.failures.push(f);
    return f;
  }

  restore(id: ComponentId): void {
    restoreComponent(this, id);
  }

  /**
   * Stop: resets queues, waiting room, storage, memory, breakers, autoscaled and killed nodes, totals
   * and the clock. Settings and scheduled failures stay; manual injections are cleared (R9).
   */
  stop(): void {
    this.s.failures = this.s.failures.filter((f) => !f.manual);
    this.c = compile(this.s);
    this.st = new SimState(this.c.edgeIds.length, this.c.retentionS);
    this.f = new Flow();
    this.zones = new Map();
    this.initNodes();
  }

  snapshot(status: SimSnapshot['status'] = 'running', actualSpeed = 0, resetInterval = true): SimSnapshot {
    return buildSnapshot(this, status, actualSpeed, resetInterval);
  }

  drainEvents(): EngineEvent[] {
    return this.st.events.splice(0, this.st.events.length);
  }

  /** The current scenario, including manual injections. */
  scenario(): Scenario {
    return cloneScenario(this.s);
  }

  /** Run headless to untilS, sampling every sampleEveryS simulated seconds. */
  runHeadless(untilS: number, sampleEveryS = 60): { summary: HeadlessSummary; series: HeadlessSample[] } {
    const series: HeadlessSample[] = [];
    let peakP99 = 0;
    let peakDrops = 0;
    let peakQueue = 0;
    const every = Math.max(1, Math.round(sampleEveryS / this.dt));
    const target = Math.round(untilS / this.dt);
    while (this.st.tick < target) {
      tick(this, this.zones);
      const st = this.st;
      if (st.pathP99 > peakP99) peakP99 = st.pathP99;
      let drops = 0;
      for (let k = 0; k < st.rej.length; k++) drops += st.rej[k]!;
      if (drops > peakDrops) peakDrops = drops;
      if (st.queue.depth > peakQueue) peakQueue = st.queue.depth;
      if (st.tick % every === 0) {
        series.push({ t: st.t, successRate: st.successRate, throughputRps: st.throughput, p99: st.pathP99, rejectedRps: drops });
      }
    }
    const snap = this.snapshot('stopped', 0, false);
    const storageGB: Partial<Record<ComponentId, number>> = {};
    const nodes: Partial<Record<ComponentId, number>> = {};
    for (const id of COMPONENT_IDS) {
      if (snap.components[id].storageGB > 0) storageGB[id] = snap.components[id].storageGB;
      if (snap.components[id].enabled) nodes[id] = snap.components[id].nodes;
    }
    return {
      summary: {
        t: this.st.t,
        successRateCum: snap.headlineLive.successRateCum,
        peakP99,
        peakDropsRps: peakDrops,
        rejectedTotals: snap.rejectedTotals,
        peakQueueDepth: peakQueue,
        storageGB,
        nodes,
      },
      series,
    };
  }
}
