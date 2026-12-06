import { describe, expect, it } from 'vitest';
import { recommendNode, recommendNodes, nodesNeeded, utilisation } from '../../src/calc/nodes';
import { defaultScenario } from '../../src/model/defaults';
import { ratePreset } from '../../src/presets/rate';
import { urlPreset } from '../../src/presets/url';

describe('nodes', () => {
  it('nodesNeeded = ceil(load ÷ (cap × u)), 0 for no load, exact boundaries not rounded up', () => {
    expect(nodesNeeded(0, 500, 0.6)).toBe(0);
    expect(nodesNeeded(3000, 500, 0.6)).toBe(10);
    expect(nodesNeeded(3001, 500, 0.6)).toBe(11);
    expect(nodesNeeded(300, 500, 0.6)).toBe(1);
  });

  it('utilisation = served ÷ (nodes × cap)', () => {
    expect(utilisation(3000, 4, 500)).toBe(1.5);
  });

  it('Scenario C: cache 17 by ops, gateway 170', () => {
    const s = ratePreset();
    const cache = recommendNode(s, 'cache');
    expect(cache.needed).toBe(17);
    expect(cache.driver).toBe('throughput');
    expect(cache.byDriver.memory).toBe(1);
    const gw = recommendNode(s, 'gateway');
    expect(gw.needed).toBe(170);
    expect(gw.driver).toBe('throughput');
    expect(recommendNode(s, 'app').needed).toBe(167);
  });

  it('Scenario A Blank: app needs 10, has 4', () => {
    const r = recommendNode(defaultScenario(), 'app');
    expect(r.needed).toBe(10);
    expect(r.has).toBe(4);
  });

  it('primary is sized by storage when storage dominates, and the driver says so', () => {
    const s = defaultScenario();
    // Scenario A: 18.07 TB one copy vs 10 TB per node → 2 by storage; writes are tiny.
    s.components.replicas.enabled = true; // keep reads off the primary
    const r = recommendNode(s, 'primaryDb');
    expect(r.byDriver.storage).toBe(2);
    expect(r.byDriver.throughput).toBe(1);
    expect(r.needed).toBe(2);
    expect(r.driver).toBe('storage');
  });

  it('primary is sized by load when it takes reads (Blank: replicas off)', () => {
    const r = recommendNode(defaultScenario(), 'primaryDb');
    // 29.7/3000 + 2970.3/5000 = 0.604 per node → ceil(0.604/0.6) = 2
    expect(r.byDriver.throughput).toBe(2);
  });

  it('URL preset: replicas need 1 with the cache, 4 without', () => {
    const s = urlPreset();
    expect(recommendNodes(s).replicas.needed).toBe(1);
    s.components.cache.enabled = false;
    expect(recommendNodes(s).replicas.needed).toBe(4);
  });

  it('cacheAside memory driver shows in recommendations', () => {
    const s = defaultScenario();
    s.components.cache.enabled = true;
    s.components.cache.settings.nodeMemGB = 16;
    s.components.cache.settings.items = (1000 * 100) / 101 * 1e5;
    const r = recommendNode(s, 'cache');
    expect(r.needed).toBe(25);
    expect(r.driver).toBe('memory');
  });

  it('rtEdge is sized by connections or bandwidth', () => {
    const s = defaultScenario();
    s.inputs.connsPerUser = 1.5;
    s.components.rtEdge.enabled = true;
    const r = recommendNode(s, 'rtEdge');
    // 1e7 × 0.1 × 1.5 = 1.5M conns ÷ (50K × 0.6) = 50
    expect(r.byDriver.connections).toBe(50);
    // 1.5M × 0.01 Mbps = 15 Gbps ÷ (10 × 0.6) = 3
    expect(r.byDriver.bandwidth).toBe(3);
    expect(r.driver).toBe('connections');
  });
});
