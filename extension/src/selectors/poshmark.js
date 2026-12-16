// Poshmark selectors. Sources: supplied Technical Spec and Starter Codebase; the client's mock harness (Dec 17
// 2026) for the party option, tile menu, Offer to Likers modal and rate-limit modal (marked "mock"). All
// UNVERIFIED until checked read-only on a live closet. Fallbacks are added only once seen on real markup.
// Update `verified` with the date when checked.

/** @typedef {import('./registry.js').SelectorDef} SelectorDef */

/**
 * @param {Location | URL} loc
 * @returns {'closet' | 'listing' | 'edit' | 'party' | 'create' | 'other'}
 */
export function pageType(loc) {
  const p = loc.pathname;
  if (/^\/closet\/[^/]+/.test(p)) return 'closet';
  if (/^\/edit-listing\//.test(p) || /^\/listing\/[^/]+\/edit\/?$/.test(p)) return 'edit';
  if (/^\/listing\//.test(p)) return 'listing';
  if (/^\/party\//.test(p)) return 'party';
  if (/^\/create-listing/.test(p)) return 'create';
  return 'other';
}

/** @type {Record<string, SelectorDef>} */
export const POSHMARK = {
  closetTile: {
    name: 'poshmark.closet.tile',
    primary: 'div.tile[data-et-name="listing"]',
    fallbacks: ['div.tile'],
    pages: ['closet', 'party'],
    verified: null,
  },
  tileShareButton: {
    name: 'poshmark.tile.shareButton',
    primary: '[data-et-name="share"]',
    fallbacks: [],
    pages: ['closet', 'party', 'listing'],
    verified: null,
  },
  shareToFollowers: {
    name: 'poshmark.share.toFollowers',
    primary: '[data-et-name="share_my_followers"]',
    fallbacks: [],
    pages: ['share-modal'],
    verified: null,
    note: 'Appears only after the share modal opens.',
  },
  tileTitle: {
    name: 'poshmark.tile.title',
    primary: '.tile__title',
    fallbacks: [],
    pages: ['closet'],
    verified: null,
  },
  tilePrice: {
    name: 'poshmark.tile.price',
    primary: '.p--t--1',
    fallbacks: [],
    pages: ['closet'],
    verified: null,
  },
  tileCover: {
    name: 'poshmark.tile.cover',
    primary: 'a.tile__covershot',
    fallbacks: ['a[href*="/listing/"]'],
    note: 'Fallback is a generic listing link inside the tile.',
    pages: ['closet'],
    verified: null,
  },
  tileSize: {
    name: 'poshmark.tile.size',
    primary: '.tile__details__pipe__size',
    fallbacks: [],
    pages: ['closet'],
    verified: null,
    note: 'Starter Codebase CSV export. Optional: empty cell if missing.',
  },
  tileBrand: {
    name: 'poshmark.tile.brand',
    primary: '.tile__details__pipe__brand',
    fallbacks: [],
    pages: ['closet'],
    verified: null,
    note: 'Starter Codebase CSV export. Optional: empty cell if missing.',
  },
  tileOriginalPrice: {
    name: 'poshmark.tile.originalPrice',
    primary: '.td--lt',
    fallbacks: [],
    pages: ['tile-optional'],
    verified: null,
    note: 'Struck-through list price. No source document gives it: unverified guess. Optional: empty cell if missing.',
  },
  shareToParty: {
    name: 'poshmark.share.toParty',
    primary: '[data-et-name="share_to_party"]',
    fallbacks: [],
    pages: ['share-modal'],
    verified: null,
    note: 'mock. Shown in the share modal only while a Posh Party is live.',
  },
  rateLimitModal: {
    name: 'poshmark.rateLimit.modal',
    primary: '[data-testid="rate-limit-modal"]',
    fallbacks: [],
    pages: ['rate-limit-notice'],
    verified: null,
    note: 'mock. "Slow down" notice: treated like HTTP 429 (circuit breaker).',
  },
  tileMenu: {
    name: 'poshmark.tile.menu',
    primary: '[data-et-name="menu"]',
    fallbacks: [],
    pages: ['closet'],
    verified: null,
    note: 'mock. Opens the listing menu with Offer to Likers.',
  },
  offerToLikers: {
    name: 'poshmark.menu.offerToLikers',
    primary: '[data-et-name="offer_to_likers"]',
    fallbacks: [],
    pages: ['tile-menu'],
    verified: null,
    note: 'mock. Disabled when the listing has no likers.',
  },
  otlModal: {
    name: 'poshmark.otl.modal',
    primary: '[data-testid="offer-modal"]',
    fallbacks: [],
    pages: ['otl-modal'],
    verified: null,
    note: 'mock.',
  },
  otlPrice: {
    name: 'poshmark.otl.price',
    primary: 'input[name="offerPrice"]',
    fallbacks: [],
    pages: ['otl-modal'],
    verified: null,
    note: 'mock (same name as the eBay offer field in the Phase 2 spec).',
  },
  otlFreeShipping: {
    name: 'poshmark.otl.freeShipping',
    primary: 'input[name="freeShipping"]',
    fallbacks: [],
    pages: ['otl-modal'],
    verified: null,
    note: 'mock. Checkbox; the real site may use a shipping discount dropdown.',
  },
  otlSend: {
    name: 'poshmark.otl.send',
    primary: '[data-testid="send-offer-btn"]',
    fallbacks: [],
    pages: ['otl-modal'],
    verified: null,
    note: 'mock.',
  },
  otlError: {
    name: 'poshmark.otl.error',
    primary: '[data-testid="offer-modal"] .error',
    fallbacks: [],
    pages: ['otl-modal'],
    verified: null,
    note: 'mock. Validation message shown when Poshmark refuses the offer.',
  },
};

/** @type {SelectorDef[]} */
export const POSHMARK_LIST = Object.values(POSHMARK);
