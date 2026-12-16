// Reading the Poshmark closet grid: load every lazy tile (PM-01), identify tiles, scrape listing fields (PM-12).
// Read-only: nothing here clicks a marketplace control. Selectors come only from selectors/poshmark.js.
import { parsePrice } from '../../config/fees.js';
import { resolveAll, resolveOne } from '../../selectors/registry.js';
import { POSHMARK } from '../../selectors/poshmark.js';
import { StoppedError } from '../lib/errors.js';
import { PACE_SCALE, humanDelayMs, sleep } from '../lib/pacing.js';

/**
 * @typedef {object} ListingRow
 * @property {string} id stable listing id (last segment of the listing URL)
 * @property {string} title
 * @property {string} brand
 * @property {string} size
 * @property {number | null} price
 * @property {number | null} originalPrice
 * @property {string} coverUrl
 * @property {string} listingUrl
 */

/** @param {ParentNode} [root] */
export function listTiles(root = document) {
  return resolveAll(POSHMARK.closetTile, root);
}

/**
 * Stable id for a tile: the listing URL's last path segment; falls back to data attributes.
 * @param {Element} tile
 * @returns {string}
 */
export function tileId(tile) {
  const link = resolveOne(POSHMARK.tileCover, tile)?.el;
  const href = link?.getAttribute('href') ?? '';
  const m = /\/listing\/([^/?#]+)/.exec(href);
  if (m) return decodeURIComponent(m[1]);
  return tile.getAttribute('data-post-id') ?? tile.getAttribute('data-id') ?? '';
}

/**
 * The tile for a listing id, looked up fresh every time: the grid re-renders and reorders after a share.
 * @param {string} id
 * @param {ParentNode} [root]
 */
export function findTile(id, root = document) {
  return listTiles(root).find((t) => tileId(t) === id) ?? null;
}

/** @param {Element | null | undefined} el */
const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * @param {Element} tile
 * @param {string} [base] page URL used to make links absolute
 * @returns {ListingRow}
 */
export function scrapeTile(tile, base = location.href) {
  const cover = resolveOne(POSHMARK.tileCover, tile)?.el;
  const img = cover?.getElementsByTagName('img')[0] ?? tile.getElementsByTagName('img')[0] ?? null;
  const abs = (/** @type {string | null | undefined} */ u) => {
    if (!u) return '';
    try {
      const url = new URL(u, base);
      return /^https?:$/.test(url.protocol) ? url.href : '';
    } catch {
      return '';
    }
  };
  return {
    id: tileId(tile),
    title: text(resolveOne(POSHMARK.tileTitle, tile)?.el),
    brand: text(resolveOne(POSHMARK.tileBrand, tile)?.el),
    size: text(resolveOne(POSHMARK.tileSize, tile)?.el).replace(/^size:?\s*/i, ''),
    price: parsePrice(text(resolveOne(POSHMARK.tilePrice, tile)?.el)),
    originalPrice: parsePrice(text(resolveOne(POSHMARK.tileOriginalPrice, tile)?.el)),
    coverUrl: abs(img?.getAttribute('src')),
    listingUrl: abs(cover?.getAttribute('href')),
  };
}

/**
 * @param {ParentNode} [root]
 * @returns {ListingRow[]} rows in grid order (top first), unique ids only
 */
export function scrapeCloset(root = document) {
  const seen = new Set();
  /** @type {ListingRow[]} */
  const rows = [];
  for (const t of listTiles(root)) {
    const row = scrapeTile(t);
    if (!row.id || seen.has(row.id)) continue;
    seen.add(row.id);
    rows.push(row);
  }
  return rows;
}

/**
 * Resolve when the tile count differs from `count`, or after `timeoutMs`.
 * @param {number} count
 * @param {number} timeoutMs
 * @param {AbortSignal} [signal]
 */
function tileCountChange(count, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new StoppedError());
    /** @param {() => void} fn */
    const finish = (fn) => {
      observer.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const observer = new MutationObserver(() => {
      if (listTiles().length !== count) finish(() => resolve(true));
    });
    const timer = setTimeout(() => finish(() => resolve(false)), timeoutMs);
    const onAbort = () => finish(() => reject(new StoppedError()));
    signal?.addEventListener('abort', onAbort, { once: true });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
}

function scrollToBottom() {
  const el = document.scrollingElement ?? document.documentElement;
  if (typeof window.scrollTo === 'function') window.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
}

/**
 * Scroll the closet until no new tiles load (PM-01). Stops after `idleRounds` scrolls in a row add nothing.
 * @param {{
 *   signal?: AbortSignal, onProgress?: (count: number) => void,
 *   idleRounds?: number, roundTimeoutMs?: number, maxRounds?: number,
 * }} [opts]
 * @returns {Promise<Element[]>}
 */
export async function loadAllTiles(opts = {}) {
  const { signal, onProgress, idleRounds = 3, maxRounds = 600 } = opts;
  const roundTimeoutMs = opts.roundTimeoutMs ?? Math.max(400, 3000 * PACE_SCALE);
  let count = listTiles().length;
  onProgress?.(count);
  let idle = 0;
  for (let round = 0; round < maxRounds && idle < idleRounds; round++) {
    if (signal?.aborted) throw new StoppedError();
    scrollToBottom();
    await tileCountChange(count, roundTimeoutMs, signal);
    const now = listTiles().length;
    if (now > count) {
      idle = 0;
      count = now;
      onProgress?.(count);
    } else {
      idle++;
    }
    await sleep(humanDelayMs(250, 700) * PACE_SCALE, signal);
  }
  if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0, behavior: 'auto' });
  return listTiles();
}
