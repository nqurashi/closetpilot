// License endpoints and KV record handling (WK-01..06). Error codes follow the QA plan (SOURCE_REVIEW S11, S12).
import { HttpError } from './http.js';

/**
 * The subset of Cloudflare KVNamespace this Worker uses. Declared locally so the
 * module type-checks outside the Workers runtime (e2e fixtures import it).
 * @typedef {{ get(key: string): Promise<string | null>, put(key: string, value: string): Promise<void> }} LicenseKV
 */

/** Device limit per checkout plan (WK-05). */
export const PLAN_DEVICE_LIMITS = Object.freeze({ tier_1: 3, tier_2: 10, tier_3: 25 });
export const DEFAULT_DEVICE_LIMIT = 3;

const KEY_RE = /^LTD_[A-Z0-9_]{4,40}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

export const MESSAGES = Object.freeze({
  MISSING_PARAMETERS: 'License key and device are required.',
  INVALID_KEY: 'License key not found. Check for typos and try again.',
  LICENSE_SUSPENDED: 'This license has been refunded or suspended.',
  DEVICE_LIMIT_EXCEEDED: 'All device slots for this license are in use.',
  EMAIL_MISMATCH: 'That email does not match the purchase email for this license.',
});

/**
 * @typedef {object} LicenseRecord
 * @property {string} license_key
 * @property {string} owner_email
 * @property {string} plan
 * @property {string} status "active" or anything else (refunded, revoked, suspended)
 * @property {string[]} activated_devices
 * @property {number} device_limit
 * @property {string} created_at
 * @property {string} [last_activated_at]
 * @property {string} [updated_at]
 */

