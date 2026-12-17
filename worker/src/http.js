// HTTP helpers: JSON responses, CORS limited to browser extensions, bounded body parsing.

export const MAX_BODY_BYTES = 4096;
/** Stripe event bodies (a Checkout Session with line items) are larger than license calls. */
export const MAX_WEBHOOK_BYTES = 64 * 1024;

/**
 * CORS: the extension calls from its service worker (host permission, no CORS needed), so only
 * extension origins are ever echoed back. Webhooks are server-to-server and need no CORS.
 * @param {Request} request
 * @returns {Record<string, string>}
 */
export function corsHeaders(request) {
  const origin = request.headers.get('Origin') ?? '';
  if (!/^(chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

/**
 * @param {unknown} body
 * @param {number} status
 * @param {Record<string, string>} [extra]
 */
export function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

export class HttpError extends Error {
  /** @param {number} status @param {Record<string, unknown>} body */
  constructor(status, body) {
    super(String(body.reason ?? body.error ?? status));
    this.status = status;
    this.body = body;
  }
}

/**
 * Read the raw body, refusing more than `max` bytes.
 * @param {Request} request
 * @param {number} [max]
 * @returns {Promise<string>}
 */
export async function readText(request, max = MAX_BODY_BYTES) {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > max) throw new HttpError(413, { error: 'PAYLOAD_TOO_LARGE' });
  const text = await request.text();
  if (new TextEncoder().encode(text).length > max) throw new HttpError(413, { error: 'PAYLOAD_TOO_LARGE' });
  return text;
}

/**
 * Parse a JSON object (not an array or a scalar).
 * @param {string} text
 * @returns {Record<string, unknown>}
 */
export function parseJsonObject(text) {
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // fall through
  }
  throw new HttpError(400, { error: 'INVALID_JSON' });
}

/**
 * Read a JSON object body of at most MAX_BODY_BYTES.
 * @param {Request} request
 * @returns {Promise<Record<string, unknown>>}
 */
export async function readJson(request) {
  return parseJsonObject(await readText(request));
}
