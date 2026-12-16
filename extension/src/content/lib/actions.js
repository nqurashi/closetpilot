// The ONLY module allowed to click or dispatch events on marketplace elements (lint-enforced).
// Only the queue runner imports it, so every marketplace action passes the pacing engine (PACE-01).
import { CAPTCHA_RESPONSE } from '../../selectors/common.js';
import { resolveAll } from '../../selectors/registry.js';
import { CAPTCHA_TOKEN_TAG } from './captcha-bridge.js';

/**
 * Human-like click: bring into view, then mousedown, mouseup, click (PACE-12).
 * @param {Element} el
 */
export function humanClick(el) {
  if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'auto', block: 'center' });
  // Build events in the element's own window (correct inside iframes too).
  const view = el.ownerDocument.defaultView;
  const ME = view?.MouseEvent ?? MouseEvent;
  const opts = { bubbles: true, cancelable: true, button: 0 };
  el.dispatchEvent(new ME('mousedown', opts));
  el.dispatchEvent(new ME('mouseup', opts));
  if (typeof (/** @type {HTMLElement} */ (el)).click === 'function') /** @type {HTMLElement} */ (el).click();
  else el.dispatchEvent(new ME('click', opts));
}

/**
 * Set a value on a React/Vue controlled input so the framework registers it (P2-RT-02).
 * Uses the prototype's native setter, bypassing the framework's instance override.
 * @param {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} el
 * @param {string} value
 */
export function setNativeInputValue(el, value) {
  const proto = Object.getPrototypeOf(el);
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  const view = el.ownerDocument.defaultView;
  const Ev = view?.Event ?? Event;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Ev('input', { bubbles: true }));
  el.dispatchEvent(new Ev('change', { bubbles: true }));
  el.dispatchEvent(new Ev('blur', { bubbles: true }));
}

/**
 * Hand a 2Captcha token to the page (PACE-07): write it into every reCAPTCHA response field, then ask the
 * MAIN-world bridge to call the page's own reCAPTCHA callback.
 * @param {string} token
 * @param {Document} [doc]
 * @returns {number} response fields written
 */
export function injectCaptchaToken(token, doc = document) {
  const fields = /** @type {HTMLTextAreaElement[]} */ (resolveAll(CAPTCHA_RESPONSE, doc));
  for (const el of fields) setNativeInputValue(el, token);
  const view = doc.defaultView ?? window;
  view.postMessage({ tag: CAPTCHA_TOKEN_TAG, token }, view.location.origin);
  return fields.length;
}
