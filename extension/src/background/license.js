// Lifetime Deal license client, service worker side (LIC-06..12).
// Only the license key and the device id ever go to the Worker; BYOK keys never do (LIC-12).
import { LICENSE_PATHS, REQUEST_TIMEOUT_MS, REVERIFY_MINUTES, WORKER_ORIGIN } from '../config/license.js';
import { ALARMS } from '../shared/alarms.js';
import { maskKey, planOf } from '../shared/entitlements.js';
import * as store from '../shared/storage.js';
import { KEYS } from '../shared/storage-keys.js';
import { createLock } from './lock.js';
import { APP_NAME } from '../config/brand.js';

const withLock = createLock();
const KEY_RE = /^LTD_[A-Z0-9_]{4,40}$/;

/**
 * Stored license record (KEYS.LICENSE).
 * @typedef {object} StoredLicense
 * @property {string} key full key (stays in chrome.storage.local; the UI only sees it masked)
 * @property {string} status 'active' | 'suspended' | 'invalid' | 'device_removed'
 * @property {string} plan worker plan id, e.g. tier_1
 * @property {number} devicesUsed
 * @property {number} deviceLimit
 * @property {number} activatedAt
 * @property {number} checkedAt last successful or definitive check
 * @property {string} notice plain-English note shown in the UI after a downgrade
 */

export const MESSAGES = Object.freeze({
  BAD_FORMAT: `That does not look like a ${APP_NAME} key. Keys start with LTD_, for example LTD_9941A8B2.`,
  INVALID_KEY: 'License key not found. Check for typos and try again.',
  LICENSE_SUSPENDED: `This license has been refunded or suspended, so ${APP_NAME} stays on the free plan.`,
  DEVICE_LIMIT_EXCEEDED:
    `All device slots for this license are in use. On a computer you no longer use, open ${APP_NAME} and click "Deactivate This Device". Or reset all devices below with your purchase email.`,
  EMAIL_MISMATCH: 'That email does not match the purchase email for this license.',
  MISSING_PARAMETERS: 'Please enter your license key.',
  RATE_LIMITED: 'Too many attempts. Please wait a minute and try again.',
  NETWORK_ERROR: 'Could not reach the license server. Check your internet connection and try again.',
  SERVER_ERROR: 'The license server had a problem. Please try again in a few minutes.',
  NOT_CONFIGURED: 'License activation is not available in this build yet.',
  NOT_ACTIVE: 'No license is active on this browser.',
});

/** Reasons that prove the license is no longer valid for this device (downgrade on re-check). */
const DEFINITIVE = new Set(['INVALID_KEY', 'LICENSE_SUSPENDED', 'DEVICE_LIMIT_EXCEEDED']);

/** @returns {Promise<string>} persistent random device id for this browser profile */
export async function getDeviceId() {
  const existing = await store.get(KEYS.DEVICE_ID);
  if (existing) return existing;
  const id = `cp_dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  await store.set(KEYS.DEVICE_ID, id);
  return id;
}

/**
 * POST to the Worker. Returns a normalized outcome; never throws.
 * @param {string} path
 * @param {Record<string, string>} body exactly what is sent, nothing else is added
 * @returns {Promise<{ ok: boolean, reason: string, data: any }>}
 */
async function call(path, body) {
  if (!WORKER_ORIGIN) return { ok: false, reason: 'NOT_CONFIGURED', data: null };
  let res;
  try {
    res = await fetch(`${WORKER_ORIGIN}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: 'NETWORK_ERROR', data: null };
  }
  /** @type {any} */
  let data = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON (proxy page, outage): treated as a server problem below.
  }
  // Success needs a 2xx status AND a body that does not say otherwise: a proxy or a misconfigured Worker that
  // answers 200 with `authenticated: false` must never unlock Pro.
  if (res.ok && data && typeof data === 'object' && data.authenticated !== false) return { ok: true, reason: '', data };
  if (res.ok) return { ok: false, reason: String(data?.reason ?? 'SERVER_ERROR'), data };
  if (res.status === 429) return { ok: false, reason: 'RATE_LIMITED', data };
  if (res.status >= 500 || !data) return { ok: false, reason: 'SERVER_ERROR', data };
  return { ok: false, reason: String(data.reason ?? data.error ?? 'SERVER_ERROR'), data };
}

