// In-page "Optimize with AI" and "Check eBay Sold Comps" buttons on Poshmark listing and edit pages (AI-06, AI-09).
// Rendered in their own Shadow DOM under #cp-listing-tools; clicks are passed to the sidebar's AI tab through
// runtime.bus, so the page itself is never changed here.
import { resolveOne } from '../../selectors/registry.js';
import { POSHMARK, pageType } from '../../selectors/poshmark.js';
import { h } from '../sidebar/h.js';
import { APP_NAME } from '../../config/brand.js';

export const TOOLS_ID = 'cp-listing-tools';

const TOOLS_CSS = `
:host { all: initial; display: block; margin: 10px 0; }
.cp-tools { display: flex; gap: 8px; flex-wrap: wrap; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
button { font: inherit; font-size: 13px; font-weight: 600; padding: 8px 12px; border-radius: 6px; cursor: pointer; }
.cp-ai { background: #4f46e5; color: #ffffff; border: 1px solid #4f46e5; }
.cp-comps { background: #ffffff; color: #1f2937; border: 1px solid #9ca3af; }
button:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
`;

/**
 * Where the buttons go: after the title on a listing page, above the form on the edit page.
 * @param {Document} doc
 * @returns {{ el: Element, where: 'after' | 'before' } | null}
 */
function anchor(doc) {
  const page = doc.location ? pageType(doc.location) : 'other';
  if (page === 'listing') {
    const hit = resolveOne(POSHMARK.listingTitle, doc);
    return hit ? { el: hit.el, where: 'after' } : null;
  }
  if (page === 'edit') {
    const hit = resolveOne(POSHMARK.editForm, doc);
    return hit ? { el: hit.el, where: 'before' } : null;
  }
  return null;
}

/**
 * @param {Document} doc
 * @param {(action: 'optimize' | 'comps') => void} onAction
 */
function buildTools(doc, onAction) {
  const host = doc.createElement('div');
  host.id = TOOLS_ID;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = TOOLS_CSS;
  shadow.append(
    style,
    h('div', { class: 'cp-tools', attrs: { role: 'group', 'aria-label': `${APP_NAME} listing tools` } }, [
      h('button', { class: 'cp-ai', text: 'Optimize with AI', attrs: { type: 'button' }, on: { click: () => onAction('optimize') } }),
      h('button', { class: 'cp-comps', text: 'Check eBay Sold Comps', attrs: { type: 'button' }, on: { click: () => onAction('comps') } }),
    ]),
  );
  return host;
}

/**
 * Keep the buttons in place while the single-page app changes pages.
 * @param {{ bus: { emit: (name: 'ai', v: { action: 'optimize' | 'comps' }) => void } }} runtime
 * @param {{ doc?: Document, intervalMs?: number }} [opts]
 * @returns {{ sync: () => void, stop: () => void }}
 */
export function installListingTools(runtime, opts = {}) {
  const doc = opts.doc ?? document;
  /** @type {HTMLElement | null} */
  let host = null;
  /** @type {Element | null} */
  let placedAt = null;
  const sync = () => {
    const a = anchor(doc);
    if (!a) {
      host?.remove();
      placedAt = null;
      return;
    }
    if (host?.isConnected && placedAt === a.el) return;
    host ??= buildTools(doc, (action) => runtime.bus.emit('ai', { action }));
    if (a.where === 'after') a.el.after(host);
    else a.el.before(host);
    placedAt = a.el;
  };
  sync();
  const timer = setInterval(sync, opts.intervalMs ?? 1000);
  return {
    sync,
    stop: () => {
      clearInterval(timer);
      host?.remove();
    },
  };
}
