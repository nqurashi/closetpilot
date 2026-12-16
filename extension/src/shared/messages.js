// The only place message names are defined. Every sender and handler imports from here (ENG-01).

export const MSG = Object.freeze({
  /** content or page -> background: health check. Reply `{ pong, version }`. */
  PING: 'CP_PING',
  /** background -> content: show or hide the sidebar (toolbar icon). */
  TOGGLE_SIDEBAR: 'CP_TOGGLE_SIDEBAR',
  /** content -> background: read today's usage. Reply {@link UsageReply}. */
  USAGE_GET: 'CP_USAGE_GET',
  /** content -> background: consume one share if under the daily limit. Payload `{ count? }`. Reply {@link UsageReply} + `allowed`. */
  USAGE_CONSUME: 'CP_USAGE_CONSUME',
  /** content -> background: a 429/403 was seen on the marketplace. Payload `{ status, host }`. Reply circuit state. */
  CIRCUIT_TRIP: 'CP_CIRCUIT_TRIP',
  /** content -> background: CAPTCHA on screen (or gone). Payload `{ active }`. Sets the toolbar badge for the tab. */
  CAPTCHA_ALERT: 'CP_CAPTCHA_ALERT',
  /** content -> background: license state for display (key masked). Reply {@link LicenseView}. */
  LICENSE_GET: 'CP_LICENSE_GET',
  /** content -> background: activate a key on this device. Payload `{ key }`. Reply {@link LicenseResult}. */
  LICENSE_ACTIVATE: 'CP_LICENSE_ACTIVATE',
  /** content -> background: free this device's slot and return to Free. Reply {@link LicenseResult}. */
  LICENSE_DEACTIVATE: 'CP_LICENSE_DEACTIVATE',
  /** content -> background: clear all device slots with the purchase email. Payload `{ key, email }`. */
  LICENSE_RESET_DEVICES: 'CP_LICENSE_RESET_DEVICES',
  /** content -> background: use the free tier's daily CSV backup (Pro: unlimited). Reply `{ allowed, plan }`. */
  CSV_CONSUME: 'CP_CSV_CONSUME',
  /** content -> background: BYOK status for display (no keys). Reply {@link import('../background/byok.js').AiView}. */
  AI_SETTINGS_GET: 'CP_AI_SETTINGS_GET',
  /** content -> background: choose the AI provider. Payload `{ provider }`. Reply {@link AiResult}. */
  AI_PROVIDER_SET: 'CP_AI_PROVIDER_SET',
  /** content -> background: save a key and run the 1-token test (Save & Verify). Payload `{ provider, key }`. Reply {@link AiResult}. */
  AI_KEY_SAVE: 'CP_AI_KEY_SAVE',
  /** content -> background: delete a provider key. Payload `{ provider }`. Reply {@link AiResult}. */
  AI_KEY_REMOVE: 'CP_AI_KEY_REMOVE',
  /** content -> background: optimise a listing. Payload `{ title, brand, description, ... }`. Reply `{ ok, title, description, message }`. */
  AI_OPTIMIZE: 'CP_AI_OPTIMIZE',
  /** content -> background: save the 2Captcha key and check the balance. Payload `{ key }`. Reply {@link AiResult}. */
  CAPTCHA_KEY_SAVE: 'CP_CAPTCHA_KEY_SAVE',
  /** content -> background: delete the 2Captcha key. Reply {@link AiResult}. */
  CAPTCHA_KEY_REMOVE: 'CP_CAPTCHA_KEY_REMOVE',
  /** content -> background: solve the reCAPTCHA on the sender's page. Payload `{ sitekey }`. Reply `{ ok, token, message }`. */
  CAPTCHA_SOLVE: 'CP_CAPTCHA_SOLVE',
  /** content -> background: open eBay sold comps for a title in a background tab. Payload `{ title }`. */
  COMPS_OPEN: 'CP_COMPS_OPEN',
});

/** Messages the service worker must handle. A unit test checks each has a handler. */
export const TO_BACKGROUND = Object.freeze([
  MSG.PING,
  MSG.USAGE_GET,
  MSG.USAGE_CONSUME,
  MSG.CIRCUIT_TRIP,
  MSG.CAPTCHA_ALERT,
  MSG.LICENSE_GET,
  MSG.LICENSE_ACTIVATE,
  MSG.LICENSE_DEACTIVATE,
  MSG.LICENSE_RESET_DEVICES,
  MSG.CSV_CONSUME,
  MSG.AI_SETTINGS_GET,
  MSG.AI_PROVIDER_SET,
  MSG.AI_KEY_SAVE,
  MSG.AI_KEY_REMOVE,
  MSG.AI_OPTIMIZE,
  MSG.CAPTCHA_KEY_SAVE,
  MSG.CAPTCHA_KEY_REMOVE,
  MSG.CAPTCHA_SOLVE,
  MSG.COMPS_OPEN,
]);

/** Messages content scripts must handle. */
export const TO_CONTENT = Object.freeze([MSG.TOGGLE_SIDEBAR]);

/**
 * @typedef {{ date: string, shares: number, limit: number, plan: 'free' | 'pro' }} UsageReply
 * @typedef {{
 *   configured: boolean, plan: 'free' | 'pro', status: string, maskedKey: string,
 *   devicesUsed: number, deviceLimit: number, checkedAt: number, notice: string,
 * }} LicenseView
 * @typedef {{ ok: boolean, reason: string, message: string, view: LicenseView }} LicenseResult
 * @typedef {{ ok: boolean, message: string, view: import('../background/byok.js').AiView }} AiResult
 */
