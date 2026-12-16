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
