// Poshmark listing scraper (PM-14) and the "Apply" job that writes AI text into the edit form (AI-08).
// Reading is passive. Writing goes through the queue context like every other marketplace action.
import { TITLE_MAX } from '../../config/providers.js';
import { resolveAll, resolveOne } from '../../selectors/registry.js';
import { POSHMARK, pageType } from '../../selectors/poshmark.js';
import { JobAbortError } from '../lib/errors.js';

/**
 * @typedef {object} ListingData
 * @property {string} id listing id from the URL ('' when unknown)
 * @property {string} url page URL without query or hash
 * @property {'listing' | 'edit'} page
 * @property {string} title
 * @property {string} brand
 * @property {string} size
 * @property {string} condition
 * @property {string} price
 * @property {string} description
 * @property {string[]} images absolute http(s) image URLs
 */

/** @param {Location | URL} loc */
export function listingIdFromPath(loc) {
  const m = /^\/(?:listing|edit-listing)\/([^/?#]+)/.exec(loc.pathname);
  if (!m) return '';
  const slug = decodeURIComponent(m[1]);
  const last = slug.split('-').pop() ?? '';
  // Real ids are 24 hex characters at the end of the slug; mock ids keep their own form.
  return /^[0-9a-f]{24}$/i.test(last) ? last : slug;
}

/** @param {Element | null | undefined} el */
function text(el) {
  if (!el) return '';
  const h = /** @type {HTMLElement} */ (el);
  const raw = typeof h.innerText === 'string' && h.innerText ? h.innerText : (el.textContent ?? '');
  return raw.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/** Single-line field: all whitespace collapsed. @param {Element | null | undefined} el */
const line = (el) => text(el).replace(/\s+/g, ' ');

/** @param {Element | null | undefined} el */
function value(el) {
  if (!el) return '';
  const f = /** @type {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} */ (el);
  return typeof f.value === 'string' ? f.value.trim() : '';
}

/** @param {import('../../selectors/registry.js').SelectorDef} def @param {ParentNode} root */
const one = (def, root) => resolveOne(def, root)?.el ?? null;

/**
 * Read the listing on a listing or edit page (PM-14). Returns null when this is not a listing page or the title
 * cannot be found.
 * @param {Document} [doc]
 * @param {Location | URL} [loc]
 * @returns {ListingData | null}
 */
export function scrapeListing(doc = document, loc = location) {
  const page = pageType(loc);
  if (page !== 'listing' && page !== 'edit') return null;
  const base = { id: listingIdFromPath(loc), url: `${loc.origin}${loc.pathname}`, page };
  if (page === 'edit') {
    const title = value(one(POSHMARK.editTitle, doc));
    if (!title) return null;
    return {
      ...base,
      title,
      brand: value(one(POSHMARK.editBrand, doc)),
      size: value(one(POSHMARK.editSize, doc)),
      condition: value(one(POSHMARK.editCondition, doc)),
      price: value(one(POSHMARK.editPrice, doc)),
      description: value(one(POSHMARK.editDescription, doc)),
      images: [],
    };
  }
  const title = line(one(POSHMARK.listingTitle, doc));
  if (!title) return null;
  /** @type {string[]} */
  const images = [];
  for (const el of resolveAll(POSHMARK.listingImage, doc)) {
    const src = el.getAttribute('src') ?? '';
    try {
      const u = new URL(src, loc.href);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && !images.includes(u.href)) images.push(u.href);
    } catch {
      // not a URL: skip
    }
  }
  return {
    ...base,
    title,
    brand: line(one(POSHMARK.listingBrand, doc)),
    size: line(one(POSHMARK.listingSize, doc)).replace(/^size:?\s*/i, ''),
    condition: line(one(POSHMARK.listingCondition, doc)),
    price: line(one(POSHMARK.listingPrice, doc)),
    description: text(one(POSHMARK.listingDescription, doc)),
    images,
  };
}

/**
 * Read a form field's real value (the native getter, not a framework override).
 * @param {HTMLInputElement | HTMLTextAreaElement} el
 */
function nativeValue(el) {
  const get = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.get;
  return String(get ? get.call(el) : el.value);
}

/** @param {string} s */
const norm = (s) => s.replace(/\r\n?/g, '\n').trim();

/**
 * Queue job: write the AI title and description into the Poshmark edit form (AI-08). It never clicks Save:
 * the user reviews the text and saves.
 * @param {{ title: string, description: string }} text
 * @returns {import('../lib/queue.js').Job}
 */
export function applyAiJob(text) {
  const title = text.title.trim().slice(0, TITLE_MAX);
  const description = text.description.trim();
  return {
    type: 'poshmark.aiApply',
    label: 'Apply AI text',
    items: [{ id: 'form' }],
    async process(_item, ctx) {
      const titleEl = /** @type {HTMLInputElement} */ (await ctx.find(POSHMARK.editTitle, { timeoutMs: 5000 }));
      const descEl = /** @type {HTMLTextAreaElement} */ (await ctx.find(POSHMARK.editDescription, { timeoutMs: 5000 }));
      if (title) {
        await ctx.setValue(titleEl, title);
        if (norm(nativeValue(titleEl)) !== norm(title)) throw new JobAbortError('The edit form did not accept the new title. Paste it with Copy Title instead.');
        await ctx.wait(400);
      }
      if (description) {
        await ctx.setValue(descEl, description);
        if (norm(nativeValue(descEl)) !== norm(description)) {
          throw new JobAbortError('The edit form did not accept the new description. Paste it with Copy Description instead.');
        }
      }
      return { outcome: 'done', text: 'AI title and description written into the edit form. Review them, then click Save on Poshmark.' };
    },
  };
}