/** @param {string} raw */
export function normalizeKey(raw) {
  return String(raw ?? '').trim().toUpperCase();
}

/** @returns {Promise<import('../shared/messages.js').LicenseView>} */
export async function getView() {
  /** @type {StoredLicense | null} */
  const lic = await store.get(KEYS.LICENSE);
  return {
    configured: Boolean(WORKER_ORIGIN),
    plan: planOf(lic),
    status: lic?.status ?? 'none',
    maskedKey: lic ? maskKey(lic.key) : '',
    devicesUsed: lic?.devicesUsed ?? 0,
    deviceLimit: lic?.deviceLimit ?? 0,
    checkedAt: lic?.checkedAt ?? 0,
    notice: lic?.notice ?? '',
  };
}

/**
 * @param {boolean} ok
 * @param {string} reason
 * @param {string} [message]
 * @returns {Promise<import('../shared/messages.js').LicenseResult>}
 */
async function result(ok, reason, message) {
  return { ok, reason, message: message ?? MESSAGES[/** @type {keyof typeof MESSAGES} */ (reason)] ?? MESSAGES.SERVER_ERROR, view: await getView() };
}

/**
 * Activate a key on this device. No page reload; the UI updates from storage (LIC-11).
 * @param {string} rawKey
 * @param {() => number} [now]
 */
export function activate(rawKey, now = Date.now) {
  return withLock(async () => {
    const key = normalizeKey(rawKey);
    if (!key) return result(false, 'MISSING_PARAMETERS');
    if (!KEY_RE.test(key)) return result(false, 'BAD_FORMAT');
    const deviceId = await getDeviceId();
    const r = await call(LICENSE_PATHS.activate, { license_key: key, device_id: deviceId });
    if (!r.ok) {
      if (r.reason === 'DEVICE_LIMIT_EXCEEDED' && r.data?.device_limit) {
        const n = r.data.device_limit;
        return result(false, r.reason, MESSAGES.DEVICE_LIMIT_EXCEEDED.replace('All device slots', `All ${n} device slots`));
      }
      return result(false, r.reason);
    }
    const t = now();
    /** @type {StoredLicense} */
    const lic = {
      key,
      status: 'active',
      plan: String(r.data?.plan ?? 'lifetime_pro'),
      devicesUsed: Number(r.data?.devices_used ?? 1),
      deviceLimit: Number(r.data?.device_limit ?? 3),
      activatedAt: t,
      checkedAt: t,
      notice: '',
    };
    await store.set(KEYS.LICENSE, lic);
    return result(true, '', 'Pro Lifetime unlocked on this browser.');
  });
}

/** Free this device's slot and return to Free. Works offline too (local state is cleared either way). */
export function deactivate() {
  return withLock(async () => {
    /** @type {StoredLicense | null} */
    const lic = await store.get(KEYS.LICENSE);
    if (!lic) return result(false, 'NOT_ACTIVE');
    const r = await call(LICENSE_PATHS.deactivate, { license_key: lic.key, device_id: await getDeviceId() });
    await store.set(KEYS.LICENSE, null);
    if (r.ok || r.reason === 'INVALID_KEY') return result(true, '', 'This browser is deactivated and back on the free plan. Its device slot is free again.');
    return result(
      true,
      r.reason,
      'This browser is back on the free plan, but the license server could not be reached, so its device slot may still count. Use "Reset all devices" with your purchase email if you need it.',
    );
  });
}

