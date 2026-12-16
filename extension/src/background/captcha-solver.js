// 2Captcha client (AI-11, PACE-07). Service worker only. The key goes only to api.2captcha.com and is never
// logged or returned to the page.
import { API_BASE, CAPTCHA_ERRORS, CAPTCHA_SERVICE, captchaUrl } from '../config/providers.js';

export class CaptchaError extends Error {
  /** @param {'invalid_key' | 'zero_balance' | 'network' | 'timeout' | 'unsolvable' | 'bad_input'} reason @param {string} message */
  constructor(reason, message) {
    super(message);
    this.name = 'CaptchaError';
    this.reason = reason;
  }
}

const KEY_ERRORS = ['ERROR_KEY_DOES_NOT_EXIST', 'ERROR_WRONG_USER_KEY', 'ERROR_ZERO_BALANCE', 'ERROR_IP_NOT_ALLOWED', 'ERROR_IP_BANNED'];

/**
 * @param {string} method
 * @param {Record<string, unknown>} body
 * @param {typeof fetch} doFetch
 * @returns {Promise<any>}
 */
async function post(method, body, doFetch) {
  let res;
  try {
    res = await doFetch(captchaUrl(/** @type {any} */ (method)), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new CaptchaError('network', CAPTCHA_ERRORS.network);
  }
  if (res.status === 404 && API_BASE) return { errorId: 0, unsupported: true };
  if (!res.ok) throw new CaptchaError('network', CAPTCHA_ERRORS.network);
  try {
    return await res.json();
  } catch {
    throw new CaptchaError('network', CAPTCHA_ERRORS.network);
  }
}

/** @param {any} r */
function failure(r) {
  const code = String(r?.errorCode ?? '');
  if (KEY_ERRORS.includes(code)) return new CaptchaError('invalid_key', CAPTCHA_ERRORS.invalidKey);
  if (code === 'ERROR_CAPTCHA_UNSOLVABLE') return new CaptchaError('unsolvable', CAPTCHA_ERRORS.unsolvable);
  return new CaptchaError('unsolvable', CAPTCHA_ERRORS.unsolvable);
}

/**
 * Balance check (AI-11). Resolves with the balance in USD, or null when the service cannot report it
 * (the local mock API in test builds).
 * @param {string} key
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 * @returns {Promise<number | null>}
 */
export async function getBalance(key, opts = {}) {
  const r = await post('getBalance', { clientKey: key }, opts.fetchImpl ?? fetch);
  if (r.unsupported) return null;
  if (r.errorId !== 0) throw failure(r);
  const balance = Number(r.balance);
  if (!Number.isFinite(balance)) throw new CaptchaError('network', CAPTCHA_ERRORS.network);
  if (balance <= 0) throw new CaptchaError('zero_balance', CAPTCHA_ERRORS.invalidKey);
  return balance;
}

/** @param {unknown} s */
export function validSitekey(s) {
  return typeof s === 'string' && /^[\w-]{8,100}$/.test(s);
}

/** @param {unknown} u */
export function validPageUrl(u) {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * Solve a reCAPTCHA v2 (PACE-07): createTask, then poll getTaskResult until ready or the time limit.
 * @param {{
 *   key: string, sitekey: string, pageUrl: string,
 *   fetchImpl?: typeof fetch, sleep?: (ms: number) => Promise<void>, now?: () => number,
 * }} p
 * @returns {Promise<string>} the g-recaptcha-response token
 */
export async function solveRecaptcha(p) {
  if (!validSitekey(p.sitekey) || !validPageUrl(p.pageUrl)) throw new CaptchaError('bad_input', CAPTCHA_ERRORS.unsolvable);
  const doFetch = p.fetchImpl ?? fetch;
  const sleep = p.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = p.now ?? Date.now;
  // The local mock answers in about 2 s; real solves take 15 to 45 s.
  const first = API_BASE ? 1000 : CAPTCHA_SERVICE.firstPollMs;
  const every = API_BASE ? 1000 : CAPTCHA_SERVICE.pollMs;

  const created = await post(
    'createTask',
    { clientKey: p.key, task: { type: 'RecaptchaV2TaskProxyless', websiteURL: p.pageUrl, websiteKey: p.sitekey } },
    doFetch,
  );
  if (created.errorId !== 0 || created.taskId === undefined) throw failure(created);
  const deadline = now() + CAPTCHA_SERVICE.timeoutMs;
  await sleep(first);
  while (now() < deadline) {
    const r = await post('getTaskResult', { clientKey: p.key, taskId: created.taskId }, doFetch);
    if (r.errorId !== 0) throw failure(r);
    if (r.status === 'ready') {
      const token = r.solution?.gRecaptchaResponse;
      if (typeof token !== 'string' || !token) throw new CaptchaError('unsolvable', CAPTCHA_ERRORS.unsolvable);
      return token;
    }
    await sleep(every);
  }
  throw new CaptchaError('timeout', CAPTCHA_ERRORS.timeout);
}
