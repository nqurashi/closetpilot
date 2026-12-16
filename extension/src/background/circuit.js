// Rate-limit circuit breaker: a 429/403 halts automation for 15 minutes (PACE-09).
import { ALARMS } from '../shared/alarms.js';
import * as store from '../shared/storage.js';
import { KEYS } from '../shared/storage-keys.js';
import { setGlobalBadge } from './badge.js';
import { createLock } from './lock.js';

export const COOLDOWN_MS = 15 * 60 * 1000;
const withLock = createLock();

/**
 * @param {{ status?: unknown, host?: unknown }} payload
 * @param {() => number} [now]
 */
export async function trip(payload, now = Date.now) {
  const status = Number(payload.status);
  if (status !== 429 && status !== 403) throw new Error('circuit trips only on 429 or 403');
  const host = typeof payload.host === 'string' ? payload.host.slice(0, 100) : '';
  return withLock(async () => {
    const t = now();
    const state = { until: t + COOLDOWN_MS, status, host, trippedAt: t };
    await store.set(KEYS.CIRCUIT, state);
    await chrome.alarms.create(ALARMS.CIRCUIT_END, { when: state.until });
    await setGlobalBadge('WAIT', '#dc2626');
    return state;
  });
}

/** Alarm handler: cooldown over. Also clears a stale state found on startup. */
export function clearIfExpired(now = Date.now) {
  return withLock(async () => {
    const state = await store.get(KEYS.CIRCUIT);
    if (state && state.until <= now()) {
      await store.set(KEYS.CIRCUIT, null);
      await setGlobalBadge('', '#dc2626');
      return null;
    }
    if (state) await chrome.alarms.create(ALARMS.CIRCUIT_END, { when: state.until });
    return state;
  });
}
