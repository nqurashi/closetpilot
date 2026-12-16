// BYOK settings and calls (AI-01..05, AI-07, AI-11, PACE-07), service worker side. The page only ever gets
// `saved: true/false` and a status: never a key, never a masked key, never provider error text (AI-05).
import { AI_ERRORS, CAPTCHA_ERRORS, CAPTCHA_SERVICE, DEFAULT_PROVIDER, PROVIDERS, PROVIDER_IDS, isProviderId } from '../config/providers.js';
import * as store from '../shared/storage.js';
import { KEYS } from '../shared/storage-keys.js';
import { soldCompsUrl } from '../shared/comps.js';
import { AiError, optimizeListing, verifyKey } from './ai.js';
import { CaptchaError, getBalance, solveRecaptcha, validPageUrl, validSitekey } from './captcha-solver.js';
import { createLock } from './lock.js';

/** @typedef {import('../config/providers.js').ProviderId} ProviderId */
/** @typedef {{ ok: boolean, at: number, reason: string }} KeyStatus */
/** @typedef {{ provider: ProviderId, keys: Partial<Record<ProviderId, string>>, status: Partial<Record<ProviderId, KeyStatus>> }} ByokState */

/**
 * @typedef {object} AiView
 * @property {ProviderId} provider selected provider
 * @property {Array<{ id: ProviderId, label: string, model: string, keyUrl: string, keyHint: string, recommended: string, saved: boolean, verified: boolean, checkedAt: number, error: string }>} providers
 * @property {{ saved: boolean, verified: boolean, checkedAt: number, balance: number | null, error: string, keyUrl: string }} captcha
 */

const withLock = createLock();

/** @returns {Promise<ByokState>} */
async function load() {
  const raw = await store.get(KEYS.BYOK);
  const provider = isProviderId(raw?.provider) ? raw.provider : DEFAULT_PROVIDER;
  /** @type {ByokState} */
  const s = { provider, keys: {}, status: {} };
  for (const id of PROVIDER_IDS) {
    const k = raw?.keys?.[id];
    if (typeof k === 'string' && k) s.keys[id] = k;
    const st = raw?.status?.[id];
    if (st && typeof st === 'object') s.status[id] = { ok: Boolean(st.ok), at: Number(st.at) || 0, reason: String(st.reason ?? '') };
  }
  return s;
}

/** @param {string} reason */
function aiMessage(reason) {
  /** @type {Record<string, string>} */
  const map = {
    invalid_key: AI_ERRORS.invalidKey,
    rate_limited: AI_ERRORS.rateLimited,
    unavailable: AI_ERRORS.unavailable,
    network: AI_ERRORS.network,
    model: AI_ERRORS.model,
    bad_output: AI_ERRORS.badOutput,
    blocked: AI_ERRORS.blocked,
  };
  return map[reason] ?? '';
}

/** @returns {Promise<AiView>} */
export async function getAiView() {
  const [s, captchaKey, cs] = await Promise.all([load(), store.get(KEYS.CAPTCHA_KEY), store.get(KEYS.CAPTCHA_STATUS)]);
  return {
    provider: s.provider,
    providers: PROVIDER_IDS.map((id) => {
      const p = PROVIDERS[id];
      const st = s.status[id];
      const saved = Boolean(s.keys[id]);
      return {
        id,
        label: p.label,
        model: p.model,
        keyUrl: p.keyUrl,
        keyHint: p.keyHint,
        recommended: p.recommended ?? '',
        saved,
        verified: saved && Boolean(st?.ok),
        checkedAt: st?.at ?? 0,
        error: saved && st && !st.ok ? aiMessage(st.reason) : '',
      };
    }),
    captcha: {
      saved: Boolean(captchaKey),
      verified: Boolean(captchaKey) && Boolean(cs?.ok),
      checkedAt: Number(cs?.at) || 0,
      balance: typeof cs?.balance === 'number' ? cs.balance : null,
      error: captchaKey && cs && !cs.ok ? captchaMessage(String(cs.reason ?? '')) : '',
      keyUrl: CAPTCHA_SERVICE.keyUrl,
    },
  };
}

