// The ONLY module allowed to click or dispatch events on marketplace elements (lint-enforced).
// Only the queue runner imports it, so every marketplace action passes the pacing engine (PACE-01).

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
 * Close an open dropdown or popover the way a person would: Escape, then a click on empty page background
 * (`body`, never a control). Used after a menu was opened for an item that is then skipped (PM-07).
 * @param {Document} [doc]
 */
export function dismissPopup(doc = document) {
  const view = doc.defaultView;
  const KE = view?.KeyboardEvent ?? KeyboardEvent;
  const ME = view?.MouseEvent ?? MouseEvent;
  const target = doc.activeElement ?? doc.body;
  const key = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
  target.dispatchEvent(new KE('keydown', key));
  target.dispatchEvent(new KE('keyup', key));
  const opts = { bubbles: true, cancelable: true, button: 0 };
  for (const type of ['mousedown', 'mouseup', 'click']) doc.body.dispatchEvent(new ME(type, opts));
}
