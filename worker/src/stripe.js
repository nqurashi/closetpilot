// Stripe webhook (WK-05, WK-06): signature check and the events that create or suspend a Lifetime key.
// Signature: https://docs.stripe.com/webhooks#verify-manually (HMAC-SHA256 of "<t>.<raw body>" with the endpoint
// secret, header "Stripe-Signature: t=<unix seconds>,v1=<hex>[,v1=<hex>]").
import { HttpError } from './http.js';
import { loadRecord, normalizeEmail, PLAN_DEVICE_LIMITS, provision } from './license.js';
import { timingSafeEqual } from './security.js';

/** Stripe's default tolerance: events older (or newer) than 5 minutes are refused, which stops replays. */
export const SIGNATURE_TOLERANCE_S = 300;

/** KV key that maps a PaymentIntent to its license, so a refund or dispute can find the key. */
export const paymentKvKey = (/** @type {string} */ pi) => `stripe_pi:${pi}`;

const enc = new TextEncoder();

/**
 * @param {string} secret
 * @param {string} message
 * @returns {Promise<string>} lowercase hex HMAC-SHA256
 */
export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Verify a Stripe-Signature header against the raw body. Never throws.
 * @param {string} rawBody exactly the bytes Stripe sent (parse JSON only after this passes)
 * @param {string | null} header
 * @param {string} secret endpoint signing secret (whsec_...)
 * @param {number} [nowS] current unix time in seconds
 * @returns {Promise<boolean>}
 */
export async function verifyStripeSignature(rawBody, header, secret, nowS = Math.floor(Date.now() / 1000)) {
  if (!secret || !header) return false;
  let t = NaN;
  /** @type {string[]} */
  const v1 = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === 't' && /^\d{1,12}$/.test(v)) t = Number(v);
    else if (k === 'v1' && /^[0-9a-f]{64}$/i.test(v)) v1.push(v.toLowerCase());
  }
  if (!Number.isFinite(t) || v1.length === 0 || Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) return false;
  const expected = await hmacHex(secret, `${t}.${rawBody}`);
  let ok = false;
  // Check every v1 entry (Stripe sends several while a secret is being rolled) without stopping early.
  for (const sig of v1) ok = (await timingSafeEqual(sig, expected)) || ok;
  return ok;
}

/**
 * License key for a Checkout Session. Derived from the session id with the secret, so a retried or duplicated
 * event always lands on the same key (no double keys, no race between two deliveries) and nobody without the
 * secret can work it out.
 * @param {string} secret
 * @param {string} sessionId
 */
export async function keyForSession(secret, sessionId) {
  return `LTD_${(await hmacHex(secret, `license:${sessionId}`)).slice(0, 16).toUpperCase()}`;
}

/** @param {unknown} v */
const str = (v) => (typeof v === 'string' ? v : '');

/**
 * Apply one verified Stripe event.
 * @param {import('./license.js').LicenseKV} kv
 * @param {any} event parsed event object
 * @param {string} secret
 * @param {() => Date} [now]
 * @returns {Promise<{ status: number, body: Record<string, unknown> }>}
 */
export async function handleStripeEvent(kv, event, secret, now = () => new Date()) {
  const type = str(event?.type);
  const obj = event?.data?.object ?? {};

  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
    // A delayed payment method (bank debit) completes the session unpaid; its key is made on async_payment_succeeded.
    if (obj.payment_status !== 'paid' && obj.payment_status !== 'no_payment_required') {
      return { status: 200, body: { received: true, provisioned: false, reason: 'UNPAID' } };
    }
    const sessionId = str(obj.id);
    if (!/^cs_[A-Za-z0-9_]{8,200}$/.test(sessionId)) throw new HttpError(400, { error: 'INVALID_SESSION' });
    const email = normalizeEmail(obj.customer_details?.email ?? obj.customer_email);
    if (!email) throw new HttpError(400, { error: 'EMAIL_REQUIRED' });
    // Plan comes from the Payment Link / Checkout metadata (plan_id: tier_1, tier_2 or tier_3); default tier_1.
    const planId = str(obj.metadata?.plan_id);
    const key = await keyForSession(secret, sessionId);
    const out = await provision(kv, { action: 'activate', email, license_key: key, plan_id: planId in PLAN_DEVICE_LIMITS ? planId : 'tier_1' }, now);
    const pi = str(obj.payment_intent);
    if (pi) await kv.put(paymentKvKey(pi), key);
    return { status: 200, body: { received: true, provisioned: true, existing: Boolean(out.body.existing) } };
  }

  if (type === 'charge.refunded' || type === 'charge.dispute.created') {
    // Partial refunds keep the license; a full refund or any dispute suspends it.
    if (type === 'charge.refunded' && obj.refunded !== true) return { status: 200, body: { received: true, changed: false } };
    const pi = str(obj.payment_intent);
    const key = pi ? await kv.get(paymentKvKey(pi)) : null;
    if (!key || !(await loadRecord(kv, key))) return { status: 200, body: { received: true, found: false } };
    const out = await provision(kv, { action: type === 'charge.refunded' ? 'refund' : 'revoke', license_key: key }, now);
    return { status: 200, body: { received: true, found: true, status: out.body.status } };
  }

  // Every other event type is acknowledged so Stripe does not keep retrying it.
  return { status: 200, body: { received: true, ignored: true } };
}
