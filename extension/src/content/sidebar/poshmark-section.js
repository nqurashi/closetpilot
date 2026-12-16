// Poshmark tools in the Automate tab: self-share, party share, Offer to Likers, Sort Mode, CSV backup.
// Long actions run in the paced queue; this file only collects settings, loads the closet and starts jobs.
import { poshmarkRegion } from '../../config/fees.js';
import { MSG, sendToBackground } from '../../shared/messaging.js';
import * as store from '../../shared/storage.js';
import { KEYS, SCHEDULE_PENDING_MS } from '../../shared/storage-keys.js';
import { hasFeature } from '../../shared/entitlements.js';
import { csvFileName, toCsv } from '../lib/csv.js';
import { downloadText } from '../lib/download.js';
import { loadAllTiles, scrapeCloset } from '../poshmark/closet.js';
import { otlJob, shareJob, shareOrder } from '../poshmark/jobs.js';
import { h, setText } from './h.js';
import { openSorter } from './sorter.js';

export const CSV_HEADERS = ['Title', 'Brand', 'Size', 'Price', 'Original Price', 'Cover Image URL', 'Listing URL'];
const DISCOUNTS = [10, 15, 20, 25, 30, 40, 50];
export const OTL_DEFAULTS = Object.freeze({ discountPct: 20, minNet: 12, shipping: /** @type {'none' | 'free'} */ ('none') });

/**
 * @param {any} saved
 * @returns {{ discountPct: number, minNet: number, shipping: 'none' | 'free' }}
 */
export function cleanOtlSettings(saved) {
  const d = Number(saved?.discountPct);
  const n = Number(saved?.minNet);
  return {
    discountPct: DISCOUNTS.includes(d) ? d : OTL_DEFAULTS.discountPct,
    minNet: Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n * 100) / 100 : OTL_DEFAULTS.minNet,
    shipping: saved?.shipping === 'free' ? 'free' : 'none',
  };
}

/** @param {import('../poshmark/closet.js').ListingRow} r */
export const csvRow = (r) => ({
  Title: r.title,
  Brand: r.brand,
  Size: r.size,
  Price: r.price ?? '',
  'Original Price': r.originalPrice ?? '',
  'Cover Image URL': r.coverUrl,
  'Listing URL': r.listingUrl,
});

/**
 * @param {import('../lib/runtime.js').Runtime} runtime
 * @returns {HTMLElement}
 */