/** @param {string} key */
function plausibleKey(key) {
  return key.length >= 10 && key.length <= 400 && !/\s/.test(key);
}

/**
 * Save & Verify (AI-04): store the key, run a 1-token test, record the result.
 * @param {unknown} provider
 * @param {unknown} rawKey
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [opts]
 */
export function saveAiKey(provider, rawKey, opts = {}) {
  return withLock(async () => {
    if (!isProviderId(provider)) return { ok: false, message: 'Unknown AI provider.', view: await getAiView() };
    const key = String(rawKey ?? '').trim();
    if (!plausibleKey(key)) return { ok: false, message: 'That does not look like an API key. Paste the whole key.', view: await getAiView() };
    const s = await load();
    s.keys[provider] = key;
    s.provider = provider;
    /** @type {KeyStatus} */
    let status;
    try {
      await verifyKey(provider, key, opts);
      status = { ok: true, at: (opts.now ?? Date.now)(), reason: '' };
    } catch (e) {
      status = { ok: false, at: (opts.now ?? Date.now)(), reason: e instanceof AiError ? e.reason : 'unavailable' };
    }
    s.status[provider] = status;
    await store.set(KEYS.BYOK, s);
    return {
      ok: status.ok,
      message: status.ok ? `Verified & Ready: ${PROVIDERS[provider].label} (${PROVIDERS[provider].model}).` : aiMessage(status.reason),
      view: await getAiView(),
    };
  });
}

/** @param {unknown} provider */
export function removeAiKey(provider) {
  return withLock(async () => {
    if (!isProviderId(provider)) return { ok: false, message: 'Unknown AI provider.', view: await getAiView() };
    const s = await load();
    delete s.keys[provider];
    delete s.status[provider];
    await store.set(KEYS.BYOK, s);
    return { ok: true, message: `${PROVIDERS[provider].label} key removed from this browser.`, view: await getAiView() };
  });
}

/** @param {unknown} provider */
export function setProvider(provider) {
  return withLock(async () => {
    if (!isProviderId(provider)) return { ok: false, message: 'Unknown AI provider.', view: await getAiView() };
    const s = await load();
    s.provider = provider;
    await store.set(KEYS.BYOK, s);
    return { ok: true, message: '', view: await getAiView() };
  });
}

/** @param {unknown} v @param {number} n */
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

/**
 * Optimise a listing with the selected provider (AI-07).
 * @param {any} listing `{ title, brand, description, category?, size?, condition? }`
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [opts]
 */
export async function optimize(listing, opts = {}) {
  const s = await load();
  const id = s.provider;
  const key = s.keys[id];
  if (!key) return { ok: false, reason: 'no_key', message: AI_ERRORS.noKey };
  const input = {
    title: str(listing?.title, 300),
    brand: str(listing?.brand, 120),
    description: str(listing?.description, 5000),
    category: str(listing?.category, 120),
    size: str(listing?.size, 60),
    condition: str(listing?.condition, 60),
  };
  if (!input.title.trim()) return { ok: false, reason: 'no_title', message: 'This listing has no title to optimize.' };
  try {
    const out = await optimizeListing(id, key, input, opts);
    return { ok: true, reason: '', message: '', provider: PROVIDERS[id].label, model: PROVIDERS[id].model, ...out };
  } catch (e) {
    const reason = e instanceof AiError ? e.reason : 'unavailable';
    if (reason === 'invalid_key') {
      await withLock(async () => {
        const cur = await load();
        if (cur.keys[id] === key) {
          cur.status[id] = { ok: false, at: (opts.now ?? Date.now)(), reason };
          await store.set(KEYS.BYOK, cur);
        }
      });
    }
    return { ok: false, reason, message: aiMessage(reason) || AI_ERRORS.unavailable };
  }
}

