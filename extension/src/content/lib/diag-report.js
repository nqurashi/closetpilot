// Plain-text Diagnostics report (ENG-02). The user pastes it into a message so a broken selector can be
// fixed without screen sharing. It holds selector names, results and structural attribute values only:
// no page text, no field values, no keys, no query string.
import { APP_NAME } from '../../config/brand.js';

/**
 * @typedef {object} DiagResult
 * @property {string} name
 * @property {boolean} found
 * @property {string | null} via
 * @property {string | null} verified
 */

/**
 * @param {{ version: string, now: Date, host: string, path: string, page: string,
 *   results: DiagResult[], hints: { attr: string, values: [string, number][], more: boolean }[] }} d
 * @returns {string}
 */
export function formatDiagReport(d) {
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const t = d.now;
  const stamp = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  const found = d.results.filter((r) => r.found).length;
  const lines = [
    `${APP_NAME} diagnostics report`,
    `Version: ${d.version}`,
    `Time: ${stamp} (local)`,
    `Page: ${d.host}${d.path}`,
    `Page type: ${d.page}`,
    d.results.length ? `Elements found: ${found} of ${d.results.length}` : 'Elements found: nothing to check on this page type',
  ];
  for (const r of d.results) {
    const state = r.found ? `found (${r.via})` : 'MISSING';
    lines.push(`- ${r.name}: ${state}, ${r.verified ? `verified ${r.verified}` : 'unverified'}`);
  }
  lines.push('', 'Page structure hints:');
  for (const h of d.hints) {
    const vals = h.values.map(([v, n]) => (n > 1 ? `${v} x${n}` : v));
    lines.push(`${h.attr}: ${vals.length ? vals.join(', ') : '(none)'}${h.more ? ', ...' : ''}`);
  }
  return lines.join('\n');
}