export function poshmarkSection(runtime) {
  const region = poshmarkRegion(location.hostname);
  /** @type {'free' | 'pro'} */
  let plan = 'free';
  let busy = false;
  /** @type {AbortController | null} */
  let loading = null;

  const msg = h('p', { class: 'cp-help-text', attrs: { role: 'status', 'aria-live': 'polite' } });
  /** @param {string} text @param {'ok' | 'error' | ''} [kind] */
  const say = (text, kind = '') => {
    setText(msg, text);
    msg.className = `cp-help-text${kind ? ` cp-msg-${kind}` : ''}`;
  };
  const notCloset = h('p', {
    class: 'cp-notice',
    text: 'Open your own closet page (poshmark.com/closet/your-name) to share, send offers, sort or back up your listings.',
  });

  // ----- sharing -----
  const reverse = h('input', { id: 'cp-reverse-order', attrs: { type: 'checkbox', checked: true } });
  const shareBtn = h('button', { class: 'cp-btn cp-btn-primary', id: 'cp-btn-share', text: 'Start Self-Share', attrs: { type: 'button' } });
  const partyBtn = h('button', { class: 'cp-btn cp-btn-outline', id: 'cp-btn-party', text: 'Share to Posh Party', attrs: { type: 'button' } });

  // ----- offer to likers -----
  const discount = h(
    'select',
    { class: 'cp-input', id: 'cp-otl-discount' },
    DISCOUNTS.map((d) => h('option', { text: `${d}% Off`, attrs: { value: d } })),
  );
  const minNet = h('input', { class: 'cp-input', id: 'cp-min-profit', attrs: { type: 'number', min: 0, step: '0.01', inputmode: 'decimal' } });
  const freeShip = region.freeShippingDiscount;
  const shipping = h('select', { class: 'cp-input', id: 'cp-otl-shipping' }, [
    h('option', { text: 'No shipping discount', attrs: { value: 'none' } }),
    h('option', {
      text: freeShip === null ? `Free shipping (cost not set for ${region.currency})` : `Free shipping (you pay ${freeShip.toFixed(2)} ${region.currency})`,
      attrs: { value: 'free', disabled: freeShip === null },
    }),
  ]);
  const otlBtn = h('button', { class: 'cp-btn cp-btn-secondary', id: 'cp-btn-otl', text: 'Send Safe Bulk Offers', attrs: { type: 'button' } });

  // ----- tools -----
  const sortBtn = h('button', { class: 'cp-btn cp-btn-outline', id: 'cp-btn-sort', text: 'Sort Mode (Visual Closet Sorter)', attrs: { type: 'button' } });
  const csvBtn = h('button', { class: 'cp-btn cp-btn-outline', id: 'cp-btn-backup', text: 'Export Closet CSV Backup', attrs: { type: 'button' } });
  const cancelLoad = h('button', { class: 'cp-link-btn cp-hidden', text: 'Cancel loading', attrs: { type: 'button' } });

  const proOnly = [otlBtn, sortBtn];
  const proNote = h('p', { class: 'cp-help-text', id: 'cp-pro-note', text: 'Pro: needs a Lifetime Deal key (BYOK & Key tab).' });
  const all = [shareBtn, partyBtn, otlBtn, sortBtn, csvBtn];

  const root = h('section', { class: 'cp-section', attrs: { 'aria-label': 'Poshmark tools' } }, [
    notCloset,
    h('h3', { class: 'cp-section-title', text: 'Closet Sharing' }),
    h('label', { class: 'cp-checkbox', attrs: { for: 'cp-reverse-order' } }, [reverse, h('span', { text: 'Reverse Order (Keep Closet Layout)' })]),
    h('div', { class: 'cp-row' }, [shareBtn, partyBtn]),
    h('h3', { class: 'cp-section-title', text: 'Bulk Offer to Likers (OTL)' }),
    h('div', { class: 'cp-grid-2' }, [
      h('div', {}, [h('label', { class: 'cp-label', text: 'Discount %', attrs: { for: 'cp-otl-discount' } }), discount]),
      h('div', {}, [h('label', { class: 'cp-label', text: `Min Net Profit (${region.currency})`, attrs: { for: 'cp-min-profit' } }), minNet]),
    ]),
    h('label', { class: 'cp-label', text: 'Shipping discount', attrs: { for: 'cp-otl-shipping' } }),
    shipping,
    h('p', {
      class: 'cp-help-text',
      text: `Net = offer - shipping discount - Poshmark fee (${Math.round(region.rate * 100)}%, or ${region.flatFee.toFixed(2)} under ${region.flatUnder}). Listings below your floor are skipped and logged, never sent.`,
    }),
    otlBtn,
    h('h3', { class: 'cp-section-title', text: 'Closet Tools' }),
    sortBtn,
    csvBtn,
    h('div', { class: 'cp-row' }, [msg, cancelLoad]),
  ]);

  // ----- state -----
  const onCloset = () => runtime.pageType() === 'closet';
  function refresh() {
    const closet = onCloset();
    notCloset.classList.toggle('cp-hidden', closet);
    for (const b of all) b.disabled = busy || !closet || runtime.queue.running;
    proNote.classList.toggle('cp-hidden', plan === 'pro');
    for (const b of proOnly) {
      const pro = plan === 'pro';
      if (pro) b.removeAttribute('aria-describedby');
      else b.setAttribute('aria-describedby', 'cp-pro-note');
      const base = b === otlBtn ? 'Send Safe Bulk Offers' : 'Sort Mode (Visual Closet Sorter)';
      setText(b, pro ? base : `${base} (Pro)`);
    }
  }
  runtime.bus.on('usage', (u) => {
    plan = u.plan;
    refresh();
  });
  runtime.queue.on('state', () => refresh());
  // SPA navigation inside Poshmark: re-check the page type.
  const pageTimer = setInterval(refresh, 1500);
  root.addEventListener('cp-destroy', () => clearInterval(pageTimer));

  void store.getMany([KEYS.OTL_SETTINGS, KEYS.SHARE_SETTINGS]).then((v) => {
    const s = cleanOtlSettings(v[KEYS.OTL_SETTINGS]);
    discount.value = String(s.discountPct);
    minNet.value = String(s.minNet);
    shipping.value = s.shipping === 'free' && freeShip !== null ? 'free' : 'none';
    reverse.checked = v[KEYS.SHARE_SETTINGS]?.reverse !== false;
  });
  const saveOtl = () => store.set(KEYS.OTL_SETTINGS, cleanOtlSettings({ discountPct: discount.value, minNet: minNet.value, shipping: shipping.value }));
  for (const el of [discount, minNet, shipping]) el.addEventListener('change', () => void saveOtl());
  reverse.addEventListener('change', () => void store.set(KEYS.SHARE_SETTINGS, { reverse: reverse.checked }));

  /** @param {string} feature */
  function upgrade(feature) {
    runtime.setAlert({
      id: 'pro',
      level: 'info',
      title: 'Pro feature',
      text: `${feature} is part of Lifetime Pro. Free includes self-sharing (50 a day) and 1 CSV backup a day.`,
      action: { label: 'Enter license key', tab: 'settings', focus: 'cp-license-key' },
    });
  }

  /** Checks shared by every action; returns false (with a message) if it cannot start. */
  async function canStart() {
    if (!onCloset()) {
      say('Open your closet page first.', 'error');
      return false;
    }
    if (runtime.queue.running || busy) {
      say('An action is already running. Stop it first.', 'error');
      return false;
    }
    if (!(await runtime.riskAcknowledged())) {
      say('Read and accept the safety notice above first.', 'error');
      return false;
    }
    return true;
  }

  /** Scroll-load the whole closet (PM-01). Returns null if cancelled. */
  async function loadCloset() {
    busy = true;
    loading = new AbortController();
    cancelLoad.classList.remove('cp-hidden');
    refresh();
    try {
      await loadAllTiles({ signal: loading.signal, onProgress: (n) => say(`Loading your closet: ${n} listings so far...`) });
      const rows = scrapeCloset();
      say(`Loaded ${rows.length} listings.`, 'ok');
      return rows;
    } catch {
      say('Loading cancelled.', '');
      return null;
    } finally {
      busy = false;
      loading = null;
      cancelLoad.classList.add('cp-hidden');
      refresh();
    }
  }
  cancelLoad.addEventListener('click', () => loading?.abort());

  /** @param {import('../lib/queue.js').Job} job */
  function start(job) {
    runtime.queue.start(job).catch((e) => say(e instanceof Error ? e.message : String(e), 'error'));
  }

  /**
   * @param {'followers' | 'party'} target
   * @param {{ reverse?: boolean, order?: string[] }} [opts] order: saved Sort Mode order (top first)
   */
  async function runShare(target, opts = {}) {
    if (!(await canStart())) return;
    const rows = await loadCloset();
    if (!rows) return;
    if (!rows.length) return say('No listings found on this page.', 'error');
    let topFirst = rows.map((r) => ({ id: r.id, title: r.title }));
    if (opts.order) {
      const byId = new Map(topFirst.map((r) => [r.id, r]));
      const wanted = opts.order.map((id) => byId.get(id)).filter((r) => r !== undefined);
      const rest = topFirst.filter((r) => !opts.order?.includes(r.id));
      topFirst = [...wanted, ...rest];
    }
    const rev = opts.order ? true : (opts.reverse ?? reverse.checked);
    const items = shareOrder(topFirst, rev);
    const label = opts.order ? 'Apply sorted order' : target === 'party' ? 'Party Share' : rev ? 'Self-Share (reverse order)' : 'Self-Share';
    say('');
    start(shareJob({ items, target, label, runtime }));
  }

  async function runOtl() {
    if (plan !== 'pro') return upgrade('Bulk Offer to Likers');
    const settings = cleanOtlSettings({ discountPct: discount.value, minNet: minNet.value, shipping: shipping.value });
    const typed = Number(minNet.value);
    if (minNet.value.trim() === '' || !Number.isFinite(typed) || typed < 0 || typed > 100_000) {
      say('Enter a minimum net profit between 0 and 100000.', 'error');
      minNet.focus();
      return;
    }
    await saveOtl();
    if (!(await canStart())) return;
    const rows = await loadCloset();
    if (!rows) return;
    if (!rows.length) return say('No listings found on this page.', 'error');
    say('');
    start(otlJob({ rows, settings, region, runtime }));
  }

  async function runSorter() {
    if (plan !== 'pro') return upgrade('The Visual Closet Sorter');
    if (!(await canStart())) return;
    const rows = await loadCloset();
    if (!rows) return;
    if (!rows.length) return say('No listings found on this page.', 'error');
    const saved = /** @type {string[]} */ ((await store.get(KEYS.SORT_ORDER)) ?? []);
    openSorter({
      rows,
      saved,
      onSave: async (ids) => {
        await store.set(KEYS.SORT_ORDER, ids);
        runtime.log(`Sort order saved (${ids.length} listings)`, 'success');
        say('Sort order saved.', 'ok');
      },
      onApply: async (ids) => {
        await store.set(KEYS.SORT_ORDER, ids);
        runtime.log(`Sort order saved (${ids.length} listings): sharing in reverse to lock it in`, 'info');
        await runShare('followers', { order: ids });
      },
    });
  }

  async function runCsv() {
    if (!(await canStart())) return;
    const rows = await loadCloset();
    if (!rows) return;
    if (!rows.length) return say('No listings found on this page.', 'error');
    const r = await sendToBackground(MSG.CSV_CONSUME).catch(() => null);
    if (!r?.ok) return say('Could not check your CSV allowance. Try again.', 'error');
    if (!r.data.allowed) {
      runtime.setAlert({
        id: 'csv',
        level: 'info',
        title: 'Daily CSV backup used',
        text: 'The free plan includes 1 CSV backup a day. It resets at midnight, or unlock unlimited backups with Lifetime Pro.',
        action: { label: 'Enter license key', tab: 'settings', focus: 'cp-license-key' },
      });
      return;
    }
    const name = csvFileName('closet-backup');
    downloadText(name, toCsv(CSV_HEADERS, rows.map(csvRow)));
    runtime.log(`CSV backup saved: ${name} (${rows.length} listings), kept on this computer only`, 'success');
    say(`Saved ${name} with ${rows.length} listings.`, 'ok');
  }

  shareBtn.addEventListener('click', () => void runShare('followers'));
  partyBtn.addEventListener('click', () => void runShare('party', { reverse: false }));
  otlBtn.addEventListener('click', () => void runOtl());
  sortBtn.addEventListener('click', () => void runSorter());
  csvBtn.addEventListener('click', () => void runCsv());

  // ENG-03: Chrome slows timers in hidden tabs. Pacing only ever gets slower, never faster, but tell the user.
  const onVisibility = () => {
    if (document.hidden && runtime.queue.running) {
      runtime.setAlert({
        id: 'hidden',
        level: 'info',
        title: 'Tab in the background',
        text: 'Chrome slows down background tabs, so actions will run slower (never faster). Keep this tab visible for normal speed.',
      });
    } else if (!document.hidden) {
      runtime.clearAlert('hidden');
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  runtime.queue.on('state', (st) => {
    if (st.status !== 'running' && st.status !== 'paused') runtime.clearAlert('hidden');
  });

  // PACE-13: a scheduled run the service worker marked as pending starts here, on the saved closet page.
  async function maybeScheduled() {
    const s = await store.get(KEYS.SCHEDULE);
    if (!s?.enabled || !s.pendingAt || Date.now() - s.pendingAt > SCHEDULE_PENDING_MS) return;
    if (!hasFeature(plan, 'scheduledSharing') || !onCloset() || runtime.queue.running || busy) return;
    let saved;
    try {
      saved = new URL(s.closetUrl);
    } catch {
      return;
    }
    if (saved.origin !== location.origin || saved.pathname.replace(/\/$/, '') !== location.pathname.replace(/\/$/, '')) return;
    await store.set(KEYS.SCHEDULE, { ...s, pendingAt: 0 }); // claim it so a second tab does not start too
    runtime.log('Scheduled sharing started', 'info');
    await runShare('followers', { reverse: s.reverse !== false });
  }
  const stopSched = store.onChange([KEYS.SCHEDULE], () => void maybeScheduled());
  root.addEventListener('cp-destroy', stopSched);
  void runtime.ready.then(() => runtime.refreshUsage()).then((u) => {
    if (u) plan = u.plan;
    refresh();
    return maybeScheduled();
  });

  root.append(proNote);
  refresh();
  return root;
}

