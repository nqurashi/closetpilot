// Content-side BYOK calls (ARCH-02). Everything runs in the service worker; this side only sends messages.
// Keys go out once (Save & Verify) and never come back: replies carry status only (AI-05).
import { MSG, sendToBackground } from '../../shared/messaging.js';
import { APP_NAME } from '../../config/brand.js';

/** @typedef {import('../../background/byok.js').AiView} AiView */
/** @typedef {{ ok: boolean, message: string, view: AiView }} AiResult */
/**
 * Marketplace hooks the AI tab uses, registered by each marketplace engine as `ClosetPilot.listing`.
 * @typedef {object} ListingAdapter
 * @property {() => import('../poshmark/listing.js').ListingData | null} scrape
 * @property {() => boolean} canApply true on a page with an editable listing form
 * @property {(text: { title: string, description: string }) => import('./queue.js').Job} applyJob
 */

/**
 * @param {string} type
 * @param {Record<string, unknown>} [payload]
 */
async function call(type, payload) {
  const r = await sendToBackground(type, payload);
  if (!r?.ok) throw new Error(r?.error === 'unknown_message' ? `Please reload the page: ${APP_NAME} was updated.` : (r?.error ?? `No reply from ${APP_NAME}`));
  return r.data;
}

/** @returns {Promise<AiView>} */
export const getAiView = () => call(MSG.AI_SETTINGS_GET);
/** @param {string} provider @returns {Promise<AiResult>} */
export const setProvider = (provider) => call(MSG.AI_PROVIDER_SET, { provider });
/** @param {string} provider @param {string} key @returns {Promise<AiResult>} */
export const saveAiKey = (provider, key) => call(MSG.AI_KEY_SAVE, { provider, key });
/** @param {string} provider @returns {Promise<AiResult>} */
export const removeAiKey = (provider) => call(MSG.AI_KEY_REMOVE, { provider });

/**
 * @param {{ title: string, brand: string, description: string, size?: string, condition?: string }} listing
 * @returns {Promise<{ ok: boolean, reason: string, message: string, title?: string, description?: string, provider?: string, model?: string }>}
 */
export const optimizeListing = (listing) => call(MSG.AI_OPTIMIZE, listing);

/** @param {string} title @returns {Promise<{ ok: boolean, url?: string, message?: string }>} */
export const openSoldComps = (title) => call(MSG.COMPS_OPEN, { title });

/** @returns {ListingAdapter | null} */
export function listingAdapter() {
  return /** @type {any} */ (globalThis).ClosetPilot?.listing ?? null;
}
