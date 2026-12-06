// Wall-clock loop (DESIGN §5): each slice computes owed = elapsed·speed·10 + carry and runs as many
// ticks as fit in 8 ms; snapshots are posted at ≤ 30 Hz and carry interval maxima. The clock and
// scheduler are injected, so tests can drive it with a fake clock.
import { Engine } from '../engine/engine';
import type { Scenario } from '../model/types';
import { ticksPerSecond, type FromWorker, type Speed, type Status, type ToWorker } from './protocol';

export interface LoopDeps {
  /** milliseconds, monotonic */
  now(): number;
  /** schedule the next slice (MessageChannel self-post in the worker) */
  schedule(fn: () => void): void;
  /** schedule after a delay (used when less than one tick is owed, so the loop doesn't spin) */
  scheduleLater?(fn: () => void, ms: number): void;
  post(msg: FromWorker): void;
}

export const SLICE_BUDGET_MS = 8;
export const SNAPSHOT_MIN_INTERVAL_MS = 1000 / 30;
/** Never owe more than 2 s of ticks at once (avoids a spiral after the tab sleeps). */
const MAX_OWED_S = 2;

export class SimLoop {
  engine: Engine | null = null;
  status: Status = 'stopped';
  speed: Speed = 1;
  actualSpeed = 0;
  private carry = 0;
  private lastSliceAt = 0;
  private lastSnapshotAt = -Infinity;
  private scheduled = false;
  private rateWindowStart = 0;
  private rateWindowTicks = 0;

  constructor(private readonly deps: LoopDeps) {}

  handle(msg: ToWorker): void {
    try {
      this.dispatch(msg);
    } catch (e) {
      this.deps.post({ type: 'error', message: (e as Error).message });
    }
  }

  private dispatch(msg: ToWorker): void {
    switch (msg.type) {
      case 'init':
        this.engine = new Engine(msg.scenario);
        this.status = 'stopped';
        this.deps.post({ type: 'ready' });
        this.postStatus();
        this.postSnapshot(true);
        return;
      case 'updateScenario':
        this.need().updateScenario(msg.scenario);
        if (this.status !== 'running') this.postSnapshot(true); // dt = 0 measure pass already ran
        return;
      case 'start':
      case 'resume':
        this.need();
        if (this.status === 'running') return;
        this.status = 'running';
        this.lastSliceAt = this.deps.now();
        this.rateWindowStart = this.lastSliceAt;
        this.rateWindowTicks = 0;
        this.carry = 0;
        this.postStatus();
        this.kick();
        return;
      case 'pause':
        if (this.status !== 'running') return;
        this.status = 'paused';
        this.actualSpeed = 0;
        this.postStatus();
        this.postSnapshot(true);
        return;
      case 'stop':
        this.need().stop();
        this.status = 'stopped';
        this.actualSpeed = 0;
        this.postStatus();
        this.postSnapshot(true);
        return;
      case 'step': {
        const e = this.need();
        if (this.status === 'running') return;
        if (this.status === 'stopped') this.status = 'paused';
        e.step(msg.ticks ?? 1);
        this.flushEvents();
        this.postStatus();
        this.postSnapshot(true);
        return;
      }
      case 'setSpeed':
        this.speed = msg.speed;
        this.carry = 0;
        this.postStatus();
        return;
      case 'inject': {
        const failure = this.need().inject(msg.failure);
        this.deps.post({ type: 'injected', failure });
        if (this.status !== 'running') {
          // applies at the next tick; show the scheduled state now
          this.postSnapshot(true);
        }
        return;
      }
      case 'restore':
        this.need().restore(msg.componentId);
        if (this.status !== 'running') this.postSnapshot(true);
        return;
      case 'skipTo': {
        const e = this.need();
        e.runUntil(msg.tS);
        this.flushEvents();
        if (this.status === 'stopped') this.status = 'paused';
        this.postStatus();
        this.postSnapshot(true);
        return;
      }
      case 'runHeadless': {
        const r = this.runHeadless(msg.scenario, msg.untilS);
        this.deps.post({ type: 'headlessResult', requestId: msg.requestId, ...r });
        return;
      }
      case 'snapshot':
        this.postSnapshot(true);
        return;
    }
  }

  runHeadless(scenario: Scenario, untilS: number) {
    return new Engine(scenario).runHeadless(untilS);
  }

  private need(): Engine {
    if (!this.engine) throw new Error('Engine not initialised: send init first');
    return this.engine;
  }

  private kick(delayMs = 0): void {
    if (this.scheduled) return;
    this.scheduled = true;
    const run = () => {
      this.scheduled = false;
      this.slice();
    };
    if (delayMs > 0 && this.deps.scheduleLater) this.deps.scheduleLater(run, delayMs);
    else this.deps.schedule(run);
  }

  /** One slice: run the owed ticks within the 8 ms budget. */
  slice(): void {
    if (this.status !== 'running' || !this.engine) return;
    const start = this.deps.now();
    const elapsedS = Math.max(0, (start - this.lastSliceAt) / 1000);
    this.lastSliceAt = start;
    let owed = Math.min(elapsedS * ticksPerSecond(this.speed) + this.carry, MAX_OWED_S * ticksPerSecond(this.speed));
    let ran = 0;
    while (owed >= 1) {
      this.engine.step(1);
      owed -= 1;
      ran++;
      if ((ran & 63) === 0 && this.deps.now() - start >= SLICE_BUDGET_MS) break;
    }
    // ticks we could not fit are dropped from the carry, so the bar shows the actual speed
    this.carry = Math.min(owed, 1);
    this.rateWindowTicks += ran;
    const now = this.deps.now();
    if (now - this.rateWindowStart >= 1000) {
      this.actualSpeed = (this.rateWindowTicks / ((now - this.rateWindowStart) / 1000)) / 10;
      this.rateWindowStart = now;
      this.rateWindowTicks = 0;
      this.postStatus();
    }
    if (ran > 0) this.flushEvents();
    this.postSnapshot(false);
    // less than a tick owed: sleep until the next one is due instead of spinning
    const msPerTick = 1000 / ticksPerSecond(this.speed);
    this.kick(ran === 0 || this.carry < 1 ? Math.max(0, Math.min(16, msPerTick * (1 - this.carry))) : 0);
  }

  private flushEvents(): void {
    const items = this.engine?.drainEvents() ?? [];
    if (items.length > 0) this.deps.post({ type: 'events', items });
  }

  private postStatus(): void {
    this.deps.post({ type: 'status', status: this.status, actualSpeed: this.actualSpeed, t: this.engine?.t ?? 0 });
  }

  private postSnapshot(force: boolean): void {
    if (!this.engine) return;
    const now = this.deps.now();
    if (!force && now - this.lastSnapshotAt < SNAPSHOT_MIN_INTERVAL_MS) return;
    this.lastSnapshotAt = now;
    this.deps.post({ type: 'snapshot', s: this.engine.snapshot(this.status, this.actualSpeed) });
  }
}
