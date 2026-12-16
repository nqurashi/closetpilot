// Selector registry (ENG-02). Each marketplace file lists named selectors with a primary, fallbacks,
// the pages they apply to and the date they were last verified on the live site.

/**
 * @typedef {object} SelectorDef
 * @property {string} name unique, e.g. "poshmark.closet.tile"
 * @property {string} primary CSS selector
 * @property {string[]} fallbacks tried in order when primary finds nothing
 * @property {string[]} pages page types where the element is expected (see pageType in each marketplace file)
 * @property {string | null} verified ISO date last checked on the live site, or null if never verified
 * @property {string} [note]
 */

/**
 * @param {SelectorDef} def
 * @returns {string[]} primary then fallbacks
 */
export function candidates(def) {
  return [def.primary, ...def.fallbacks];
}

/**
 * First element matching the primary or a fallback.
 * @param {SelectorDef} def
 * @param {ParentNode} [root]
 * @returns {{ el: Element, via: number } | null} via: 0 primary, 1+ fallback index + 1
 */
export function resolveOne(def, root = document) {
  const list = candidates(def);
  for (let i = 0; i < list.length; i++) {
    const el = root.querySelector(list[i]);
    if (el) return { el, via: i };
  }
  return null;
}

/**
 * All elements for the first candidate that matches anything.
 * @param {SelectorDef} def
 * @param {ParentNode} [root]
 * @returns {Element[]}
 */
export function resolveAll(def, root = document) {
  for (const sel of candidates(def)) {
    const found = root.querySelectorAll(sel);
    if (found.length) return Array.from(found);
  }
  return [];
}

/**
 * Check every selector expected on the current page type (Diagnostics panel).
 * @param {SelectorDef[]} defs
 * @param {string} page
 * @param {ParentNode} [root]
 */
export function health(defs, page, root = document) {
  return defs
    .filter((d) => d.pages.includes(page) || d.pages.includes('any'))
    .map((d) => {
      const hit = resolveOne(d, root);
      return {
        name: d.name,
        found: Boolean(hit),
        via: hit ? (hit.via === 0 ? 'primary' : `fallback ${hit.via}`) : null,
        verified: d.verified,
      };
    });
}

/**
 * Shape check used by unit tests and at runtime startup.
 * @param {SelectorDef[]} defs
 * @returns {string[]} problems
 */
export function validate(defs) {
  const problems = [];
  const names = new Set();
  for (const d of defs) {
    if (!d.name || names.has(d.name)) problems.push(`duplicate or empty name: ${d.name}`);
    names.add(d.name);
    if (typeof d.primary !== 'string' || !d.primary) problems.push(`${d.name}: primary missing`);
    if (!Array.isArray(d.fallbacks)) problems.push(`${d.name}: fallbacks must be an array`);
    if (!Array.isArray(d.pages) || d.pages.length === 0) problems.push(`${d.name}: pages missing`);
    if (d.verified !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.verified))) problems.push(`${d.name}: verified must be YYYY-MM-DD or null`);
    for (const sel of candidates(d)) {
      try {
        document.createDocumentFragment().querySelector(sel);
      } catch {
        problems.push(`${d.name}: invalid CSS "${sel}"`);
      }
    }
  }
  return problems;
}

/** A structural token: starts with a letter, word characters plus . : - only, at most 60 long. */
const HINT_VALUE = /^[A-Za-z][\w.:-]{0,59}$/;

/**
 * Distinct values of structural attributes on the page, with counts, for the Diagnostics report.
 * Long ids inside a value are folded to "*" so "tile-6512abcd1234" and "tile-6512abcd9999" group together.
 * Values that do not look like a structural token (spaces, quotes, other text) are skipped.
 * @param {string[]} attrs
 * @param {ParentNode} [root]
 * @param {number} [limit] distinct values kept per attribute
 * @returns {{ attr: string, values: [string, number][], more: boolean }[]}
 */
export function pageHints(attrs, root = document, limit = 120) {
  return attrs.map((attr) => {
    /** @type {Map<string, number>} */
    const counts = new Map();
    let more = false;
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      const raw = (el.getAttribute(attr) ?? '').trim();
      if (!HINT_VALUE.test(raw)) continue;
      const v = raw.replace(/[0-9a-f]{8,}|\d{4,}/gi, '*');
      if (!counts.has(v) && counts.size >= limit) {
        more = true;
        continue;
      }
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    const values = /** @type {[string, number][]} */ ([...counts].sort((a, b) => a[0].localeCompare(b[0])));
    return { attr, values, more };
  });
}
