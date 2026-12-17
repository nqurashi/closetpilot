// ClosetPilot licensing Worker (Cloudflare Workers + KV).
// Bindings: LICENSE_KV (KV namespace), STRIPE_WEBHOOK_SECRET (secret, the Stripe endpoint signing secret whsec_...).
import { HttpError, MAX_WEBHOOK_BYTES, corsHeaders, json, parseJsonObject, readJson, readText } from './http.js';
import { activate, deactivate, loadRecord, resetDevices } from './license.js';
import { createRateLimiter } from './security.js';
import { handleStripeEvent, keyForSession, verifyStripeSignature } from './stripe.js';
import { thanksPage } from './thanks.js';

/** @typedef {{ LICENSE_KV: import('./license.js').LicenseKV, STRIPE_WEBHOOK_SECRET?: string }} Env */

/** 30 license calls per minute per IP per isolate. */
const limitLicense = createRateLimiter({ limit: 30, windowMs: 60_000 });

const LICENSE_ROUTES = {
  '/api/v1/license/activate': activate,
  '/api/v1/license/deactivate': deactivate,
  '/api/v1/license/reset-devices': resetDevices,
};

/**
 * @param {Request} request
 * @param {Env} env
 */
async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === 'GET' && path === '/health') return json({ ok: true });

  if (path in LICENSE_ROUTES) {
    if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST, OPTIONS' });
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!limitLicense(ip)) return json({ authenticated: false, reason: 'RATE_LIMITED', message: 'Too many attempts. Please wait a minute.' }, 429, { 'Retry-After': '60' });
    const body = await readJson(request);
    const handler = LICENSE_ROUTES[/** @type {keyof typeof LICENSE_ROUTES} */ (path)];
    const out = await handler(env.LICENSE_KV, body);
    // Refusals are thrown as HttpError with 400/403. This guard makes sure a body that says "not authenticated"
    // can never go out with a 200, whatever a handler returns.
    return json(out, /** @type {any} */ (out).authenticated === false ? 403 : 200);
  }

  if (path === '/api/v1/webhook/provision') {
    if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
    const secret = env.STRIPE_WEBHOOK_SECRET ?? '';
    const raw = await readText(request, MAX_WEBHOOK_BYTES);
    // Verify the raw bytes before parsing anything (an unconfigured secret refuses every call).
    if (!(await verifyStripeSignature(raw, request.headers.get('Stripe-Signature'), secret))) return json({ error: 'UNAUTHORIZED' }, 401);
    const out = await handleStripeEvent(env.LICENSE_KV, parseJsonObject(raw), secret);
    return json(out.body, out.status);
  }

  if (path === '/thanks') {
    if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'GET' });
    // Stripe success_url: https://<worker>/thanks?session_id={CHECKOUT_SESSION_ID}. The session id is the
    // unguessable proof of purchase; the key is shown only once the webhook has created it.
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (!limitLicense(ip)) return thanksPage({ state: 'busy' }, 429);
    const sessionId = url.searchParams.get('session_id') ?? '';
    const secret = env.STRIPE_WEBHOOK_SECRET ?? '';
    if (!secret || !/^cs_[A-Za-z0-9_]{8,200}$/.test(sessionId)) return thanksPage({ state: 'invalid' }, 400);
    const key = await keyForSession(secret, sessionId);
    const rec = await loadRecord(env.LICENSE_KV, key);
    if (!rec) return thanksPage({ state: 'pending' }, 200);
    return thanksPage({ state: rec.status === 'active' ? 'ready' : 'suspended', key }, 200);
  }

  return json({ error: 'NOT_FOUND' }, 404);
}

export default {
  /**
   * @param {Request} request
   * @param {Env} env
   */
  async fetch(request, env) {
    const cors = corsHeaders(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      res = await route(request, env);
    } catch (e) {
      // Known errors carry a safe body; anything else gets a generic message (no stack traces, WK-10).
      res = e instanceof HttpError ? json(e.body, e.status) : json({ error: 'SERVER_ERROR' }, 500);
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },
};

export { json };
