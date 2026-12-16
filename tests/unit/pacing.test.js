import { describe, expect, it } from 'vitest';
import { MICRO_BREAK, SHARE_DELAY, humanDelayMs, microBreakMs, sleep } from '../../extension/src/content/lib/pacing.js';
import { StoppedError } from '../../extension/src/content/lib/errors.js';

describe('pacing (PACE-02, PACE-03)', () => {
  it('share delays stay within 2.5 to 6.5 s over 10,000 samples and are never a fixed interval', () => {
    const samples = Array.from({ length: 10_000 }, () => humanDelayMs(SHARE_DELAY.minMs, SHARE_DELAY.maxMs));
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(2500);
    expect(Math.max(...samples)).toBeLessThanOrEqual(6500);
    expect(new Set(samples).size).toBeGreaterThan(1000);
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    expect(mean).toBeGreaterThan(4300);
    expect(mean).toBeLessThan(4700);
  });

  it('is bell shaped: the middle band is much more common than the edges', () => {
    const samples = Array.from({ length: 10_000 }, () => humanDelayMs(2500, 6500));
    const middle = samples.filter((s) => s >= 4100 && s <= 4900).length;
    const lowEdge = samples.filter((s) => s < 3300).length;
    expect(middle).toBeGreaterThan(lowEdge * 2);
  });

  it('uses the full range at the extremes of the random source', () => {
    expect(humanDelayMs(2500, 6500, () => 0)).toBe(2500);
    expect(humanDelayMs(2500, 6500, () => 1)).toBe(6500);
  });

  it('micro-breaks are 45 to 90 s every 100 actions', () => {
    expect(MICRO_BREAK).toEqual({ every: 100, minMs: 45_000, maxMs: 90_000 });
    const samples = Array.from({ length: 2000 }, () => microBreakMs());
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(45_000);
    expect(Math.max(...samples)).toBeLessThanOrEqual(90_000);
  });

  it('sleep is abortable', async () => {
    const ctrl = new AbortController();
    const p = sleep(60_000, ctrl.signal);
    ctrl.abort();
    await expect(p).rejects.toBeInstanceOf(StoppedError);
    await expect(sleep(1, ctrl.signal)).rejects.toBeInstanceOf(StoppedError);
  });
});
