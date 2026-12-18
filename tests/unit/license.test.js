// License client (service worker side) against the real Worker code, in process (LIC-06..12, QA P1-LIC-02/03).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChrome } from '../helpers/chrome-mock.js';
import worker from '../../worker/src/index.js';
import { MemoryKV } from '../../worker/test/memory-kv.js';
import { QA_RECORDS } from '../../worker/scripts/seed.mjs';
import { activate, deactivate, ensureReverify, getDeviceId, getView, reverify, resetDevices } from '../../extension/src/background/license.js';
import { consumeCsv } from '../../extension/src/background/csv-quota.js';
import { getUsage } from '../../extension/src/background/usage.js';
import { KEYS } from '../../extension/src/shared/storage-keys.js';
import { ALARMS } from '../../extension/src/shared/alarms.js';
import { FEATURES, hasFeature, maskKey } from '../../extension/src/shared/entitlements.js';
import { decorateAlert } from '../../extension/src/content/lib/runtime.js';

const ORIGIN = 'https://license.closetpilot.test';
/** @type {ReturnType<typeof installChrome>} */
let mock;
/** @type {MemoryKV} */
let kv;
/** @type {Array<{ url: string, init: RequestInit }>} */
let calls;
/** @type {'up' | 'down' | 'error500' | 'html' | 'fake200' | 'empty200'} */
let network;

let testIp = 0;

beforeEach(() => {
  testIp++;
  mock = installChrome();
  kv = new MemoryKV();
  for (const r of QA_RECORDS) kv.map.set(r.license_key, JSON.stringify(r));
  calls = [];
  network = 'up';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
      calls.push({ url, init });
      if (network === 'down') throw new TypeError('Failed to fetch');
      if (network === 'error500') return new Response('{"error":"SERVER_ERROR"}', { status: 500 });
      if (network === 'html') return new Response('<html>bad gateway</html>', { status: 502 });
      // A proxy or misconfigured server that answers 200 but says no, or 200 with no JSON at all.
      if (network === 'fake200') return new Response('{"authenticated":false,"reason":"INVALID_KEY"}', { status: 200 });
      if (network === 'empty200') return new Response('<html>ok</html>', { status: 200 });
      // Each test is its own client IP, so the Worker's per-IP rate limit (module state) never leaks between tests.
      const headers = { ...(/** @type {Record<string, string>} */ (init.headers ?? {})), 'CF-Connecting-IP': `10.9.${testIp >> 8}.${testIp & 255}` };
      return worker.fetch(new Request(url, { ...init, headers }), { LICENSE_KV: kv, STRIPE_WEBHOOK_SECRET: 's' });
    }),
  );
});

