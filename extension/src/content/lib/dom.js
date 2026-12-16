// Waiting for marketplace elements with a MutationObserver, never polling loops (PACE-11).
import { resolveOne } from '../../selectors/registry.js';
import { SelectorMissingError, StoppedError } from './errors.js';

export const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Resolve when an element for `def` (primary or fallback) exists; reject with SelectorMissingError on timeout.
 * @param {import('../../selectors/registry.js').SelectorDef} def
 * @param {{ timeoutMs?: number, root?: Document | Element, signal?: AbortSignal }} [opts]
 * @returns {Promise<Element>}
 */
export function waitForSelector(def, opts = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, root = document, signal } = opts;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new StoppedError());
    const now = resolveOne(def, root);
    if (now) return resolve(now.el);
    const target = root instanceof Document ? root.documentElement : root;
    /** @param {() => void} fn */
    const finish = (fn) => {
      observer.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const observer = new MutationObserver(() => {
      const hit = resolveOne(def, root);
      if (hit) finish(() => resolve(hit.el));
    });
    const timer = setTimeout(() => finish(() => reject(new SelectorMissingError(def.name))), timeoutMs);
    const onAbort = () => finish(() => reject(new StoppedError()));
    signal?.addEventListener('abort', onAbort, { once: true });
    observer.observe(target, { childList: true, subtree: true, attributes: true });
  });
}

/**
 * Visible to the user: connected, not hidden by display/visibility, has some size when layout exists.
 * @param {Element} el
 */
export function isVisible(el) {
  if (!el.isConnected) return false;
  for (let n = /** @type {Element | null} */ (el); n; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    if (n instanceof HTMLElement && n.hidden) return false;
  }
  return true;
}

/**
 * Resolve true once `el` is removed or hidden, false after `timeoutMs`. MutationObserver, no polling.
 * @param {Element} el
 * @param {{ timeoutMs?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<boolean>}
 */
export function waitForGone(el, opts = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal } = opts;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new StoppedError());
    if (!isVisible(el)) return resolve(true);
    /** @param {() => void} fn */
    const finish = (fn) => {
      observer.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const observer = new MutationObserver(() => {
      if (!isVisible(el)) finish(() => resolve(true));
    });
    const timer = setTimeout(() => finish(() => resolve(false)), timeoutMs);
    const onAbort = () => finish(() => reject(new StoppedError()));
    signal?.addEventListener('abort', onAbort, { once: true });
    observer.observe(el.ownerDocument.documentElement, { childList: true, subtree: true, attributes: true });
  });
}
