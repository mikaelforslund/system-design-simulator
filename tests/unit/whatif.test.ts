// What-if numbers for the bottleneck's second fix come from the static plan.
import { describe, expect, it } from 'vitest';
import { computeStaticLoads } from '../../src/calc/loads';
import { whatIfFix } from '../../src/edu/whatif';
import { defaultScenario } from '../../src/model/defaults';

describe('what-if fix', () => {
  it('turning on the cache lowers the primary DB, with the planned numbers', () => {
    const s = defaultScenario();
    const now = computeStaticLoads(s).components.primaryDb.demandUtil!;
    const text = whatIfFix(s, 'primaryDb')!;
    expect(text).toMatch(/^what if you turn on the cache: \d+% hit\? Primary DB would be at \d+% of capacity/);
    expect(text).toContain(`planned now ${Math.round(now * 100)}%`);
    const after = Number(/would be at (\d+)%/.exec(text)![1]);
    expect(after).toBeLessThan(Math.round(now * 100));
  });
});
