// BYOK AI providers and the 2Captcha service: the only place model ids, endpoints and key links live (AI-01..03).
// Model ids must be checked live before each release (AI-03). Calls are made only by the service worker.

/** Test builds (pnpm build:harness) point every provider at the client's local mock API. Empty in release. */
export const API_BASE = typeof __CP_API_BASE__ === 'string' ? __CP_API_BASE__ : '';

/** @typedef {'gemini' | 'openai' | 'anthropic'} ProviderId */

/**
 * @typedef {object} Provider
 * @property {ProviderId} id
 * @property {string} label
 * @property {string} model
 * @property {string} origin exact https origin (also listed in manifest host_permissions)
 * @property {string} keyUrl where the user creates a key (AI-02)
 * @property {string} keyHint short placeholder text for the key field
 * @property {string} [recommended] highlight text (Gemini only)
 */

/** @type {Readonly<Record<ProviderId, Provider>>} */
export const PROVIDERS = Object.freeze({
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    model: 'gemini-2.5-flash',
    origin: 'https://generativelanguage.googleapis.com',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    keyHint: 'AIza...',
    recommended: 'Recommended: Free API Key Available (No Credit Card Required)',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    model: 'gpt-4o-mini',
    origin: 'https://api.openai.com',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyHint: 'sk-...',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    // The spec's claude-3-5-haiku-latest is retired (SOURCE_REVIEW): current Haiku.
    model: 'claude-haiku-5-5',
    origin: 'https://api.anthropic.com',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyHint: 'sk-ant-...',
  },
});

export const PROVIDER_IDS = /** @type {ProviderId[]} */ (Object.keys(PROVIDERS));
export const DEFAULT_PROVIDER = /** @type {ProviderId} */ ('gemini');

/** @param {unknown} id @returns {id is ProviderId} */
export function isProviderId(id) {
  return typeof id === 'string' && Object.hasOwn(PROVIDERS, id);
}

/** Anthropic API version header value. */
export const ANTHROPIC_VERSION = '2026-10-21';

/**
 * Request URL for a provider call. The key is never part of the URL in release builds (SOURCE_REVIEW S23).
 * @param {ProviderId} id
 * @returns {string}
 */
export function providerUrl(id) {
  const p = PROVIDERS[id];
  if (API_BASE) return `${API_BASE}/mock/${id}/${p.model}`;
  if (id === 'gemini') return `${p.origin}/v1beta/models/${p.model}:generateContent`;
  if (id === 'openai') return `${p.origin}/v1/chat/completions`;
  return `${p.origin}/v1/messages`;
}

export const CAPTCHA_SERVICE = Object.freeze({
  label: '2Captcha',
  origin: 'https://api.2captcha.com',
  keyUrl: 'https://2captcha.com/enterpage',
  /** Poll interval and overall limit for one solve (PACE-07 target 15 to 45 s). */
  pollMs: 5000,
  firstPollMs: 10000,
  timeoutMs: 120_000,
});

/** @param {'createTask' | 'getTaskResult' | 'getBalance'} method */
export function captchaUrl(method) {
  return API_BASE ? `${API_BASE}/mock/2captcha/${method}` : `${CAPTCHA_SERVICE.origin}/${method}`;
}

/** Title limit for Poshmark (and the cross-list targets). */
export const TITLE_MAX = 80;
export const DESCRIPTION_MAX = 1500;
/** Per-request limit for provider calls. */
export const AI_TIMEOUT_MS = 45_000;

/** User-facing errors (AI-04). Provider error text is never shown: it can echo request details. */
export const AI_ERRORS = Object.freeze({
  invalidKey: 'Invalid API key or insufficient quota/credits',
  rateLimited: 'The AI provider is busy right now (rate limited). Wait a minute and try again.',
  unavailable: 'The AI provider is not responding right now. Try again in a few minutes.',
  network: 'Could not reach the AI provider. Check your internet connection and try again.',
  model: 'This key cannot use the configured model. Check the key\'s project or plan.',
  badOutput: 'The AI reply was not in the expected format. Try again.',
  noKey: 'Add and verify an API key in the BYOK & Key tab first.',
  blocked: 'The AI provider declined this listing text. Edit the text and try again.',
});

export const CAPTCHA_ERRORS = Object.freeze({
  invalidKey: 'Invalid 2Captcha key or zero balance',
  network: 'Could not reach 2Captcha. Check your internet connection and try again.',
  timeout: '2Captcha did not return a solution in time.',
  unsolvable: '2Captcha could not solve this CAPTCHA.',
  noKey: 'No 2Captcha key saved.',
});
