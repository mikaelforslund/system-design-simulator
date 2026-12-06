import { describe, expect, it } from 'vitest';
import { computePlan } from '../../src/calc';
import { defaultScenario } from '../../src/model/defaults';
import { exportScenarioJson, importScenarioJson, migrate } from '../../src/model/migrate';
import { validateScenario } from '../../src/model/schema';
import { urlPreset } from '../../src/presets/url';

describe('schema and migrate', () => {
  it('default scenario validates', () => {
    const r = validateScenario(defaultScenario());
    expect(r.ok, r.ok ? '' : r.errors.join('\n')).toBe(true);
  });

  it('JSON round trip gives the same scenario and the same results', () => {
    const s = urlPreset();
    const r = importScenarioJson(exportScenarioJson(s));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.scenario).toEqual(s);
    expect(computePlan(r.scenario).headline).toEqual(computePlan(s).headline);
  });

  it('fills missing fields from defaults', () => {
    const s = defaultScenario() as unknown as Record<string, unknown>;
    const partial = structuredClone(s) as { components: { cache: { settings: Record<string, unknown> } } };
    delete partial.components.cache.settings.ttlS;
    const r = migrate({ schemaVersion: 1, scenario: partial });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.scenario.components.cache.settings.ttlS).toBe(300);
  });

  it('rejects invalid values with readable paths', () => {
    const s = defaultScenario();
    s.inputs.targetUtil = 2;
    s.inputs.retention = { value: 0.5, unit: 'hours' };
    const r = validateScenario(s);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.some((e) => e.startsWith('inputs.targetUtil'))).toBe(true);
      expect(r.errors.some((e) => e.startsWith('inputs.retention'))).toBe(true);
    }
  });

  it('rejects newer schema versions and bad JSON', () => {
    expect(migrate({ schemaVersion: 99, scenario: { schemaVersion: 99 } }).ok).toBe(false);
    expect(importScenarioJson('{not json').ok).toBe(false);
  });

  it('resilience defaults (B2): internal edges no timeout, external edges 2,000 ms, retries 0, breaker off', () => {
    const s = defaultScenario();
    const gwApp = s.edges.find((e) => e.id === 'gw-app')!;
    const gwId = s.edges.find((e) => e.id === 'gw-identity')!;
    expect(gwApp.resilience!.timeoutMs).toBeNull();
    expect(gwId.resilience!.timeoutMs).toBe(2000);
    for (const e of s.edges) {
      expect(e.resilience!.retry.max).toBe(0);
      expect(e.resilience!.breaker.enabled).toBe(false);
    }
    for (const id of ['identity', 'profileApi', 'partnerGateway', 'partnerApis', 'push', 'smsEmail', 'payments', 'llm'] as const) {
      expect(s.components[id].settings.errorRate).toBe(0);
    }
  });

  it('gateway has an explicit rate-limit switch (B6)', () => {
    expect(defaultScenario().components.gateway.settings.rateLimit.enabled).toBe(true);
  });
});
