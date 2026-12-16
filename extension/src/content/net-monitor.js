// MAIN-world content script (dist: content/net-monitor.js), run at document_start (SOURCE_REVIEW S20).
// Isolated-world scripts cannot see the page's own fetch/XHR responses, so this wraps them and reports
// ONLY the status code and host of 429/403 responses from the marketplace itself. No bodies, no headers.
// It is packaged code (no remote code) and holds no secrets.
// It also hosts the CAPTCHA bridge: a 2Captcha token is handed to the page's own reCAPTCHA callback (PACE-07).
import { installCaptchaBridge } from './lib/captcha-bridge.js';
import { NET_EVENT_TAG, isWatchedStatus } from './lib/net-shared.js';

(() => {
  const w = /** @type {any} */ (window);
  if (w.__cpNetMonitor) return;
  w.__cpNetMonitor = true;
  installCaptchaBridge();

  /** @param {number} status @param {string | URL} url */
  const report = (status, url) => {
    try {
      if (!isWatchedStatus(status)) return;
      const u = new URL(String(url), location.href);
      if (u.origin !== location.origin) return;
      window.postMessage({ tag: NET_EVENT_TAG, status, host: u.host }, location.origin);
    } catch {
      // Never break the page.
    }
  };

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    /** @type {typeof fetch} */
    const wrapped = function (input, init) {
      const p = origFetch.call(window, input, init);
      p.then(
        (res) => report(res.status, res.url || (input instanceof Request ? input.url : String(input))),
        () => {},
      );
      return p;
    };
    window.fetch = wrapped;
  }

  const XHR = window.XMLHttpRequest;
  if (XHR) {
    const open = XHR.prototype.open;
    /** @this {XMLHttpRequest & { __cpUrl?: string }} @param {any[]} args */
    XHR.prototype.open = function (...args) {
      this.__cpUrl = String(args[1]);
      this.addEventListener('loadend', () => report(this.status, this.responseURL || this.__cpUrl || ''));
      return /** @type {any} */ (open).apply(this, args);
    };
  }
})();