describe('activation (LIC-06, P1-LIC-02)', () => {
  it('activates LTD_VALID_3DEV, stores it, unlocks Pro limits and shows only a masked key', async () => {
    const r = await activate(' ltd_valid_3dev ');
    expect(r).toMatchObject({ ok: true, message: 'Pro Lifetime unlocked on this browser.' });
    expect(r.view).toMatchObject({ plan: 'pro', status: 'active', maskedKey: 'LTD_****3DEV', devicesUsed: 1, deviceLimit: 3, configured: true });
    expect(JSON.stringify(r.view)).not.toContain('LTD_VALID_3DEV');
    expect(mock.data[KEYS.LICENSE]).toMatchObject({ key: 'LTD_VALID_3DEV', status: 'active' });
    expect(await getUsage()).toMatchObject({ plan: 'pro', limit: 4500 });
  });

  it('LIC-12: sends only the license key and device id to the Worker, never BYOK keys', async () => {
    mock.data[KEYS.BYOK] = { provider: 'gemini', keys: { gemini: 'AIzaSECRET_GEMINI_KEY_123' } };
    mock.data.cp_2captcha_key = 'SECRET2CAPTCHA';
    await activate('LTD_VALID_3DEV');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${ORIGIN}/api/v1/license/activate`);
    expect(Object.keys(JSON.parse(String(calls[0].init.body))).sort()).toEqual(['device_id', 'license_key']);
    expect(calls[0].init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(calls[0].init.credentials).toBe('omit');
    expect(JSON.stringify(calls)).not.toMatch(/SECRET/);
  });

  it('uses one persistent random device id per browser', async () => {
    const a = await getDeviceId();
    expect(a).toMatch(/^cp_dev_[0-9a-f]{16}$/);
    expect(await getDeviceId()).toBe(a);
  });

  it('rejects empty or malformed keys without calling the server', async () => {
    expect((await activate('')).reason).toBe('MISSING_PARAMETERS');
    expect(await activate('hello')).toMatchObject({ ok: false, reason: 'BAD_FORMAT' });
    expect(calls).toHaveLength(0);
  });

  it('maps server answers to plain English', async () => {
    expect(await activate('LTD_NOT_A_REAL_KEY')).toMatchObject({ reason: 'INVALID_KEY', message: 'License key not found. Check for typos and try again.' });
    expect(await activate('LTD_REFUNDED')).toMatchObject({ reason: 'LICENSE_SUSPENDED' });
    const full = await activate('LTD_FULL_3DEV');
    expect(full.reason).toBe('DEVICE_LIMIT_EXCEEDED');
    expect(full.message).toContain('All 3 device slots for this license are in use');
    expect(full.message).toContain('Deactivate This Device');
    expect(full.view.plan).toBe('free');
  });

  it('network and server failures leave the plan unchanged with a clear message', async () => {
    network = 'down';
    expect(await activate('LTD_VALID_3DEV')).toMatchObject({ ok: false, reason: 'NETWORK_ERROR' });
    network = 'html';
    expect(await activate('LTD_VALID_3DEV')).toMatchObject({ ok: false, reason: 'SERVER_ERROR' });
    expect(mock.data[KEYS.LICENSE]).toBeUndefined();
  });

  it('a 200 reply never unlocks Pro unless the body confirms it', async () => {
    network = 'fake200';
    expect(await activate('LTD_VALID_3DEV')).toMatchObject({ ok: false, reason: 'INVALID_KEY' });
    network = 'empty200';
    expect(await activate('LTD_VALID_3DEV')).toMatchObject({ ok: false, reason: 'SERVER_ERROR' });
    expect(mock.data[KEYS.LICENSE]).toBeUndefined();
    expect((await getView()).plan).toBe('free');
  });

  it('a 200 reply without JSON during the re-check keeps Pro (not a definitive answer)', async () => {
    await activate('LTD_VALID_3DEV');
    network = 'empty200';
    expect(await reverify()).toBe('kept');
    expect((await getView()).plan).toBe('pro');
  });
});

describe('devices (LIC-08, WK-03, WK-04)', () => {
  it('a 4th device is refused, Deactivate This Device on an old one frees a slot', async () => {
    const devices = ['cp_dev_1111111111111111', 'cp_dev_2222222222222222', 'cp_dev_3333333333333333'];
    for (const d of devices) {
      mock.data[KEYS.DEVICE_ID] = d;
      delete mock.data[KEYS.LICENSE];
      expect((await activate('LTD_VALID_3DEV')).ok).toBe(true);
    }
    // Device 2 deactivates itself.
    mock.data[KEYS.DEVICE_ID] = devices[1];
    expect(await deactivate()).toMatchObject({ ok: true, reason: '' });
    expect(mock.data[KEYS.LICENSE]).toBeNull();
    // A 4th device now fits.
    mock.data[KEYS.DEVICE_ID] = 'cp_dev_4444444444444444';
    expect((await activate('LTD_VALID_3DEV')).ok).toBe(true);
    expect(kv.read('LTD_VALID_3DEV').activated_devices).toEqual([devices[0], devices[2], 'cp_dev_4444444444444444']);
  });

  it('reset all devices needs the purchase email, then this browser can activate', async () => {
    expect((await activate('LTD_FULL_3DEV')).reason).toBe('DEVICE_LIMIT_EXCEEDED');
    expect(await resetDevices('LTD_FULL_3DEV', 'wrong@example.com')).toMatchObject({ ok: false, reason: 'EMAIL_MISMATCH' });
    expect(await resetDevices('LTD_FULL_3DEV', 'nope')).toMatchObject({ ok: false, reason: 'MISSING_PARAMETERS' });
    expect(await resetDevices('ltd_full_3dev', 'qa@example.com')).toMatchObject({ ok: true });
    expect((await activate('LTD_FULL_3DEV')).ok).toBe(true);
  });

  it('resetting the key active on this browser clears the local copy too, so the UI matches the server', async () => {
    await activate('LTD_VALID_3DEV');
    const r = await resetDevices('LTD_VALID_3DEV', 'qa@example.com');
    expect(r.ok).toBe(true);
    expect(mock.data[KEYS.LICENSE]).toBeNull();
    expect(r.view.plan).toBe('free');
    expect(kv.read('LTD_VALID_3DEV').activated_devices).toEqual([]);
  });

  it('resetting a different key leaves this browser\'s license alone; a failed reset changes nothing', async () => {
    await activate('LTD_VALID_3DEV');
    expect((await resetDevices('LTD_FULL_3DEV', 'qa@example.com')).ok).toBe(true);
    expect(mock.data[KEYS.LICENSE]).toMatchObject({ key: 'LTD_VALID_3DEV', status: 'active' });
    expect((await resetDevices('LTD_VALID_3DEV', 'wrong@example.com')).ok).toBe(false);
    expect(mock.data[KEYS.LICENSE]).toMatchObject({ key: 'LTD_VALID_3DEV', status: 'active' });
  });

  it('from the Pro view an empty key resets the active license; with no active license it asks for the key', async () => {
    expect(await resetDevices('', 'qa@example.com')).toMatchObject({ ok: false, reason: 'MISSING_PARAMETERS' });
    await activate('LTD_VALID_3DEV');
    expect((await resetDevices('', 'wrong@example.com')).reason).toBe('EMAIL_MISMATCH');
    expect(mock.data[KEYS.LICENSE]).toMatchObject({ key: 'LTD_VALID_3DEV', status: 'active' });
    const r = await resetDevices('  ', 'qa@example.com');
    expect(r).toMatchObject({ ok: true });
    expect(r.message).toContain('this browser included');
    expect(r.view.plan).toBe('free');
    expect(JSON.stringify(r)).not.toContain('LTD_VALID_3DEV');
    expect(kv.read('LTD_VALID_3DEV').activated_devices).toEqual([]);
  });

  it('deactivating while offline still returns this browser to Free and says the slot may still count', async () => {
    await activate('LTD_VALID_3DEV');
    network = 'down';
    const r = await deactivate();
    expect(r.ok).toBe(true);
    expect(r.message).toContain('could not be reached');
    expect((await getView()).plan).toBe('free');
  });
});

describe('silent 24 h re-check (LIC-09, LIC-10, P1-LIC-03)', () => {
  it('refreshes the check time while the license is fine', async () => {
    await activate('LTD_VALID_3DEV', () => 1000);
    expect(await reverify(() => 5000)).toBe('ok');
    expect(mock.data[KEYS.LICENSE].checkedAt).toBe(5000);
  });

  it('a refund returns this browser to Free limits with a notice', async () => {
    await activate('LTD_VALID_3DEV');
    const rec = kv.read('LTD_VALID_3DEV');
    kv.map.set('LTD_VALID_3DEV', JSON.stringify({ ...rec, status: 'refunded' }));
    expect(await reverify()).toBe('downgraded');
    const v = await getView();
    expect(v).toMatchObject({ plan: 'free', status: 'suspended' });
    expect(v.notice).toContain('refunded or suspended');
    expect(await getUsage()).toMatchObject({ plan: 'free', limit: 50 });
  });

  it('a device reset elsewhere also downgrades (device no longer bound and slots full)', async () => {
    mock.data[KEYS.DEVICE_ID] = 'cp_dev_5555555555555555';
    await activate('LTD_VALID_3DEV');
    const rec = kv.read('LTD_VALID_3DEV');
    kv.map.set('LTD_VALID_3DEV', JSON.stringify({ ...rec, activated_devices: ['a1234567', 'b1234567', 'c1234567'] }));
    expect(await reverify()).toBe('downgraded');
    expect((await getView()).status).toBe('device_removed');
  });

  it.each(['down', 'error500', 'html'])('network problem (%s) never downgrades Pro', async (mode) => {
    await activate('LTD_VALID_3DEV', () => 1000);
    network = /** @type {any} */ (mode);
    expect(await reverify(() => 9000)).toBe('kept');
    expect(mock.data[KEYS.LICENSE]).toMatchObject({ status: 'active', checkedAt: 1000 });
    expect((await getView()).plan).toBe('pro');
  });

  it('creates the 24 h alarm once without restarting it, and re-checks at startup when overdue', async () => {
    await ensureReverify();
    expect(mock.alarms.get(ALARMS.LICENSE_REVERIFY)).toEqual({ periodInMinutes: 1440, delayInMinutes: 1440 });
    mock.chrome.alarms.create.mockClear();
    await ensureReverify();
    expect(mock.chrome.alarms.create).not.toHaveBeenCalled();
    await activate('LTD_VALID_3DEV', () => 0);
    calls = [];
    await ensureReverify(() => 23 * 3600_000);
    expect(calls).toHaveLength(0);
    await ensureReverify(() => 24 * 3600_000);
    expect(calls).toHaveLength(1);
  });
});

describe('not configured build', () => {
  it('explains that activation is unavailable and makes no request', async () => {
    vi.resetModules();
    vi.doMock('../../extension/src/config/license.js', async (orig) => ({ .../** @type {any} */ (await orig()), WORKER_ORIGIN: '' }));
    const mod = await import('../../extension/src/background/license.js');
    const r = await mod.activate('LTD_VALID_3DEV');
    expect(r).toMatchObject({ ok: false, reason: 'NOT_CONFIGURED' });
    expect(r.view.configured).toBe(false);
    expect(calls).toHaveLength(0);
    vi.doUnmock('../../extension/src/config/license.js');
  });
});

describe('free tier and features (LIC-02, LIC-07)', () => {
  it('free plan gets 1 CSV backup per local day; Pro is unlimited', async () => {
    const d = (day) => () => new Date(2026, 11, day, 10);
    expect(await consumeCsv(d(16))).toMatchObject({ allowed: true, plan: 'free' });
    const second = await consumeCsv(d(16));
    expect(second).toMatchObject({ allowed: false });
    expect(second.message).toContain('1 CSV backup per day');
    expect(await consumeCsv(d(17))).toMatchObject({ allowed: true });
    mock.data[KEYS.LICENSE] = { status: 'active' };
    expect(await consumeCsv(d(17))).toMatchObject({ allowed: true, plan: 'pro' });
    expect(await consumeCsv(d(17))).toMatchObject({ allowed: true, plan: 'pro' });
  });

  it('Pro unlocks OTL, sorter, AI and scheduling; Free keeps sharing, CSV, comps, party share', () => {
    for (const f of ['offerToLikers', 'closetSorter', 'aiOptimizer', 'scheduledSharing']) {
      expect(hasFeature('free', /** @type {any} */ (f))).toBe(false);
      expect(hasFeature('pro', /** @type {any} */ (f))).toBe(true);
    }
    for (const f of ['share', 'csvBackup', 'soldComps', 'partyShare']) expect(hasFeature('free', /** @type {any} */ (f))).toBe(true);
    expect(hasFeature('pro', /** @type {any} */ ('unknown'))).toBe(false);
    expect(Object.values(FEATURES).every((v) => v === 'free' || v === 'pro')).toBe(true);
  });

  it('masks keys', () => {
    expect(maskKey('LTD_9941A8B2')).toBe('LTD_****A8B2');
    expect(maskKey('LTD_AB')).toBe('LTD_****');
    expect(maskKey('')).toBe('');
  });

  it('LIC-04: the free cap alert becomes the Unlock Unlimited Pro prompt; Pro cap stays plain', () => {
    const free = decorateAlert({ id: 'cap', level: 'warning', title: 'Daily limit reached', text: 'x', plan: 'free' });
    expect(free).toMatchObject({ title: 'Unlock Unlimited Pro (Lifetime Deal)', action: { label: 'Enter license key', tab: 'settings', focus: 'cp-license-key' } });
    expect(free.text).toContain('50 free shares');
    expect(free.link).toBeUndefined();
    expect(decorateAlert({ id: 'cap', level: 'warning', title: 'Daily limit reached', text: 'x', plan: 'pro' }).title).toBe('Daily limit reached');
  });
});
