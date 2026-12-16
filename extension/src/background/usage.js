// Daily share counter. Owned by the service worker so every tab sees one count (PACE-04/05, LIC-03).
import { ALARMS } from '../shared/alarms.js';
import { dailyLimit, planOf } from '../shared/entitlements.js';
import * as store from '../shared/storage.js';
import { KEYS } from '../shared/storage-keys.js';
import { localDateKey, nextLocalMidnight } from '../shared/time.js';
import { createLock } from './lock.js';

const withLock = createLock();

/** @param {() => Date} now */
async function readFresh(now) {
  const today = localDateKey(now());
  const usage = await store.get(KEYS.USAGE);
  // A new local day resets the count even if the midnight alarm did not fire (SW asleep, laptop closed).
  if (usage.date !== today) {
    const fresh = { date: today, shares: 0 };
    await store.set(KEYS.USAGE, fresh);
    return fresh;
  }
  return usage;
}

async function limits() {
  const { [KEYS.LICENSE]: license, [KEYS.DAILY_CAP]: cap } = await store.getMany([KEYS.LICENSE, KEYS.DAILY_CAP]);
  return { limit: dailyLimit(license, cap), plan: planOf(license) };
}

/** @param {() => Date} [now] @returns {Promise<import('../shared/messages.js').UsageReply>} */
export function getUsage(now = () => new Date()) {
  return withLock(async () => {
    const usage = await readFresh(now);
    return { ...usage, ...(await limits()) };
  });
}

/**
 * Consume `count` shares only if the whole amount fits under today's limit.
 * @param {number} [count]
 * @param {() => Date} [now]
 */
export function consume(count = 1, now = () => new Date()) {
  const n = Math.max(1, Math.floor(count));
  return withLock(async () => {
    const usage = await readFresh(now);
    const lim = await limits();
    if (usage.shares + n > lim.limit) return { ...usage, ...lim, allowed: false };
    const next = { date: usage.date, shares: usage.shares + n };
    await store.set(KEYS.USAGE, next);
    return { ...next, ...lim, allowed: true };
  });
}

/** Midnight alarm: reset and schedule the next one at the next local midnight (DST-safe one-shot). */
export async function onMidnight(now = () => new Date()) {
  await withLock(() => readFresh(now));
  await scheduleMidnight(now);
}

/** @param {() => Date} [now] */
export async function scheduleMidnight(now = () => new Date()) {
  await chrome.alarms.create(ALARMS.MIDNIGHT_RESET, { when: nextLocalMidnight(now()) });
}
