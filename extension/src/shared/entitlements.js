// What the current plan allows. M2 fills in license verification; the rules live here.
import { FREE_DAILY_LIMIT, PRO_DEFAULT_CAP, PRO_MAX_CAP } from './storage-keys.js';

/**
 * @param {any} license stored license object or null
 * @returns {'free' | 'pro'}
 */
export function planOf(license) {
  return license && license.status === 'active' ? 'pro' : 'free';
}

/**
 * Clamp the user's Pro cap to 1..6000, default 4500 (SOURCE_REVIEW S18).
 * @param {unknown} cap
 */
export function clampCap(cap) {
  const n = Math.floor(Number(cap));
  if (!Number.isFinite(n) || n < 1) return PRO_DEFAULT_CAP;
  return Math.min(n, PRO_MAX_CAP);
}

/**
 * @param {any} license
 * @param {unknown} cap
 * @returns {number} today's share limit
 */
export function dailyLimit(license, cap) {
  return planOf(license) === 'pro' ? clampCap(cap) : FREE_DAILY_LIMIT;
}
