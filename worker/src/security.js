// Constant-time secret comparison and a best-effort per-IP rate limiter.

/**
 * Compare two strings in time independent of where they differ (SOURCE_REVIEW S26).
 * Both sides are hashed first so length differences do not leak either.
 * @param {string} a
 * @param {string} b
 */
export async function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const x = new Uint8Array(ha);
  const y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0 && a.length === b.length;
}

/**
 * Fixed-window counter per key, kept in isolate memory. Best effort: each Cloudflare isolate counts on its own,
 * which still slows key guessing a lot without paying for a rate-limit product.
 * @param {{ limit: number, windowMs: number, now?: () => number, maxKeys?: number }} opts
 */
export function createRateLimiter({ limit, windowMs, now = Date.now, maxKeys = 10_000 }) {
  /** @type {Map<string, { start: number, count: number }>} */
  const hits = new Map();
  /** @param {string} key @returns {boolean} true when allowed */
  return (key) => {
    const t = now();
    const cur = hits.get(key);
    if (!cur || t - cur.start >= windowMs) {
      if (hits.size >= maxKeys) hits.clear();
      hits.set(key, { start: t, count: 1 });
      return true;
    }
    cur.count++;
    return cur.count <= limit;
  };
}
