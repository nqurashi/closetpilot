// ClosetPilot licensing Worker (Cloudflare Workers + KV).
// Bindings: LICENSE_KV (KV namespace), WEBHOOK_SECRET_TOKEN (secret).
// TODO(owner): checkout provider (Q8). Stripe and LemonSqueezy sign webhooks with HMAC headers; once chosen,
// verify that signature here instead of (or in addition to) the shared bearer token.
import { HttpError, corsHeaders, json, readJson } from './http.js';
import { activate, deactivate, provision, resetDevices } from './license.js';
import { createRateLimiter, timingSafeEqual } from './security.js';

/** @typedef {{ LICENSE_KV: import('./license.js').LicenseKV, WEBHOOK_SECRET_TOKEN?: string }} Env */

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
    return json(await handler(env.LICENSE_KV, body), 200);
  }

  if (path === '/api/v1/webhook/provision') {
    if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST' });
    const secret = env.WEBHOOK_SECRET_TOKEN ?? '';
    const auth = request.headers.get('Authorization') ?? '';
    if (!secret || !(await timingSafeEqual(auth, `Bearer ${secret}`))) return json({ error: 'UNAUTHORIZED' }, 401);
    const body = await readJson(request);
    const out = await provision(env.LICENSE_KV, body);
    return json(out.body, out.status);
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
