// CSV building for local backups. Cells are quoted per RFC 4180 and guarded against formula injection (ENG-05).
import { localDateKey } from '../../shared/time.js';

const FORMULA_START = /^[=+\-@\t\r]/;

/** @param {unknown} value */
export function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let s = String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * @param {string[]} headers
 * @param {Array<Record<string, unknown>>} rows
 * @returns {string} UTF-8 BOM + CRLF lines (opens cleanly in Excel)
 */
export function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * @param {string} prefix e.g. "closet-backup"
 * @param {Date} [d]
 * @returns {string} prefix-YYYY-MM-DD.csv in local time
 */
export function csvFileName(prefix, d = new Date()) {
  return `${prefix}-${localDateKey(d)}.csv`;
}