/** @param {string} reason */
function captchaMessage(reason) {
  if (reason === 'zero_balance') return 'Your 2Captcha balance is $0.00. Add funds at 2captcha.com to use auto-solve.';
  if (reason === 'invalid_key') return CAPTCHA_ERRORS.invalidKey;
  if (reason === 'network') return CAPTCHA_ERRORS.network;
  return '';
}

/**
 * Save the 2Captcha key and check its balance (AI-11).
 * @param {unknown} rawKey
 * @param {{ fetchImpl?: typeof fetch, now?: () => number }} [opts]
 */
export function saveCaptchaKey(rawKey, opts = {}) {
  return withLock(async () => {
    const key = String(rawKey ?? '').trim();
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) return { ok: false, message: 'That does not look like a 2Captcha key (32 letters and digits).', view: await getAiView() };
    await store.set(KEYS.CAPTCHA_KEY, key);
    const at = (opts.now ?? Date.now)();
    try {
      const balance = await getBalance(key, opts);
      await store.set(KEYS.CAPTCHA_STATUS, { ok: true, at, balance, reason: '' });
      return {
        ok: true,
        message: balance === null ? '2Captcha key saved.' : `2Captcha key verified. Balance: $${balance.toFixed(2)}.`,
        view: await getAiView(),
      };
    } catch (e) {
      const reason = e instanceof CaptchaError ? e.reason : 'network';
      await store.set(KEYS.CAPTCHA_STATUS, { ok: false, at, balance: null, reason });
      return { ok: false, message: captchaMessage(reason) || CAPTCHA_ERRORS.network, view: await getAiView() };
    }
  });
}

export function removeCaptchaKey() {
  return withLock(async () => {
    await store.remove(KEYS.CAPTCHA_KEY);
    await store.remove(KEYS.CAPTCHA_STATUS);
    return { ok: true, message: '2Captcha key removed. CAPTCHAs will pause automation for you to solve.', view: await getAiView() };
  });
}

/**
 * Solve a reCAPTCHA for the sender's page (PACE-07). Returns the token to the content script, which writes it into
 * the page's response field.
 * @param {any} p `{ sitekey, pageUrl }`
 * @param {chrome.runtime.MessageSender} [sender]
 * @param {{ fetchImpl?: typeof fetch, sleep?: (ms: number) => Promise<void>, now?: () => number }} [opts]
 */
export async function solveCaptcha(p, sender, opts = {}) {
  const key = await store.get(KEYS.CAPTCHA_KEY);
  if (!key) return { ok: false, reason: 'no_key', message: CAPTCHA_ERRORS.noKey };
  // Solve only for the page that asked (its own URL), never an arbitrary site.
  const pageUrl = sender?.tab?.url ?? sender?.url ?? p?.pageUrl;
  if (!validSitekey(p?.sitekey) || !validPageUrl(pageUrl)) return { ok: false, reason: 'bad_input', message: CAPTCHA_ERRORS.unsolvable };
  try {
    const token = await solveRecaptcha({ key, sitekey: p.sitekey, pageUrl, ...opts });
    return { ok: true, reason: '', message: '', token };
  } catch (e) {
    const reason = e instanceof CaptchaError ? e.reason : 'network';
    if (reason === 'invalid_key' || reason === 'zero_balance') {
      await store.set(KEYS.CAPTCHA_STATUS, { ok: false, at: Date.now(), balance: null, reason });
    }
    return { ok: false, reason, message: e instanceof Error ? e.message : CAPTCHA_ERRORS.unsolvable };
  }
}

/**
 * Open eBay sold listings for a title in a background tab next to the sender (AI-09).
 * @param {any} p `{ title }`
 * @param {chrome.runtime.MessageSender} [sender]
 */
export async function openComps(p, sender) {
  const url = soldCompsUrl(str(p?.title, 300));
  if (!url) return { ok: false, message: 'No title to search for.' };
  const tab = sender?.tab;
  await chrome.tabs.create({ url, active: false, ...(tab?.index !== undefined ? { index: tab.index + 1 } : {}), ...(tab?.id !== undefined ? { openerTabId: tab.id } : {}) });
  return { ok: true, url };
}
