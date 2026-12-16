import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/index.js';
import { MAX_BODY_BYTES } from '../src/http.js';
import { createRateLimiter, timingSafeEqual } from '../src/security.js';
import { QA_RECORDS } from '../scripts/seed.mjs';
import { MemoryKV } from './memory-kv.js';

const BASE = 'https://lic.example';
const SECRET = 'test-secret-token';
/** @type {MemoryKV} */
let kv;
/** @type {any} */
let env;
let ipCounter = 0;

beforeEach(() => {
  kv = new MemoryKV();
  for (const r of QA_RECORDS) kv.map.set(r.license_key, JSON.stringify(r));
  env = { LICENSE_KV: kv, WEBHOOK_SECRET_TOKEN: SECRET };
  ipCounter++;
});

/**
 * @param {string} path
 * @param {unknown} body
 * @param {Record<string, string>} [headers]
 */
async function post(path, body, headers = {}) {
  const res = await worker.fetch(
    new Request(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.0.0.${ipCounter % 250}`, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env,
  );
  return { status: res.status, body: /** @type {any} */ (await res.json()), headers: res.headers };
}

const activate = (key, device) => post('/api/v1/license/activate', { license_key: key, device_id: device });

describe('activate (WK-01, WK-02, QA P1-LIC-02, P1-LIC-03)', () => {
  it('LTD_VALID_3DEV: three devices succeed, the fourth gets 403 DEVICE_LIMIT_EXCEEDED', async () => {
    for (const [i, d] of ['cp_dev_aaaaaaaa', 'cp_dev_bbbbbbbb', 'cp_dev_cccccccc'].entries()) {
      const r = await activate('LTD_VALID_3DEV', d);
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ authenticated: true, status: 'active', plan: 'tier_1', devices_used: i + 1, device_limit: 3 });
    }
    const fourth = await activate('LTD_VALID_3DEV', 'cp_dev_dddddddd');
    expect(fourth.status).toBe(403);
    expect(fourth.body).toMatchObject({ authenticated: false, reason: 'DEVICE_LIMIT_EXCEEDED', devices_used: 3, device_limit: 3 });
    expect(kv.read('LTD_VALID_3DEV').last_activated_at).toMatch(/^\d{4}-/);
  });

  it('re-activating a bound device is idempotent (the 24 h re-check)', async () => {
    await activate('LTD_VALID_3DEV', 'cp_dev_aaaaaaaa');
    const again = await activate('LTD_VALID_3DEV', 'cp_dev_aaaaaaaa');
    expect(again.body.devices_used).toBe(1);
    expect(kv.read('LTD_VALID_3DEV').activated_devices).toEqual(['cp_dev_aaaaaaaa']);
  });

  it('LTD_FULL_3DEV refuses a new device but still accepts a bound one', async () => {
    expect((await activate('LTD_FULL_3DEV', 'cp_dev_newdevice')).body.reason).toBe('DEVICE_LIMIT_EXCEEDED');
    expect((await activate('LTD_FULL_3DEV', 'qa_device_two')).status).toBe(200);
  });

  it('LTD_REFUNDED returns 403 LICENSE_SUSPENDED; refunded and revoked too', async () => {
    const r = await activate('LTD_REFUNDED', 'cp_dev_aaaaaaaa');
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ authenticated: false, reason: 'LICENSE_SUSPENDED', message: 'This license has been refunded or suspended.' });
    for (const status of ['refunded', 'revoked']) {
      kv.map.set('LTD_X_STATUS', JSON.stringify({ ...QA_RECORDS[0], license_key: 'LTD_X_STATUS', status }));
      expect((await activate('LTD_X_STATUS', 'cp_dev_aaaaaaaa')).body.reason).toBe('LICENSE_SUSPENDED');
    }
  });

  it('trims and uppercases the key', async () => {
    expect((await activate('  ltd_valid_3dev ', 'cp_dev_aaaaaaaa')).status).toBe(200);
  });

  it('unknown or malformed keys return 403 INVALID_KEY', async () => {
    expect((await activate('LTD_NOPE', 'cp_dev_aaaaaaaa')).body).toMatchObject({ reason: 'INVALID_KEY' });
    expect((await activate('not a key', 'cp_dev_aaaaaaaa')).status).toBe(403);
  });

  it('missing or malformed parameters return 400 MISSING_PARAMETERS', async () => {
    expect((await post('/api/v1/license/activate', { license_key: 'LTD_VALID_3DEV' })).body).toMatchObject({ reason: 'MISSING_PARAMETERS' });
    expect((await activate('LTD_VALID_3DEV', 'x')).status).toBe(400);
    expect((await post('/api/v1/license/activate', '{not json')).status).toBe(400);
  });
});

describe('deactivate and reset (WK-03, WK-04)', () => {
  it('deactivate frees exactly this device, so a fourth device can then activate', async () => {
    for (const d of ['cp_dev_aaaaaaaa', 'cp_dev_bbbbbbbb', 'cp_dev_cccccccc']) await activate('LTD_VALID_3DEV', d);
    const r = await post('/api/v1/license/deactivate', { license_key: 'LTD_VALID_3DEV', device_id: 'cp_dev_bbbbbbbb' });
    expect(r.body).toEqual({ success: true, devices_used: 2, device_limit: 3 });
    expect((await activate('LTD_VALID_3DEV', 'cp_dev_dddddddd')).status).toBe(200);
    const again = await post('/api/v1/license/deactivate', { license_key: 'LTD_VALID_3DEV', device_id: 'cp_dev_bbbbbbbb' });
    expect(again.body.devices_used).toBe(3);
  });

  it('reset-devices clears all slots only with the purchase email', async () => {
    const wrong = await post('/api/v1/license/reset-devices', { license_key: 'LTD_FULL_3DEV', owner_email: 'x@example.com' });
    expect(wrong).toMatchObject({ status: 403, body: { reason: 'EMAIL_MISMATCH' } });
    const ok = await post('/api/v1/license/reset-devices', { license_key: 'LTD_FULL_3DEV', owner_email: ' QA@Example.com ' });
    expect(ok.body).toMatchObject({ success: true, devices_used: 0 });
    expect(kv.read('LTD_FULL_3DEV').activated_devices).toEqual([]);
  });
});

describe('webhook provisioning (WK-05, WK-06)', () => {
  const hook = (body, token = SECRET) => post('/api/v1/webhook/provision', body, { Authorization: `Bearer ${token}` });

  it('rejects a wrong or missing token, and everything when no secret is configured', async () => {
    expect((await hook({ email: 'a@b.co' }, 'wrong')).status).toBe(401);
    expect((await post('/api/v1/webhook/provision', { email: 'a@b.co' })).status).toBe(401);
    env.WEBHOOK_SECRET_TOKEN = '';
    expect((await hook({ email: 'a@b.co' }, '')).status).toBe(401);
  });

  it('creates an LTD_ key with the KV schema and the plan device limit', async () => {
    const r = await hook({ action: 'activate', email: 'Buyer@Example.com', plan_id: 'tier_2' });
    expect(r.status).toBe(201);
    expect(r.body.license_key).toMatch(/^LTD_[0-9A-F]{12}$/);
    const rec = kv.read(r.body.license_key);
    expect(rec).toMatchObject({ license_key: r.body.license_key, owner_email: 'buyer@example.com', plan: 'tier_2', status: 'active', activated_devices: [], device_limit: 10 });
    expect(rec.created_at).toMatch(/^\d{4}-/);
    expect((await hook({ email: 'c@d.co', plan_id: 'tier_3' })).status).toBe(201);
    expect((await hook({ email: 'c@d.co', plan_id: 'bogus' })).body.license_key).toMatch(/^LTD_/);
  });

  it('a retried webhook for an existing key does not wipe its devices', async () => {
    await activate('LTD_VALID_3DEV', 'cp_dev_aaaaaaaa');
    const r = await hook({ action: 'activate', email: 'qa@example.com', license_key: 'LTD_VALID_3DEV' });
    expect(r.body).toMatchObject({ existing: true });
    expect(kv.read('LTD_VALID_3DEV').activated_devices).toEqual(['cp_dev_aaaaaaaa']);
  });

  it('refund and revoke make the key non-active, then activation fails with LICENSE_SUSPENDED', async () => {
    expect((await hook({ action: 'refund', license_key: 'ltd_valid_3dev' })).body).toMatchObject({ found: true, status: 'refunded' });
    expect((await activate('LTD_VALID_3DEV', 'cp_dev_aaaaaaaa')).body.reason).toBe('LICENSE_SUSPENDED');
    expect((await hook({ action: 'revoke', license_key: 'LTD_FULL_3DEV' })).body.status).toBe('revoked');
    expect((await hook({ action: 'refund', license_key: 'LTD_UNKNOWN' })).body).toMatchObject({ found: false });
  });

  it('validates input', async () => {
    expect((await hook({ action: 'activate' })).status).toBe(400);
    expect((await hook({ action: 'teleport', email: 'a@b.co' })).status).toBe(400);
    expect((await hook({ action: 'activate', email: 'a@b.co', license_key: 'bad key!' })).status).toBe(400);
  });
});

describe('HTTP behaviour and hardening (WK-07, WK-10)', () => {
  it('answers OPTIONS preflight and echoes only extension origins', async () => {
    const pre = await worker.fetch(new Request(`${BASE}/api/v1/license/activate`, { method: 'OPTIONS', headers: { Origin: 'chrome-extension://abcdefghijklmnop' } }), env);
    expect(pre.status).toBe(204);
    expect(pre.headers.get('Access-Control-Allow-Origin')).toBe('chrome-extension://abcdefghijklmnop');
    expect(pre.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    const web = await worker.fetch(new Request(`${BASE}/api/v1/license/activate`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
    expect(web.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const r = await post('/api/v1/license/activate', { license_key: 'LTD_VALID_3DEV', device_id: 'cp_dev_aaaaaaaa' }, { Origin: 'chrome-extension://abcdefghijklmnop' });
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('chrome-extension://abcdefghijklmnop');
  });

  it('rejects oversized bodies with 413', async () => {
    const big = JSON.stringify({ license_key: 'LTD_VALID_3DEV', device_id: 'cp_dev_aaaaaaaa', pad: 'x'.repeat(MAX_BODY_BYTES) });
    expect((await post('/api/v1/license/activate', big)).status).toBe(413);
  });

  it('rate-limits license calls per IP', async () => {
    const statuses = [];
    for (let i = 0; i < 32; i++) statuses.push((await post('/api/v1/license/activate', { license_key: 'LTD_NOPE', device_id: 'cp_dev_aaaaaaaa' }, { 'CF-Connecting-IP': '203.0.113.9' })).status);
    expect(statuses.slice(0, 30).every((s) => s === 403)).toBe(true);
    expect(statuses.slice(30)).toEqual([429, 429]);
  });

  it('never leaks internal errors or stack traces', async () => {
    env.LICENSE_KV = { get: async () => { throw new Error('kv exploded at line 12'); }, put: async () => {} };
    const r = await activate('LTD_VALID_3DEV', 'cp_dev_aaaaaaaa');
    expect(r).toMatchObject({ status: 500, body: { error: 'SERVER_ERROR' } });
    expect(JSON.stringify(r.body)).not.toContain('exploded');
  });

  it('405 on wrong method, 404 on unknown path, /health ok, no-store', async () => {
    expect((await worker.fetch(new Request(`${BASE}/api/v1/license/activate`), env)).status).toBe(405);
    expect((await worker.fetch(new Request(`${BASE}/nope`), env)).status).toBe(404);
    const h = await worker.fetch(new Request(`${BASE}/health`), env);
    expect(await h.json()).toEqual({ ok: true });
    expect(h.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('security helpers', () => {
  it('timingSafeEqual', async () => {
    expect(await timingSafeEqual('Bearer abc', 'Bearer abc')).toBe(true);
    expect(await timingSafeEqual('Bearer abd', 'Bearer abc')).toBe(false);
    expect(await timingSafeEqual('', 'Bearer abc')).toBe(false);
  });

  it('rate limiter window resets', () => {
    let t = 0;
    const allow = createRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
    expect([allow('a'), allow('a'), allow('a'), allow('b')]).toEqual([true, true, false, true]);
    t = 1000;
    expect(allow('a')).toBe(true);
  });
});
