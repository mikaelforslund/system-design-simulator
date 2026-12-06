// Flat traffic at peak: the engine's steady-state offered load per card equals computeStaticLoads.
import { describe, expect, it } from 'vitest';
import { computeStaticLoads } from '../../src/calc/loads';
import { COMPONENT_IDS } from '../../src/model/ids';
import { urlPreset } from '../../src/presets/url';
import { busyUrl, holdAt, rel, run } from './helpers';

describe('engine ⇔ static loads at steady state', () => {
  it('URL preset held at peak', () => {
    const s = holdAt(urlPreset());
    const e = run(s, 20);
    const snap = e.snapshot();
    const l = computeStaticLoads(s);
    for (const id of COMPONENT_IDS) {
      expect(rel(snap.components[id].inRps, l.components[id].offered), id).toBeLessThan(1e-6);
    }
    expect(snap.headlineLive.successRate).toBe(1);
  });

  it('busy variant with queue, workers, externals, blobs, audit, WAF and realtime', () => {
    const s = busyUrl();
    const e = run(s, 30);
    const snap = e.snapshot();
    const l = computeStaticLoads(s);
    for (const id of COMPONENT_IDS) {
      const want = l.components[id].offered;
      expect(rel(snap.components[id].inRps, want), `${id}: ${snap.components[id].inRps} vs ${want}`).toBeLessThan(1e-6);
      if (l.components[id].demandUtil !== null && id !== 'queue' && id !== 'waitingRoom') {
        expect(rel(snap.components[id].demandUtil, l.components[id].demandUtil!), `${id} util`).toBeLessThan(1e-6);
      }
    }
    expect(snap.components.edgeNetwork.droppedRps).toBeGreaterThan(0); // WAF blocks are visible
  });

  it('busy variant with partial routing shares (writes via queue, primary reads, worker writes)', () => {
    const s = busyUrl();
    s.components.app.settings.writesViaQueueShare = 0.5;
    s.components.primaryDb.settings.primaryReadShare = 0.25;
    s.components.workers.settings.primaryWriteShare = 0.5;
    s.components.workers.settings.primaryWritesPerJob = 0.5;
    s.components.app.settings.indexWriteShare = 0.5;
    s.components.workers.settings.indexUpdatesPerMsg = 1;
    s.components.analytics.enabled = true;
    s.components.replicas.enabled = true;
    const snap = run(s, 30).snapshot();
    const l = computeStaticLoads(s);
    for (const id of COMPONENT_IDS) {
      const want = l.components[id].offered;
      expect(rel(snap.components[id].inRps, want), `${id}: ${snap.components[id].inRps} vs ${want}`).toBeLessThan(1e-6);
    }
    expect(rel(snap.components.primaryDb.demandUtil, l.components.primaryDb.demandUtil!)).toBeLessThan(1e-6);
  });

  it('waiting room: engine admits at the admit rate like the static plan', () => {
    const s = holdAt(urlPreset());
    s.components.clients.settings.loginShare = 0.05;
    s.components.waitingRoom.enabled = true;
    s.components.waitingRoom.settings.admitRate = 300;
    s.components.identity.enabled = true;
    const e = run(s, 20);
    const l = computeStaticLoads(s);
    expect(rel(e.snapshot().components.gateway.inRps, l.components.gateway.offered)).toBeLessThan(1e-6);
    expect(rel(e.snapshot().components.identity.inRps, 300)).toBeLessThan(1e-6);
  });
});
