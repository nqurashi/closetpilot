import { describe, expect, it } from 'vitest';
import { formatCountdown, localDateKey, nextLocalMidnight } from '../../extension/src/shared/time.js';
import { clampCap, dailyLimit, planOf } from '../../extension/src/shared/entitlements.js';

describe('local time helpers', () => {
  it('formats the local date, not UTC', () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDateKey(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });

  it('next local midnight is the start of the next calendar day', () => {
    const d = new Date(2026, 2, 7, 15, 30);
    const m = new Date(nextLocalMidnight(d));
    expect([m.getFullYear(), m.getMonth(), m.getDate(), m.getHours(), m.getMinutes()]).toEqual([2026, 2, 8, 0, 0]);
  });

  it('formats countdowns as m:ss', () => {
    expect(formatCountdown(15 * 60 * 1000)).toBe('15:00');
    expect(formatCountdown(61_001)).toBe('1:02');
    expect(formatCountdown(-5)).toBe('0:00');
  });
});

describe('entitlements', () => {
  it('free tier is 50 shares a day', () => {
    expect(planOf(null)).toBe('free');
    expect(dailyLimit(null, 6000)).toBe(50);
    expect(dailyLimit({ status: 'suspended' }, 6000)).toBe(50);
  });

  it('pro cap defaults to 4,500 and is clamped to 1..6,000', () => {
    const pro = { status: 'active' };
    expect(dailyLimit(pro, undefined)).toBe(4500);
    expect(dailyLimit(pro, 6000)).toBe(6000);
    expect(dailyLimit(pro, 9000)).toBe(6000);
    expect(clampCap(0)).toBe(4500);
    expect(clampCap('abc')).toBe(4500);
    expect(clampCap(120.9)).toBe(120);
  });
});
