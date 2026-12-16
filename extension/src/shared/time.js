// Local-time helpers. Daily limits reset at the user's local midnight, never UTC (SOURCE_REVIEW S10).

/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');

/**
 * @param {Date} [d]
 * @returns {string} local date as YYYY-MM-DD
 */
export function localDateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * @param {Date} [d]
 * @returns {number} epoch ms of the next local midnight (DST-safe: built from calendar fields)
 */
export function nextLocalMidnight(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
}

/**
 * @param {number} ms
 * @returns {string} m:ss
 */
export function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}