/**
 * Clear all device slots for a key (self-service when every slot is used on lost computers).
 * @param {string} rawKey
 * @param {string} rawEmail
 */
export function resetDevices(rawKey, rawEmail) {
  return withLock(async () => {
    /** @type {StoredLicense | null} */
    const lic = await store.get(KEYS.LICENSE);
    // From the Pro view the page sends no key: use the active key, which never leaves the service worker.
    const usedActive = !String(rawKey ?? '').trim() && !!lic && lic.status === 'active';
    const key = usedActive && lic ? lic.key : normalizeKey(rawKey);
    const email = String(rawEmail ?? '').trim();
    if (!KEY_RE.test(key) || !/^[^\s@]+@[^\s@]+$/.test(email)) {
      return result(false, 'MISSING_PARAMETERS', 'Enter your license key and the email you used to buy it.');
    }
    const r = await call(LICENSE_PATHS.resetDevices, { license_key: key, owner_email: email });
    if (!r.ok) return result(false, r.reason);
    // The server just unbound every device, this one included: drop the local copy so the UI matches the server
    // (otherwise this browser would keep showing Pro until the next 24 h check).
    if (lic && lic.key === key) await store.set(KEYS.LICENSE, null);
    return result(
      true,
      '',
      usedActive
        ? 'All device slots were cleared, this browser included. Enter your key and click "Activate Lifetime Pro" to use Pro here again.'
        : 'All device slots were cleared. Click "Activate Lifetime Pro" to use this browser.',
    );
  });
}

/**
 * Silent 24 h re-check (LIC-09). A definitive answer (refunded, unknown key, device removed) returns this
 * browser to Free; network and server problems never downgrade (LIC-10).
 * @param {() => number} [now]
 * @returns {Promise<'skipped' | 'ok' | 'downgraded' | 'kept'>}
 */
export function reverify(now = Date.now) {
  return withLock(async () => {
    /** @type {StoredLicense | null} */
    const lic = await store.get(KEYS.LICENSE);
    if (!lic || lic.status !== 'active') return 'skipped';
    const r = await call(LICENSE_PATHS.activate, { license_key: lic.key, device_id: await getDeviceId() });
    if (r.ok) {
      await store.set(KEYS.LICENSE, {
        ...lic,
        devicesUsed: Number(r.data?.devices_used ?? lic.devicesUsed),
        deviceLimit: Number(r.data?.device_limit ?? lic.deviceLimit),
        checkedAt: now(),
        notice: '',
      });
      return 'ok';
    }
    if (DEFINITIVE.has(r.reason)) {
      const status = r.reason === 'LICENSE_SUSPENDED' ? 'suspended' : r.reason === 'INVALID_KEY' ? 'invalid' : 'device_removed';
      const notice =
        status === 'suspended'
          ? `Your license was refunded or suspended, so ${APP_NAME} is back on the free plan.`
          : status === 'invalid'
            ? `Your license key is no longer valid, so ${APP_NAME} is back on the free plan.`
            : 'This browser was removed from your license (devices were reset). Activate again to use Pro here.';
      await store.set(KEYS.LICENSE, { ...lic, status, checkedAt: now(), notice });
      return 'downgraded';
    }
    return 'kept';
  });
}

/** Ensure the 24 h alarm exists without restarting its timer on every browser start; re-check now if overdue. */
export async function ensureReverify(now = Date.now) {
  const existing = await chrome.alarms.get(ALARMS.LICENSE_REVERIFY);
  if (!existing) await chrome.alarms.create(ALARMS.LICENSE_REVERIFY, { periodInMinutes: REVERIFY_MINUTES, delayInMinutes: REVERIFY_MINUTES });
  /** @type {StoredLicense | null} */
  const lic = await store.get(KEYS.LICENSE);
  if (lic?.status === 'active' && now() - lic.checkedAt >= REVERIFY_MINUTES * 60_000) await reverify(now);
}
