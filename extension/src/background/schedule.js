// Scheduled sharing (PACE-13, Pro). Each daily time is a one-shot chrome.alarm re-armed after it fires (so DST and
// clock changes never drift). When one fires, the worker marks a pending run and makes sure the saved closet is
// open; the closet tab's content script starts the share through the normal paced queue.
import { SCHEDULE_ALARM_PREFIX } from '../shared/alarms.js';
import { planOf } from '../shared/entitlements.js';
import * as store from '../shared/storage.js';
import { KEYS, SCHEDULE_MAX_TIMES } from '../shared/storage-keys.js';

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * @typedef {{ enabled: boolean, times: string[], closetUrl: string, reverse: boolean, pendingAt: number }} Schedule
 */

/**
 * Keep only valid, unique HH:MM times, sorted, at most SCHEDULE_MAX_TIMES.
 * @param {unknown} times
 * @returns {string[]}
 */
export function cleanTimes(times) {
  if (!Array.isArray(times)) return [];
  return [...new Set(times.filter((t) => typeof t === 'string' && TIME_RE.test(t)))].sort().slice(0, SCHEDULE_MAX_TIMES);
}

/**
 * A closet URL on a marketplace host this build injects into (content_scripts matches). The worker only ever
 * opens such a URL.
 * @param {string} url
 * @param {readonly string[]} matches content script match patterns, e.g. "https://poshmark.com/*"
 */
export function isClosetUrl(url, matches) {
  try {
    const u = new URL(url);
    if (u.username || u.password || u.search || u.hash) return false;
    return matches.includes(`${u.protocol}//${u.hostname}/*`) && /^\/closet\/[A-Za-z0-9_.-]+\/?$/.test(u.pathname);
  } catch {
    return false;
  }
}

function contentMatches() {
  return chrome.runtime.getManifest().content_scripts?.[0]?.matches ?? [];
}

/**
 * Next local time for HH:MM strictly after `now`.
 * @param {string} hhmm
 * @param {Date} [now]
 */
export function nextOccurrence(hhmm, now = new Date()) {
  const m = TIME_RE.exec(hhmm);
  if (!m) throw new Error(`Bad time ${hhmm}`);
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d.getTime();
}

/** @returns {Promise<Schedule | null>} */
async function load() {
  return /** @type {Schedule | null} */ (await store.get(KEYS.SCHEDULE));
}

/** Clear and re-create the schedule alarms from storage. Only Pro gets scheduled runs. */
export async function syncScheduleAlarms(now = () => new Date()) {
  const all = await chrome.alarms.getAll();
  await Promise.all(all.filter((a) => a.name.startsWith(SCHEDULE_ALARM_PREFIX)).map((a) => chrome.alarms.clear(a.name)));
  const [sched, license] = await Promise.all([load(), store.get(KEYS.LICENSE)]);
  if (!sched?.enabled || !isClosetUrl(sched.closetUrl, contentMatches()) || planOf(license) !== 'pro') return 0;
  const times = cleanTimes(sched.times);
  times.forEach((t, i) => chrome.alarms.create(`${SCHEDULE_ALARM_PREFIX}${i}`, { when: nextOccurrence(t, now()) }));
  return times.length;
}

/**
 * A schedule alarm fired: re-arm it for tomorrow, mark a pending run and open the closet if no tab shows it.
 * @param {string} name
 * @param {() => Date} [now]
 */
export async function onScheduleAlarm(name, now = () => new Date()) {
  const i = Number(name.slice(SCHEDULE_ALARM_PREFIX.length));
  const [sched, license] = await Promise.all([load(), store.get(KEYS.LICENSE)]);
  if (!sched?.enabled || !isClosetUrl(sched.closetUrl, contentMatches()) || planOf(license) !== 'pro') return 'skipped';
  const times = cleanTimes(sched.times);
  if (times[i]) chrome.alarms.create(name, { when: nextOccurrence(times[i], now()) });
  await store.set(KEYS.SCHEDULE, { ...sched, pendingAt: now().getTime() });
  const url = sched.closetUrl.replace(/\/$/, '');
  const tabs = await chrome.tabs.query({ url: [url, `${url}/*`, `${url}?*`] });
  if (!tabs.length) await chrome.tabs.create({ url, active: false });
  return 'started';
}
