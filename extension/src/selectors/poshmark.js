// Poshmark selectors. Source: supplied Technical Spec and Starter Codebase. All UNVERIFIED until checked on a
// live test closet (owner test accounts pending). Fallbacks are added only once seen on real markup.
// Update `verified` with the date when checked.

/** @typedef {import('./registry.js').SelectorDef} SelectorDef */

/**
 * @param {Location | URL} loc
 * @returns {'closet' | 'listing' | 'edit' | 'party' | 'create' | 'other'}
 */
export function pageType(loc) {
  const p = loc.pathname;
  if (/^\/closet\/[^/]+/.test(p)) return 'closet';
  if (/^\/edit-listing\//.test(p)) return 'edit';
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
};

/** @type {SelectorDef[]} */
export const POSHMARK_LIST = Object.values(POSHMARK);
