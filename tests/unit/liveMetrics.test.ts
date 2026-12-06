import { describe, expect, it } from 'vitest';
import type { ComponentMetrics } from '../../src/engine/types';
import { liveMetricRows } from '../../src/ui/liveMetrics';

const base = (o: Partial<ComponentMetrics>): ComponentMetrics =>
  ({ enabled: true, passThroughRps: 0, inRps: 0, outRps: 0, servedRps: 0, readRps: 0, writeRps: 0, util: 0, demandUtil: 0, saturatedBy: null,
    memGB: 0, memCapGB: 0, storageGB: 0, mbpsIn: 0, mbpsOut: 0, p50: 0, p99: 0, droppedRps: 0, rejectedByReason: {} as ComponentMetrics['rejectedByReason'],
    nodes: 1, nodesPending: 0, nodesRecommended: 0, health: 'green', badges: [], ...o }) as ComponentMetrics;

const memory = (id: Parameters<typeof liveMetricRows>[0], m: ComponentMetrics) => liveMetricRows(id, m, null).find(([k]) => k === 'Memory')?.[1];

describe('memory row', () => {
  it('cards without a memory capacity show only the memory in use, never "of 0 MB"', () => {
    expect(memory('rtEdge', base({ memGB: 60 }))).toBe('60.0 GB in use');
    expect(memory('queue', base({ memGB: 0.5 }))).toBe('500 MB in use');
  });
  it('cards with a capacity show use of capacity', () => {
    expect(memory('app', base({ memGB: 2, memCapGB: 32 }))).toBe('2.0 GB of 32.0 GB');
  });
});