/** @param {unknown} raw */
export function normalizeKey(raw) {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

/** @param {string} key */
export function isValidKeyFormat(key) {
  return KEY_RE.test(key);
}

/** @param {unknown} d */
export function isValidDeviceId(d) {
  return typeof d === 'string' && DEVICE_RE.test(d);
}

/** @param {unknown} e */
export function normalizeEmail(e) {
  const s = typeof e === 'string' ? e.trim().toLowerCase() : '';
  return EMAIL_RE.test(s) ? s : '';
}

/**
 * @param {string} reason
 * @param {number} status
 * @param {Record<string, unknown>} [extra]
 */
function fail(reason, status, extra = {}) {
  return new HttpError(status, { authenticated: false, reason, message: MESSAGES[/** @type {keyof typeof MESSAGES} */ (reason)] ?? reason, ...extra });
}

/**
 * @param {LicenseKV} kv
 * @param {string} key
 * @returns {Promise<LicenseRecord | null>}
 */
export async function loadRecord(kv, key) {
  if (!isValidKeyFormat(key)) return null;
  const raw = await kv.get(key);
  if (!raw) return null;
  const rec = JSON.parse(raw);
  rec.activated_devices = Array.isArray(rec.activated_devices) ? rec.activated_devices : [];
  rec.device_limit = Number.isInteger(rec.device_limit) && rec.device_limit > 0 ? rec.device_limit : DEFAULT_DEVICE_LIMIT;
  return rec;
}

/** @param {LicenseKV} kv @param {LicenseRecord} rec */
async function saveRecord(kv, rec) {
  await kv.put(rec.license_key, JSON.stringify(rec));
}

/** @param {LicenseRecord} rec */
const summary = (rec) => ({
  plan: rec.plan || 'lifetime_pro',
  devices_used: rec.activated_devices.length,
  device_limit: rec.device_limit,
});

/**
 * POST /api/v1/license/activate. Idempotent for a device already bound (used by the 24 h re-check).
 * @param {LicenseKV} kv
 * @param {Record<string, unknown>} body
 * @param {() => Date} [now]
 */
export async function activate(kv, body, now = () => new Date()) {
  const key = normalizeKey(body.license_key);
  if (!key || !body.device_id) throw fail('MISSING_PARAMETERS', 400);
  if (!isValidDeviceId(body.device_id)) throw fail('MISSING_PARAMETERS', 400);
  const deviceId = /** @type {string} */ (body.device_id);
  const rec = await loadRecord(kv, key);
  if (!rec) throw fail('INVALID_KEY', 403);
  if (rec.status !== 'active') throw fail('LICENSE_SUSPENDED', 403);
  if (!rec.activated_devices.includes(deviceId)) {
    if (rec.activated_devices.length >= rec.device_limit) throw fail('DEVICE_LIMIT_EXCEEDED', 403, summary(rec));
    rec.activated_devices.push(deviceId);
    rec.last_activated_at = now().toISOString();
    await saveRecord(kv, rec);
  }
  return { authenticated: true, status: 'active', ...summary(rec) };
}

/**
 * POST /api/v1/license/deactivate: free this device's slot (WK-03). Idempotent.
 * @param {LicenseKV} kv
 * @param {Record<string, unknown>} body
 * @param {() => Date} [now]
 */
export async function deactivate(kv, body, now = () => new Date()) {
  const key = normalizeKey(body.license_key);
  if (!key || !isValidDeviceId(body.device_id)) throw fail('MISSING_PARAMETERS', 400);
  const rec = await loadRecord(kv, key);
  if (!rec) throw fail('INVALID_KEY', 403);
  const before = rec.activated_devices.length;
  rec.activated_devices = rec.activated_devices.filter((d) => d !== body.device_id);
  if (rec.activated_devices.length !== before) {
    rec.updated_at = now().toISOString();
    await saveRecord(kv, rec);
  }
  return { success: true, devices_used: rec.activated_devices.length, device_limit: rec.device_limit };
}

/**
 * POST /api/v1/license/reset-devices: clear all slots when the purchase email matches (WK-04).
 * @param {LicenseKV} kv
 * @param {Record<string, unknown>} body
 * @param {() => Date} [now]
 */
export async function resetDevices(kv, body, now = () => new Date()) {
  const key = normalizeKey(body.license_key);
  const email = normalizeEmail(body.owner_email);
  if (!key || !email) throw fail('MISSING_PARAMETERS', 400);
  const rec = await loadRecord(kv, key);
  if (!rec) throw fail('INVALID_KEY', 403);
  if ((rec.owner_email ?? '').toLowerCase() !== email) throw fail('EMAIL_MISMATCH', 403);
  rec.activated_devices = [];
  rec.updated_at = now().toISOString();
  await saveRecord(kv, rec);
  return { success: true, message: 'All device slots cleared.', devices_used: 0, device_limit: rec.device_limit };
}

/** @returns {string} LTD_ + 12 random uppercase hex chars */
export function generateKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `LTD_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/**
 * POST /api/v1/webhook/provision (already authenticated by the caller) (WK-05).
 * @param {LicenseKV} kv
 * @param {Record<string, unknown>} body
 * @param {() => Date} [now]
 */
export async function provision(kv, body, now = () => new Date()) {
  const action = typeof body.action === 'string' ? body.action : 'activate';
  if (action === 'activate') {
    const email = normalizeEmail(body.email);
    if (!email) throw new HttpError(400, { error: 'EMAIL_REQUIRED' });
    const planId = typeof body.plan_id === 'string' && body.plan_id in PLAN_DEVICE_LIMITS ? body.plan_id : 'tier_1';
    const requested = normalizeKey(body.license_key);
    if (requested && !isValidKeyFormat(requested)) throw new HttpError(400, { error: 'INVALID_KEY_FORMAT' });
    const key = requested || generateKey();
    const existing = await loadRecord(kv, key);
    // Checkout providers retry webhooks: a repeat for the same key must not wipe devices.
    if (existing) return { status: 200, body: { success: true, license_key: key, existing: true } };
    /** @type {LicenseRecord} */
    const rec = {
      license_key: key,
      owner_email: email,
      plan: planId,
      status: 'active',
      activated_devices: [],
      device_limit: PLAN_DEVICE_LIMITS[/** @type {keyof typeof PLAN_DEVICE_LIMITS} */ (planId)],
      created_at: now().toISOString(),
    };
    await saveRecord(kv, rec);
    return { status: 201, body: { success: true, license_key: key } };
  }
  if (action === 'refund' || action === 'revoke') {
    const key = normalizeKey(body.license_key);
    if (!key) throw new HttpError(400, { error: 'LICENSE_KEY_REQUIRED' });
    const rec = await loadRecord(kv, key);
    if (!rec) return { status: 200, body: { success: true, found: false } };
    rec.status = action === 'refund' ? 'refunded' : 'revoked';
    rec.updated_at = now().toISOString();
    await saveRecord(kv, rec);
    return { status: 200, body: { success: true, found: true, status: rec.status } };
  }
  throw new HttpError(400, { error: 'UNSUPPORTED_ACTION' });
}
