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
});

/** Messages the service worker must handle. A unit test checks each has a handler. */
export const TO_BACKGROUND = Object.freeze([MSG.PING, MSG.USAGE_GET, MSG.USAGE_CONSUME, MSG.CIRCUIT_TRIP, MSG.CAPTCHA_ALERT]);

/** Messages content scripts must handle. */
export const TO_CONTENT = Object.freeze([MSG.TOGGLE_SIDEBAR]);

/**
 * @typedef {{ date: string, shares: number, limit: number, plan: 'free' | 'pro' }} UsageReply
 */
