// The only module that touches chrome.storage. Keys come from storage-keys.js.
import { DEFAULTS, KEYS, SCHEMA_VERSION } from './storage-keys.js';

/** @type {Set<string>} */
const VALID = new Set(Object.values(KEYS));

/** @param {string} key */
function assertKey(key) {
  if (!VALID.has(key)) throw new Error(`Unknown storage key: ${key}`);
}

/** @param {unknown} v */
function clone(v) {
  return v === undefined ? v : structuredClone(v);
}

/**
 * Read one key, falling back to its default.
 * @param {string} key
 * @returns {Promise<any>}
 */
export async function get(key) {
  assertKey(key);
  const data = await chrome.storage.local.get(key);
  return key in data ? data[key] : clone(DEFAULTS[key]);
}

/**
 * Read several keys with defaults.
 * @param {string[]} keys
 * @returns {Promise<Record<string, any>>}
 */
export async function getMany(keys) {
  keys.forEach(assertKey);
  const data = await chrome.storage.local.get(keys);
  return Object.fromEntries(keys.map((k) => [k, k in data ? data[k] : clone(DEFAULTS[k])]));
}

/**
 * @param {string} key
 * @param {unknown} value
 */
export async function set(key, value) {
  assertKey(key);
  await chrome.storage.local.set({ [key]: value });
}

/** @param {Record<string, unknown>} values */
export async function setMany(values) {
  Object.keys(values).forEach(assertKey);
  await chrome.storage.local.set(values);
}

/** @param {string} key */
export async function remove(key) {
  assertKey(key);
  await chrome.storage.local.remove(key);
}

/**
 * Subscribe to changes of the given keys in local storage.
 * @param {string[]} keys
 * @param {(changes: Record<string, any>) => void} fn receives new values for changed keys
 * @returns {() => void} unsubscribe
 */
export function onChange(keys, fn) {
  keys.forEach(assertKey);
  /** @param {Record<string, chrome.storage.StorageChange>} changes @param {string} area */
  const listener = (changes, area) => {
    if (area !== 'local') return;
    /** @type {Record<string, any>} */
    const out = {};
    for (const k of keys) if (k in changes) out[k] = 'newValue' in changes[k] ? changes[k].newValue : clone(DEFAULTS[k]);
    if (Object.keys(out).length) fn(out);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/** Run schema migrations once per version bump. Version 1 is the first schema, so nothing to move yet. */
export async function migrate() {
  const current = await get(KEYS.SCHEMA_VERSION);
  if (current >= SCHEMA_VERSION) return current;
  await set(KEYS.SCHEMA_VERSION, SCHEMA_VERSION);
  return SCHEMA_VERSION;
}
