// Fake AI provider and 2Captcha endpoints for unit and e2e tests. Shapes follow the real APIs. The key decides
// the answer: "bad" = invalid key, "zero" = no credit, "busy" = rate limited, anything else works.

export const TEST_KEYS = Object.freeze({
  gemini: 'AIzaTEST-valid-gemini-key-0001',
  openai: 'sk-test-valid-openai-key-0001',
  anthropic: 'sk-ant-test-valid-anthropic-0001',
  badOpenai: 'sk-test-bad-openai-key-0001',
  zeroOpenai: 'sk-test-zero-openai-key-0001',
  badGemini: 'AIzaTEST-bad-gemini-key-0001',
  zeroAnthropic: 'sk-ant-test-zero-anthropic-0001',
  captcha: '0123456789abcdef0123456789abcdef',
  badCaptcha: 'bad0000000000000000000000000000x',
  zeroCaptcha: 'zero000000000000000000000000000x',
});

export const AI_HOSTS = ['generativelanguage.googleapis.com', 'api.openai.com', 'api.anthropic.com'];
export const CAPTCHA_HOST = 'api.2captcha.com';

/** Read the labeled listing fields of the optimizer prompt. @param {string} prompt */
function listingFrom(prompt) {
  /** @param {string} label */
  const field = (label) => new RegExp(`^${label}: (.*)$`, 'm').exec(prompt)?.[1]?.trim() ?? '';
  return { brand: field('Brand'), title: field('Current Title'), size: field('Size') };
}

/** The optimised listing the fake model returns: deliberately over 80 characters to exercise the clamp. */
export function fakeOptimized(/** @type {any} */ listing) {
  const brand = listing.brand || 'Brand';
  return {
    title: `${brand} ${listing.title} Womens Medium Blue Vintage Classic Everyday Casual Style Top Pick`,
    description: `Classic ${brand} piece in great condition.\n- Brand: ${brand}\n- Size: ${listing.size || 'see photos'}\n- Gently worn, no flaws\nStyle tags: casual, classic, everyday`,
  };
}

/**
 * @param {{ url: string, headers: Record<string, string>, body: string }} req headers with lower-case names
 * @returns {{ status: number, body: any } | null} null when the host is not a fake provider
 */
export function fakeProviderResponse(req) {
  const url = new URL(req.url);
  /** @type {any} */
  let body;
  try {
    body = req.body ? JSON.parse(req.body) : {};
  } catch {
    body = {};
  }

  if (url.hostname === 'generativelanguage.googleapis.com') {
    const key = req.headers['x-goog-api-key'] ?? '';
    if (!key || key.includes('bad')) return { status: 400, body: { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } } };
    if (key.includes('zero')) return { status: 429, body: { error: { code: 429, message: 'You exceeded your current quota.', status: 'RESOURCE_EXHAUSTED' } } };
    if (key.includes('busy')) return { status: 429, body: { error: { code: 429, message: 'Too many requests', status: 'RESOURCE_EXHAUSTED' } } };
    const text = body.generationConfig?.maxOutputTokens === 1 ? 'OK' : JSON.stringify(fakeOptimized(listingFrom(body.contents?.[0]?.parts?.[0]?.text ?? '')));
    return { status: 200, body: { candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP' }] } };
  }
  if (url.hostname === 'api.openai.com') {
    const key = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!key || key.includes('bad')) return { status: 401, body: { error: { message: 'Incorrect API key provided', type: 'invalid_request_error', code: 'invalid_api_key' } } };
    if (key.includes('zero')) return { status: 429, body: { error: { message: 'You exceeded your current quota', type: 'insufficient_quota', code: 'insufficient_quota' } } };
    if (key.includes('busy')) return { status: 429, body: { error: { message: 'Rate limit reached', type: 'requests', code: 'rate_limit_exceeded' } } };
    const content = body.max_tokens === 1 ? 'OK' : JSON.stringify(fakeOptimized(listingFrom(body.messages?.[0]?.content ?? '')));
    return { status: 200, body: { choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] } };
  }
  if (url.hostname === 'api.anthropic.com') {
    const key = req.headers['x-api-key'] ?? '';
    if (!key || key.includes('bad')) return { status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } };
    if (key.includes('zero')) return { status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } } };
    if (key.includes('busy')) return { status: 429, body: { type: 'error', error: { type: 'rate_limit_error', message: 'Rate limited' } } };
    const text = body.max_tokens === 1 ? 'OK' : JSON.stringify(fakeOptimized(listingFrom(body.messages?.[0]?.content ?? '')));
    return { status: 200, body: { type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn' } };
  }
  if (url.hostname === CAPTCHA_HOST) {
    const key = String(body.clientKey ?? '');
    const badKey = !key || key.includes('bad');
    if (url.pathname === '/getBalance') {
      if (badKey) return { status: 200, body: { errorId: 1, errorCode: 'ERROR_KEY_DOES_NOT_EXIST', errorDescription: 'Key does not exist' } };
      return { status: 200, body: { errorId: 0, balance: key.includes('zero') ? 0 : 3.4567 } };
    }
    if (url.pathname === '/createTask') {
      if (badKey) return { status: 200, body: { errorId: 1, errorCode: 'ERROR_KEY_DOES_NOT_EXIST' } };
      return { status: 200, body: { errorId: 0, taskId: 7001 } };
    }
    if (url.pathname === '/getTaskResult') {
      return { status: 200, body: { errorId: 0, status: 'ready', solution: { gRecaptchaResponse: `FAKE_TOKEN_${body.taskId}` } } };
    }
    return { status: 404, body: {} };
  }
  return null;
}

/**
 * A fetch() that answers from the fakes and records every call.
 * @param {Array<{ url: string, headers: Record<string, string>, body: string }>} [calls]
 * @returns {typeof fetch}
 */
export function fakeFetch(calls = []) {
  return /** @type {any} */ (
    async (/** @type {string} */ url, /** @type {RequestInit} */ init = {}) => {
      /** @type {Record<string, string>} */
      const headers = {};
      for (const [k, v] of Object.entries(/** @type {Record<string, string>} */ (init.headers ?? {}))) headers[k.toLowerCase()] = v;
      const req = { url: String(url), headers, body: typeof init.body === 'string' ? init.body : '' };
      calls.push(req);
      const r = fakeProviderResponse(req);
      if (!r) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
    }
  );
}
