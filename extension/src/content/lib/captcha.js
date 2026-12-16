// CAPTCHA watcher (PACE-06): a MutationObserver reports a visible challenge immediately (< 500 ms), and its removal.
import { CAPTCHA_SITEKEY } from '../../selectors/common.js';
import { candidates, resolveOne } from '../../selectors/registry.js';
import { isVisible } from './dom.js';

/**
 * @param {import('../../selectors/registry.js').SelectorDef} def
 * @param {Document} [doc]
 * @returns {Element | null} the visible challenge element, if any
 */
export function findVisibleCaptcha(def, doc = document) {
  for (const sel of candidates(def)) {
    for (const el of doc.querySelectorAll(sel)) if (isVisible(el)) return el;
  }
  return null;
}

/**
 * @param {import('../../selectors/registry.js').SelectorDef} def
 * @param {(active: boolean, el: Element | null) => void} onChange called on appear and on disappear
 * @param {Document} [doc]
 * @returns {() => void} stop watching
 */
export function watchCaptcha(def, onChange, doc = document) {
  let active = false;
  const check = () => {
    const el = findVisibleCaptcha(def, doc);
    if (Boolean(el) !== active) {
      active = Boolean(el);
      onChange(active, el);
    }
  };
  const observer = new MutationObserver(check);
  observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'src'] });
  check();
  return () => observer.disconnect();
}

/**
 * reCAPTCHA site key of the challenge on the page (PACE-07): `data-sitekey`, else the "k" parameter of the
 * challenge iframe. Null when not found or malformed.
 * @param {Document} [doc]
 * @returns {string | null}
 */
export function readSitekey(doc = document) {
  const hit = resolveOne(CAPTCHA_SITEKEY, doc);
  if (!hit) return null;
  let key = hit.el.getAttribute('data-sitekey');
  if (!key) {
    try {
      key = new URL(hit.el.getAttribute('src') ?? '', doc.baseURI).searchParams.get('k');
    } catch {
      key = null;
    }
  }
  return key && /^[\w-]{8,100}$/.test(key) ? key : null;
}
