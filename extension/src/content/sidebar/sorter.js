// Visual Closet Sorter (PM-10, PM-11): a full-screen overlay in its own Shadow DOM where the seller arranges
// listings by drag and drop or keyboard, then saves the order and (optionally) shares in reverse to lock it in.
// Read-only towards Poshmark: the overlay never clicks marketplace controls; sharing goes through the queue.
import { h, setText } from './h.js';

export const SORTER_ID = 'cp-sorter-root';

const SORTER_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.cp-sorter-backdrop { position: fixed; inset: 0; background: rgba(17, 24, 39, 0.55); display: flex; align-items: center; justify-content: center;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 13px; color: #202124; }
.cp-sorter { width: min(1100px, 96vw); height: min(800px, 92vh); background: #ffffff; border-radius: 10px; display: flex; flex-direction: column;
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.3); }
.cp-sorter-head { padding: 14px 18px; border-bottom: 1px solid #e5e7eb; }
.cp-sorter-head h2 { margin: 0 0 4px 0; font-size: 16px; }
.cp-sorter-head p { margin: 0; color: #4b5563; font-size: 12px; }
.cp-sorter-grid { list-style: none; margin: 0; padding: 14px 18px; overflow: auto; flex: 1;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; align-content: start; }
.cp-card { border: 2px solid #e5e7eb; border-radius: 8px; padding: 6px; background: #ffffff; cursor: grab; display: flex; flex-direction: column; gap: 4px; }
.cp-card[aria-grabbed="true"], .cp-card.cp-dragging { border-color: #4f46e5; opacity: 0.6; }
.cp-card.cp-drop-target { border-color: #4f46e5; border-style: dashed; }
.cp-card:focus-visible, button:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
.cp-card img { width: 100%; aspect-ratio: 1 / 1; object-fit: cover; border-radius: 4px; background: #f3f4f6; }
.cp-card-pos { font-weight: 700; color: #4f46e5; font-size: 11px; }
.cp-card-title { font-size: 12px; line-height: 1.3; max-height: 3.9em; overflow: hidden; }
.cp-card-price { font-weight: 700; font-size: 12px; }
.cp-card-moves { display: flex; gap: 4px; }
.cp-card-moves button { flex: 1; border: 1px solid #9ca3af; background: #ffffff; border-radius: 4px; padding: 2px 0; cursor: pointer; font: inherit; }
.cp-sorter-foot { padding: 12px 18px; border-top: 1px solid #e5e7eb; display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.cp-sorter-foot .cp-sr { margin-right: auto; color: #4b5563; font-size: 12px; }
.cp-sbtn { padding: 9px 14px; border-radius: 6px; font: inherit; font-weight: 600; cursor: pointer; border: 1px solid #4f46e5; background: #ffffff; color: #4f46e5; }
.cp-sbtn-primary { background: #4f46e5; color: #ffffff; }
`;

/**
 * Initial order: the saved order for ids still in the closet, then any new listings in grid order.
 * @param {string[]} gridIds top first
 * @param {string[]} saved
 */
export function initialOrder(gridIds, saved) {
  const present = new Set(gridIds);
  const kept = saved.filter((id) => present.has(id));
  const keptSet = new Set(kept);
  return [...kept, ...gridIds.filter((id) => !keptSet.has(id))];
}

/**
 * Move `id` to index `to` (clamped).
 * @param {string[]} order
 * @param {string} id
 * @param {number} to
 */
export function moveTo(order, id, to) {
  const from = order.indexOf(id);
  if (from < 0) return order;
  const next = order.filter((x) => x !== id);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, id);
  return next;
}

/**
 * @param {{
 *   rows: import('../poshmark/closet.js').ListingRow[], saved: string[],
 *   onSave: (ids: string[]) => Promise<void>, onApply: (ids: string[]) => Promise<void>, doc?: Document,
 * }} p
 * @returns {{ host: HTMLElement, close: () => void, order: () => string[] }}
 */
export function openSorter({ rows, saved, onSave, onApply, doc = document }) {
  doc.getElementById(SORTER_ID)?.remove();
  const byId = new Map(rows.map((r) => [r.id, r]));
  let order = initialOrder(
    rows.map((r) => r.id),
    saved,
  );
  const opener = /** @type {HTMLElement | null} */ (doc.activeElement);

  const host = doc.createElement('cp-sorter');
  host.id = SORTER_ID;
  for (const [k, v] of Object.entries({ all: 'initial', position: 'fixed', inset: '0', 'z-index': '2147483647', display: 'block' })) {
    host.style.setProperty(k, v, 'important');
  }
  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = SORTER_CSS;

  const live = h('p', { class: 'cp-sr', attrs: { role: 'status', 'aria-live': 'polite' } });
  const grid = h('ol', { class: 'cp-sorter-grid', attrs: { 'aria-label': 'Listings in closet order. Top of the closet first.' } });
  const saveBtn = h('button', { class: 'cp-sbtn', text: 'Save Order', attrs: { type: 'button' } });
  const applyBtn = h('button', { class: 'cp-sbtn cp-sbtn-primary', text: 'Save & Share to Lock Order', attrs: { type: 'button' } });
  const cancelBtn = h('button', { class: 'cp-sbtn', text: 'Cancel', attrs: { type: 'button' } });
  const dialog = h('div', { class: 'cp-sorter', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cp-sorter-title' } }, [
    h('div', { class: 'cp-sorter-head' }, [
      h('h2', { id: 'cp-sorter-title', text: 'Visual Closet Sorter' }),
      h('p', {
        text: 'Drag listings into the order you want, or focus one and press Alt + Arrow keys (or use the arrow buttons). "Save & Share" shares from the last item up, so Poshmark shows exactly this order.',
      }),
    ]),
    grid,
    h('div', { class: 'cp-sorter-foot' }, [live, cancelBtn, saveBtn, applyBtn]),
  ]);
  shadow.append(style, h('div', { class: 'cp-sorter-backdrop' }, [dialog]));
  doc.documentElement.append(host);

  /** @type {string | null} */
  let dragging = null;

  /** @param {string} id @param {number} to */
  function move(id, to) {
    const before = order.indexOf(id);
    order = moveTo(order, id, to);
    const after = order.indexOf(id);
    if (after === before) return;
    render(id);
    setText(live, `Moved "${byId.get(id)?.title ?? id}" to position ${after + 1} of ${order.length}.`);
  }

  /** @param {string} [focusId] */
  function render(focusId) {
    grid.replaceChildren(
      ...order.map((id, i) => {
        const r = byId.get(id);
        const title = r?.title || id;
        const card = h(
          'li',
          {
            class: 'cp-card',
            attrs: { draggable: 'true', tabindex: 0, 'data-id': id, 'aria-label': `${i + 1}. ${title}` },
            on: {
              dragstart: (e) => {
                dragging = id;
                card.classList.add('cp-dragging');
                try {
                  e.dataTransfer?.setData('text/plain', id);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                } catch {
                  // Some test environments have no DataTransfer.
                }
              },
              dragend: () => {
                dragging = null;
                card.classList.remove('cp-dragging');
              },
              dragover: (e) => {
                if (!dragging || dragging === id) return;
                e.preventDefault();
                card.classList.add('cp-drop-target');
              },
              dragleave: () => card.classList.remove('cp-drop-target'),
              drop: (e) => {
                e.preventDefault();
                card.classList.remove('cp-drop-target');
                if (dragging && dragging !== id) move(dragging, order.indexOf(id));
                dragging = null;
              },
              keydown: (e) => {
                if (e.target !== card || !e.altKey) return;
                const k = e.key;
                if (k === 'ArrowLeft' || k === 'ArrowUp') move(id, order.indexOf(id) - 1);
                else if (k === 'ArrowRight' || k === 'ArrowDown') move(id, order.indexOf(id) + 1);
                else if (k === 'Home') move(id, 0);
                else if (k === 'End') move(id, order.length - 1);
                else return;
                e.preventDefault();
              },
            },
          },
          [
            h('span', { class: 'cp-card-pos', text: `#${i + 1}` }),
            r?.coverUrl ? h('img', { attrs: { src: r.coverUrl, alt: '', loading: 'lazy', draggable: 'false' } }) : null,
            h('span', { class: 'cp-card-title', text: title }),
            h('span', { class: 'cp-card-price', text: r?.price !== null && r?.price !== undefined ? String(r.price) : '' }),
            h('span', { class: 'cp-card-moves' }, [
              h('button', {
                text: '\u2190',
                attrs: { type: 'button', 'aria-label': `Move "${title}" earlier`, disabled: i === 0 },
                on: { click: () => move(id, i - 1) },
              }),
              h('button', {
                text: '\u2192',
                attrs: { type: 'button', 'aria-label': `Move "${title}" later`, disabled: i === order.length - 1 },
                on: { click: () => move(id, i + 1) },
              }),
            ]),
          ],
        );
        return card;
      }),
    );
    if (focusId) /** @type {HTMLElement | null} */ (grid.querySelector(`li[data-id="${CSS_escape(focusId)}"]`))?.focus();
  }

  function close() {
    doc.removeEventListener('keydown', onKey, true);
    host.remove();
    opener?.focus?.();
  }
  /** @param {KeyboardEvent} e */
  function onKey(e) {
    if (e.key === 'Escape' && doc.getElementById(SORTER_ID)) {
      e.preventDefault();
      close();
    }
  }
  doc.addEventListener('keydown', onKey, true);
  cancelBtn.addEventListener('click', close);
  saveBtn.addEventListener('click', async () => {
    await onSave([...order]);
    close();
  });
  applyBtn.addEventListener('click', async () => {
    const ids = [...order];
    close();
    await onApply(ids);
  });

  render();
  /** @type {HTMLElement | null} */ (grid.firstElementChild)?.focus();
  return { host, close, order: () => [...order] };
}

/** @param {string} s */
function CSS_escape(s) {
  return typeof globalThis.CSS?.escape === 'function' ? globalThis.CSS.escape(s) : s.replace(/["\\]/g, '\\$&');
}
