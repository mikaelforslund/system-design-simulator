import { describe, expect, it } from 'vitest';
import {
  bestUnit,
  convert,
  formatNumber,
  formatQuantity,
  isValidRetention,
  parseQuantity,
  q,
  retentionDays,
  retentionSeconds,
} from '../../src/model/units';

describe('units: formatting', () => {
  it('teaching-friendly rounding', () => {
    expect(formatNumber(1000)).toBe('1,000');
    expect(formatNumber(2970.297)).toBe('2,970');
    expect(formatNumber(237.62)).toBe('238');
    expect(formatNumber(29.703)).toBe('29.7');
    expect(formatNumber(9.901)).toBe('9.90');
    expect(formatNumber(0.1234)).toBe('0.123');
    expect(formatNumber(0)).toBe('0');
    expect(formatNumber(-12.34)).toBe('−12.3');
  });

  it('auto-scales bytes and bitrates (decimal units)', () => {
    expect(formatQuantity(q(18.07e12, 'B', 'total'))).toBe('18.1 TB');
    expect(formatQuantity(q(9.901e9, 'B', 'avg'))).toBe('9.90 GB');
    expect(formatQuantity(q(237.62, 'Mbps', 'peak'))).toBe('238 Mbps');
    expect(formatQuantity(q(2376.2, 'Mbps', 'peak'))).toBe('2.38 Gbps');
    expect(formatQuantity(q(3000, 'req/s', 'peak'), { withBasis: true })).toBe('3,000 req/s (peak)');
    expect(formatQuantity(q(1e6, 'req/s', 'peak'))).toBe('1.00M req/s');
    expect(formatQuantity(q(66.7, '%', 'peak'))).toBe('66.7%');
    expect(bestUnit(1500, 'GB')).toEqual({ value: 1.5, unit: 'TB' });
  });

  it('converts within a dimension and refuses across dimensions', () => {
    expect(convert(18, 'TB', 'GB')).toBe(18000);
    expect(convert(1, 'Gbps', 'Mbps')).toBe(1000);
    expect(() => convert(1, 'TB', 'Mbps')).toThrow();
  });
});

describe('units: parsing', () => {
  const ok = (text: string, def: Parameters<typeof parseQuantity>[1], target?: Parameters<typeof parseQuantity>[2]) => {
    const r = parseQuantity(text, def, target);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };

  it('"18 TB" and "18,000 GB" are the same quantity', () => {
    expect(ok('18 TB', 'TB', 'B')).toBe(18e12);
    expect(ok('18,000 GB', 'TB', 'B')).toBe(18e12);
    expect(ok('18000GB', 'TB')).toBe(18);
    expect(ok('18', 'TB')).toBe(18);
    expect(ok('0.018 PB', 'TB')).toBeCloseTo(18, 9);
  });

  it('magnitude suffixes and rates', () => {
    expect(ok('3k', 'req/s')).toBe(3000);
    expect(ok('3 K req/s', 'req/s')).toBe(3000);
    expect(ok('1.5M req/s', 'req/s')).toBe(1.5e6);
    expect(ok('1e6', 'req/s')).toBe(1e6);
    expect(ok('3,000 rps', 'req/s')).toBe(3000);
    expect(ok('2 bn', 'users')).toBe(2e9);
  });

  it('bitrates', () => {
    expect(ok('240 Mbps', 'Mbps')).toBe(240);
    expect(ok('0.24 Gbps', 'Mbps')).toBeCloseTo(240, 9);
    expect(ok('240', 'Mbps')).toBe(240);
  });

  it('bytes vs billions: "5 B" is bytes when bytes are expected', () => {
    expect(ok('5 B', 'B')).toBe(5);
    expect(ok('5 KB', 'B')).toBe(5000);
  });

  it('time and percent', () => {
    expect(ok('10 ms', 's')).toBeCloseTo(0.01, 12);
    expect(ok('5 min', 's')).toBe(300);
    expect(ok('60%', '%', '×')).toBeCloseTo(0.6, 12);
  });

  it('rejects junk and mismatched dimensions', () => {
    expect(parseQuantity('', 'TB').ok).toBe(false);
    expect(parseQuantity('abc', 'TB').ok).toBe(false);
    expect(parseQuantity('18 furlongs', 'TB').ok).toBe(false);
    expect(parseQuantity('240 Mbps', 'TB').ok).toBe(false);
  });
});

describe('units: retention (B5)', () => {
  it('converts years, days and hours', () => {
    expect(retentionDays({ value: 5, unit: 'years' })).toBe(1825);
    expect(retentionDays({ value: 1, unit: 'days' })).toBe(1);
    expect(retentionDays({ value: 36, unit: 'hours' })).toBe(1.5);
    expect(retentionSeconds({ value: 1, unit: 'hours' })).toBeCloseTo(3600, 9);
    expect(retentionSeconds({ value: 0.5, unit: 'years' })).toBeCloseTo(182.5 * 86400, 6);
  });

  it('valid when 0 or at least 1 hour', () => {
    expect(isValidRetention({ value: 0, unit: 'years' })).toBe(true);
    expect(isValidRetention({ value: 1, unit: 'hours' })).toBe(true);
    expect(isValidRetention({ value: 0.5, unit: 'hours' })).toBe(false);
    expect(isValidRetention({ value: 0.01, unit: 'days' })).toBe(false);
    expect(isValidRetention({ value: -1, unit: 'days' })).toBe(false);
  });
});
