// Teaching demos (DESIGN §7 "Teaching demos", R2, B6). All use Scenario A inputs on the Blank cards
// plus cache, replicas and the profile API. App: 10 nodes; profileApi 0.15 calls/request (150/s vs a
// 200 limit, 80 ms); app → profile timeout 1 s; 20 threads per node (R2).
import { defaultScenario } from '../model/defaults';
import type { Scenario } from '../model/types';

function demoBase(name: string): Scenario {
  const s = defaultScenario();
  s.id = `demo-${name}`;
  s.name = name;
  s.presetId = null;
  const c = s.components;
  c.cache.enabled = true;
  c.replicas.enabled = true;
  c.profileApi.enabled = true;
  c.app.nodes = 10;
  c.app.settings.syncCalls = { profileApi: 0.15 };
  // 20 threads per node (R2 suggests 40): with 40 the pool has room for three slow attempts per call
  // and the storm never exhausts it.
  c.app.settings.bulkheads.threadsPerNode = 20;
  c.profileApi.baseLatencyMs = 80;
  const e = s.edges.find((x) => x.id === 'app-profileApi')!;
  e.resilience!.timeoutMs = 1000;
  return s;
}

/** Demo 1: 3 retries without backoff, breaker off; the profile API turns slow at 00:01. */
export function retryStormDemo(): Scenario {
  const s = demoBase('Retry storm');
  const e = s.edges.find((x) => x.id === 'app-profileApi')!;
  e.resilience!.retry = { ...e.resilience!.retry, max: 3, backoff: false, jitter: false };
  e.resilience!.breaker.enabled = false;
  s.failures = [{ id: 'demo-slow', atS: 60, componentId: 'profileApi', kind: 'slowDependency', durationS: 300 }];
  return s;
}

/** Demo 1, step 2 (B6): the same with exponential backoff and jitter. */
export function retryBackoffDemo(): Scenario {
  const s = retryStormDemo();
  s.name = 'Retry storm, with backoff';
  const e = s.edges.find((x) => x.id === 'app-profileApi')!;
  e.resilience!.retry = { ...e.resilience!.retry, backoff: true, jitter: true };
  return s;
}

/** Demo 2: the same storm with the breaker on. */
export function breakerDemo(): Scenario {
  const s = retryStormDemo();
  s.id = 'demo-breaker';
  s.name = 'Breaker saves the day';
  const e = s.edges.find((x) => x.id === 'app-profileApi')!;
  e.resilience!.breaker.enabled = true;
  return s;
}

/** Demo 3: app autoscaling 2–40 nodes, 120 s delay, dampening off, ±25% five-minute wave. */
export function flappingDemo(dampening = false): Scenario {
  const s = demoBase(dampening ? 'Autoscaler, dampened' : 'Flapping autoscaler');
  const c = s.components;
  c.app.autoscale = {
    enabled: true,
    targetUtil: null,
    min: 2,
    max: 40,
    scaleUpDelayS: 120,
    evalEveryS: 10,
    dampening: { enabled: dampening, sustainS: 60, cooldownS: 300, outAbove: 0.7, inBelow: 0.4 },
  };
  s.traffic.shape = 'custom';
  s.traffic.custom = {
    points: [
      [0, 1],
      [75, 1.25],
      [150, 1],
      [225, 0.75],
      [300, 1],
    ],
    repeatEveryS: 300,
  };
  return s;
}

/**
 * Demo 4 (B6): rate limit on/off. Blank + cache + replicas; a spike with burst ×2 (6,000 peak);
 * global limit 4,500/s with burst 4,500. On: about 1,500/s get 429 and the app (5,000/s) holds.
 * Off: the app returns 503s.
 */
export function rateLimitDemo(on = true): Scenario {
  const s = defaultScenario();
  s.id = 'demo-rateLimit';
  s.name = on ? 'Rate limit on' : 'Rate limit off';
  s.presetId = null;
  const c = s.components;
  c.cache.enabled = true;
  c.replicas.enabled = true;
  c.app.nodes = 10;
  s.inputs.burstFactor = 2;
  c.gateway.settings.rateLimit.enabled = on;
  c.gateway.settings.rateLimit.globalLimitRps = 4500;
  c.gateway.settings.rateLimit.globalBurst = 4500;
  s.traffic.shape = 'spike';
  s.traffic.spike = { atS: 60, rampS: 30, decayS: 3600, repeatEveryS: null };
  return s;
}

