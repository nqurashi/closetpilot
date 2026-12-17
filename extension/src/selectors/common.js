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

/**
 * Attributes whose values describe page structure, not user content. The Diagnostics report lists their
 * values (never text or field contents) so a broken selector can be fixed from a pasted report.
 */
export const PAGE_HINT_ATTRS = ['data-testid', 'data-et-name', 'name'];
