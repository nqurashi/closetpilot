// MAIN-world half of the 2Captcha flow (PACE-07). The isolated world writes the token into the response field;
// reCAPTCHA v2 pages also need their own callback called, which only page-world code can reach. Runs inside the
// net monitor bundle. It only calls the page's own reCAPTCHA callbacks with a token the extension just received.

export const CAPTCHA_TOKEN_TAG = 'cp-captcha-token';

/**
 * Find reCAPTCHA v2 callbacks in the page's `___grecaptcha_cfg` (shape varies between versions).
 * @param {any} cfg
 * @returns {Array<Function | string>}
 */
export function findRecaptchaCallbacks(cfg) {
  /** @type {Array<Function | string>} */
  const out = [];
  const seen = new Set();
  /** @param {any} o @param {number} depth */
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 5 || seen.has(o)) return;
    seen.add(o);
    if (typeof Node !== 'undefined' && o instanceof Node) return;
    for (const k of Object.keys(o)) {
      /** @type {any} */
      let v;
      try {
        v = o[k];
      } catch {
        continue;
      }
      if (k === 'callback' && (typeof v === 'function' || (typeof v === 'string' && v))) out.push(v);
      else if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(cfg?.clients, 0);
  return out;
}

/** Listen for tokens from the isolated world and hand them to the page's reCAPTCHA callbacks. */
export function installCaptchaBridge() {
  const w = /** @type {any} */ (window);
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.tag !== CAPTCHA_TOKEN_TAG || typeof d.token !== 'string' || !d.token || d.token.length > 10_000) return;
    for (const cb of findRecaptchaCallbacks(w.___grecaptcha_cfg)) {
      try {
        if (typeof cb === 'function') cb(d.token);
        else if (/^[\w.$]+$/.test(cb) && typeof w[cb] === 'function') w[cb](d.token);
      } catch {
        // Never break the page.
      }
    }
  });
}
