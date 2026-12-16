// Selectors shared by every marketplace. Source: Technical Spec 4A.3 and Utility Modules (unverified).

/** @type {import('./registry.js').SelectorDef} */
export const CAPTCHA = {
  name: 'common.captcha',
  primary: '#captcha-modal',
  fallbacks: [
    '.captcha-popup',
    'iframe[src*="recaptcha"]',
    'iframe[src*="hcaptcha"]',
    'iframe[src*="captcha"]',
    'iframe[title*="challenge"]',
    '.g-recaptcha',
  ],
  pages: ['any'],
  verified: null,
  note: 'Only counts when visible; hidden widgets on login pages are ignored.',
};

/** @type {import('./registry.js').SelectorDef} */
export const CAPTCHA_SITEKEY = {
  name: 'common.captcha.sitekey',
  primary: '[data-sitekey]',
  fallbacks: ['iframe[src*="recaptcha"][src*="k="]', 'iframe[src*="captcha"][src*="k="]'],
  pages: ['captcha'],
  verified: null,
  note: 'Utility Modules detectCaptcha(). The iframe fallbacks carry the key in the "k" URL parameter.',
};

/** @type {import('./registry.js').SelectorDef} */
export const CAPTCHA_RESPONSE = {
  name: 'common.captcha.response',
  primary: 'textarea[name="g-recaptcha-response"]',
  fallbacks: ['#g-recaptcha-response'],
  pages: ['captcha'],
  verified: null,
  note: 'Standard reCAPTCHA v2 response field: the 2Captcha token is written here (PACE-07).',
};

/**
 * Attributes whose values describe page structure, not user content. The Diagnostics report lists their
 * values (never text or field contents) so a broken selector can be fixed from a pasted report.
 */
export const PAGE_HINT_ATTRS = ['data-testid', 'data-et-name', 'name'];
