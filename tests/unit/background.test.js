import { beforeEach, describe, expect, it } from 'vitest';
import { installChrome } from '../helpers/chrome-mock.js';
import { MSG, TO_BACKGROUND, TO_CONTENT } from '../../extension/src/shared/messages.js';
import { KEYS } from '../../extension/src/shared/storage-keys.js';
import { ALARMS } from '../../extension/src/shared/alarms.js';
import { consume, getUsage, onMidnight } from '../../extension/src/background/usage.js';
import { COOLDOWN_MS, clearIfExpired, trip } from '../../extension/src/background/circuit.js';
import { handlers } from '../../extension/src/background/handlers.js';

/** @type {ReturnType<typeof installChrome>} */
let mock;
beforeEach(() => {
  mock = installChrome();
});

const day = (d, h = 12) => () => new Date(2026, 11, d, h, 0, 0);

describe('message contract (ENG-01, SOURCE_REVIEW S1)', () => {
  it('every message the service worker must handle has a handler, and nothing else', () => {
    expect(Object.keys(handlers).sort()).toEqual([...TO_BACKGROUND].sort());
  });

  it('every message name is declared exactly once and is either to background or to content', () => {
    const all = Object.values(MSG);
    expect(new Set(all).size).toBe(all.length);
    expect([...TO_BACKGROUND, ...TO_CONTENT].sort()).toEqual([...all].sort());
  });

  it('PING answers with the version', async () => {
    expect(await handlers[MSG.PING]({}, {})).toEqual({ pong: true, version: '1.0.0' });
  });
});

describe('daily usage counter (PACE-04, PACE-05)', () => {
  it('free tier allows exactly 50 shares a day', async () => {
    let last;
    for (let i = 0; i < 50; i++) last = await consume(1, day(16));
    expect(last).toMatchObject({ shares: 50, limit: 50, allowed: true, plan: 'free' });
    expect(await consume(1, day(16))).toMatchObject({ shares: 50, allowed: false });
  });

  it('concurrent consumes from several tabs never pass the limit', async () => {
    const results = await Promise.all(Array.from({ length: 80 }, () => consume(1, day(16))));
    expect(results.filter((r) => r.allowed)).toHaveLength(50);
    expect(mock.data[KEYS.USAGE].shares).toBe(50);
  });

  it('a new local day resets the count on first read even if the alarm never fired', async () => {
    await consume(1, day(16));
    await consume(1, day(16));
    expect(await getUsage(day(17, 0))).toMatchObject({ date: '2026-12-17', shares: 0 });
  });

  it('midnight alarm resets and schedules the next local midnight', async () => {
    await consume(5, day(16, 23));
    await onMidnight(day(17, 0));
    expect(mock.data[KEYS.USAGE]).toEqual({ date: '2026-12-17', shares: 0 });
    expect(mock.alarms.get(ALARMS.MIDNIGHT_RESET).when).toBe(new Date(2026, 11, 18).getTime());
  });

  it('pro plan uses the clamped cap', async () => {
    mock.data[KEYS.LICENSE] = { status: 'active' };
    mock.data[KEYS.DAILY_CAP] = 99999;
    expect(await getUsage(day(16))).toMatchObject({ limit: 6000, plan: 'pro' });
  });

  it('refuses a multi-share consume that would pass the limit', async () => {
    await consume(48, day(16));
    expect(await consume(3, day(16))).toMatchObject({ shares: 48, allowed: false });
    expect(await consume(2, day(16))).toMatchObject({ shares: 50, allowed: true });
  });
});

describe('circuit breaker (PACE-09)', () => {
  it('trips for 15 minutes on 429, sets an alarm and a badge', async () => {
    const state = await trip({ status: 429, host: 'poshmark.com' }, () => 1000);
    expect(state).toEqual({ until: 1000 + COOLDOWN_MS, status: 429, host: 'poshmark.com', trippedAt: 1000 });
    expect(mock.data[KEYS.CIRCUIT]).toEqual(state);
    expect(mock.alarms.get(ALARMS.CIRCUIT_END)).toEqual({ when: 1000 + COOLDOWN_MS });
    expect(mock.badges.at(-1)).toEqual({ text: 'WAIT' });
  });

  it('only 429 and 403 trip it', async () => {
    await expect(trip({ status: 500 })).rejects.toThrow();
    await expect(trip({ status: 403 }, () => 0)).resolves.toMatchObject({ status: 403 });
  });

  it('clears when the cooldown alarm fires, not before', async () => {
    await trip({ status: 429 }, () => 0);
    expect(await clearIfExpired(() => COOLDOWN_MS - 1)).not.toBeNull();
    expect(await clearIfExpired(() => COOLDOWN_MS)).toBeNull();
    expect(mock.data[KEYS.CIRCUIT]).toBeNull();
    expect(mock.badges.at(-1)).toEqual({ text: '' });
  });
});

describe('CAPTCHA badge', () => {
  it('sets and clears a per-tab badge', async () => {
    await handlers[MSG.CAPTCHA_ALERT]({ active: true }, /** @type {any} */ ({ tab: { id: 7 } }));
    expect(mock.badges.at(-1)).toEqual({ tabId: 7, text: '!' });
    await handlers[MSG.CAPTCHA_ALERT]({ active: false }, /** @type {any} */ ({ tab: { id: 7 } }));
    expect(mock.badges.at(-1)).toEqual({ tabId: 7, text: '' });
  });
});
