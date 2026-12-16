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
 */
