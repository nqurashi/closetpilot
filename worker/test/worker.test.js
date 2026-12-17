import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/index.js';
import { createHmac } from 'node:crypto';
import { MAX_BODY_BYTES, MAX_WEBHOOK_BYTES } from '../src/http.js';
import { keyForSession, paymentKvKey } from '../src/stripe.js';
import { createRateLimiter, timingSafeEqual } from '../src/security.js';
import { QA_RECORDS } from '../scripts/seed.mjs';
import { MemoryKV } from './memory-kv.js';

const BASE = 'https://lic.example';
const SECRET = 'whsec_test_secret_0123456789';
/** @type {MemoryKV} */
let kv;
/** @type {any} */
let env;
let ipCounter = 0;

beforeEach(() => {
  kv = new MemoryKV();
  for (const r of QA_RECORDS) kv.map.set(r.license_key, JSON.stringify(r));
  env = { LICENSE_KV: kv, STRIPE_WEBHOOK_SECRET: SECRET };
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

  it('LTD_FULL_3DEV refuses a new device but still accepts a bound one (the 24 h heartbeat never fails when full)', async () => {
    expect((await activate('LTD_FULL_3DEV', 'cp_dev_newdevice')).body.reason).toBe('DEVICE_LIMIT_EXCEEDED');
    const beat = await activate('LTD_FULL_3DEV', 'qa_device_two');
    expect(beat.status).toBe(200);
    expect(beat.body).toMatchObject({ authenticated: true, devices_used: 3, device_limit: 3 });
    expect(kv.read('LTD_FULL_3DEV').activated_devices).toHaveLength(3);
  });

  it('every refusal is a 4xx, never a 200 with authenticated: false', async () => {
    const cases = [
      activate('LTD_FULL_3DEV', 'cp_dev_newdevice'),
      activate('LTD_REFUNDED', 'cp_dev_aaaaaaaa'),
      activate('LTD_NOPE_NOPE', 'cp_dev_aaaaaaaa'),
      post('/api/v1/license/activate', { license_key: '' }),
    ];
    for (const r of await Promise.all(cases)) {
      expect(r.body.authenticated).toBe(false);
      expect([400, 403]).toContain(r.status);
    }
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

describe('Stripe webhook (WK-05, WK-06)', () => {
  const SESSION = 'cs_test_a1B2c3D4e5F6g7H8';
  /** Stripe-Signature for a body, computed independently with node:crypto. */
  const sign = (/** @type {string} */ body, t = Math.floor(Date.now() / 1000), secret = SECRET) =>
    `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`, 'utf8').digest('hex')}`;
  /** @param {any} event @param {string} [header] */
  const hook = (event, header) => {
    const body = JSON.stringify(event);
    return post('/api/v1/webhook/provision', body, { 'Stripe-Signature': header ?? sign(body) });
  };
  const completed = (over = {}) => ({
    id: 'evt_1',
    type: 'checkout.session.completed',
    data: {
      object: {
        id: SESSION,
        object: 'checkout.session',
        payment_status: 'paid',
        payment_intent: 'pi_test_123',
        customer_details: { email: 'Buyer@Example.com', name: 'A Buyer' },
        metadata: { plan_id: 'tier_2' },
        ...over,
      },
    },
  });
  const thanks = (/** @type {string} */ q) => worker.fetch(new Request(`${BASE}/thanks${q}`, { headers: { 'CF-Connecting-IP': `10.1.0.${ipCounter % 250}` } }), env);

  it('rejects a missing, wrong, stale or replayed signature, and everything when no secret is configured', async () => {
    const body = JSON.stringify(completed());
    const now = Math.floor(Date.now() / 1000);
    expect((await post('/api/v1/webhook/provision', body)).status).toBe(401);
    expect((await post('/api/v1/webhook/provision', body, { 'Stripe-Signature': sign(body, now, 'whsec_wrong') })).status).toBe(401);
    expect((await post('/api/v1/webhook/provision', body, { 'Stripe-Signature': sign(body, now - 301) })).status).toBe(401);
    expect((await post('/api/v1/webhook/provision', `${body} `, { 'Stripe-Signature': sign(body) })).status).toBe(401);
    expect((await post('/api/v1/webhook/provision', body, { Authorization: `Bearer ${SECRET}` })).status).toBe(401);
    expect(kv.map.size).toBe(QA_RECORDS.length);
    env.STRIPE_WEBHOOK_SECRET = '';
    expect((await post('/api/v1/webhook/provision', body, { 'Stripe-Signature': sign(body, now, '') })).status).toBe(401);
  });

  it('accepts any valid v1 entry while a secret is being rolled', async () => {
    const body = JSON.stringify(completed());
    const t = Math.floor(Date.now() / 1000);
    const good = sign(body, t).split(',')[1];
    const r = await post('/api/v1/webhook/provision', body, { 'Stripe-Signature': `t=${t},v1=${'0'.repeat(64)},${good}` });
    expect(r.status).toBe(200);
  });

  it('checkout.session.completed creates a key for customer_details.email with the plan device limit', async () => {
    const r = await hook(completed());
    expect(r).toMatchObject({ status: 200, body: { received: true, provisioned: true, existing: false } });
    const key = await keyForSession(SECRET, SESSION);
    expect(key).toMatch(/^LTD_[0-9A-F]{16}$/);
    expect(kv.read(key)).toMatchObject({ license_key: key, owner_email: 'buyer@example.com', plan: 'tier_2', status: 'active', activated_devices: [], device_limit: 10 });
    expect(kv.map.get(paymentKvKey('pi_test_123'))).toBe(key);
    // The new key activates like any other.
    expect((await activate(key, 'cp_dev_aaaaaaaa')).status).toBe(200);
  });

  it('a retried or duplicated event lands on the same key and never wipes its devices', async () => {
    await hook(completed());
    const key = await keyForSession(SECRET, SESSION);
    await activate(key, 'cp_dev_aaaaaaaa');
    const again = await hook(completed());
    expect(again.body).toMatchObject({ provisioned: true, existing: true });
    expect(kv.read(key).activated_devices).toEqual(['cp_dev_aaaaaaaa']);
    expect([...kv.map.keys()].filter((k) => k.startsWith('LTD_') && !QA_RECORDS.some((q) => q.license_key === k))).toEqual([key]);
  });

  it('unpaid sessions wait for async_payment_succeeded; unknown plans fall back to tier_1', async () => {
    expect((await hook(completed({ payment_status: 'unpaid' }))).body).toMatchObject({ provisioned: false, reason: 'UNPAID' });
    expect(await kv.get(await keyForSession(SECRET, SESSION))).toBeNull();
    const ok = await hook({ ...completed({ metadata: { plan_id: 'bogus' } }), type: 'checkout.session.async_payment_succeeded' });
    expect(ok.body.provisioned).toBe(true);
    expect(kv.read(await keyForSession(SECRET, SESSION))).toMatchObject({ plan: 'tier_1', device_limit: 3 });
  });

  it('a full refund or a dispute suspends the key; a partial refund does not', async () => {
    await hook(completed());
    const key = await keyForSession(SECRET, SESSION);
    const charge = (/** @type {string} */ type, /** @type {any} */ over) => hook({ id: 'evt_2', type, data: { object: { id: 'ch_1', payment_intent: 'pi_test_123', ...over } } });
    expect((await charge('charge.refunded', { refunded: false, amount_refunded: 100 })).body).toMatchObject({ changed: false });
    expect(kv.read(key).status).toBe('active');
    expect((await charge('charge.refunded', { refunded: true })).body).toMatchObject({ found: true, status: 'refunded' });
    expect((await activate(key, 'cp_dev_aaaaaaaa')).body.reason).toBe('LICENSE_SUSPENDED');
    expect((await charge('charge.dispute.created', {})).body).toMatchObject({ found: true, status: 'revoked' });
    expect((await hook({ id: 'evt_3', type: 'charge.refunded', data: { object: { refunded: true, payment_intent: 'pi_unknown' } } })).body).toMatchObject({ found: false });
  });

  it('acknowledges other event types and validates the session', async () => {
    expect((await hook({ id: 'evt_4', type: 'customer.created', data: { object: {} } })).body).toMatchObject({ received: true, ignored: true });
    expect((await hook(completed({ customer_details: { email: 'nope' } }))).status).toBe(400);
    expect((await hook(completed({ id: 'not-a-session' }))).status).toBe(400);
    const big = JSON.stringify({ ...completed(), pad: 'x'.repeat(MAX_WEBHOOK_BYTES) });
    expect((await post('/api/v1/webhook/provision', big, { 'Stripe-Signature': sign(big) })).status).toBe(413);
  });

  it('the thank-you page shows the key once the webhook created it, safely', async () => {
    const pending = await thanks(`?session_id=${SESSION}`);
    expect(pending.status).toBe(200);
    expect(await pending.text()).toContain('http-equiv="refresh"');
    await hook(completed());
    const ready = await thanks(`?session_id=${SESSION}`);
    const html = await ready.text();
    expect(html).toContain(await keyForSession(SECRET, SESSION));
    expect(html).not.toMatch(/<script/i);
    expect(ready.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(ready.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(ready.headers.get('Cache-Control')).toBe('no-store');
    expect((await thanks('?session_id=<script>')).status).toBe(400);
    expect((await thanks('')).status).toBe(400);
    await hook({ id: 'evt_5', type: 'charge.refunded', data: { object: { refunded: true, payment_intent: 'pi_test_123' } } });
    const refunded = await (await thanks(`?session_id=${SESSION}`)).text();
    expect(refunded).toContain('not active');
    expect(refunded).not.toContain(await keyForSession(SECRET, SESSION));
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
