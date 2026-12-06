// Worker protocol (DESIGN §5).
import type { ComponentId } from '../model/ids';
import type { FailureEvent, Scenario } from '../model/types';
import type { HeadlessSample, HeadlessSummary } from '../engine/engine';
import type { EngineEvent, SimSnapshot } from '../engine/types';

/** User decision: only 1× and "1 day per minute" (1440×); overrides the spec's four speeds. */
export type Speed = 1 | 1440;
export const SPEEDS: readonly Speed[] = [1, 1440];
/** Ticks per real second at each speed: 10 / 14,400 (dt = 0.1 s). */
export const ticksPerSecond = (speed: Speed): number => speed * 10;

export type Status = 'stopped' | 'running' | 'paused';

export type ToWorker =
  | { type: 'init'; scenario: Scenario }
  | { type: 'updateScenario'; scenario: Scenario; reason: 'edit' | 'whatIf' | 'preset' }
  | { type: 'start' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'stop' }
  | { type: 'step'; ticks?: number }
  | { type: 'setSpeed'; speed: Speed }
  | { type: 'inject'; failure: Omit<FailureEvent, 'id' | 'atS'> & { id?: string; atS?: number } }
  | { type: 'restore'; componentId: ComponentId }
  | { type: 'skipTo'; tS: number }
  | { type: 'runHeadless'; scenario: Scenario; untilS: number; requestId: string }
  | { type: 'snapshot' };

export type FromWorker =
  | { type: 'ready' }
  | { type: 'snapshot'; s: SimSnapshot }
  | { type: 'events'; items: EngineEvent[] }
  | { type: 'injected'; failure: FailureEvent }
  | { type: 'status'; status: Status; actualSpeed: number; t: number }
  | { type: 'headlessResult'; requestId: string; summary: HeadlessSummary; series: HeadlessSample[] }
  | { type: 'error'; message: string };
