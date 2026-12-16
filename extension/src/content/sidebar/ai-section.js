// AI & Comps tab (AI-06..10): Optimize with AI, Check eBay Sold Comps, editable output boxes, Apply and Copy.
// The in-page buttons next to the listing send the same requests through runtime.bus ('ai').
import { TITLE_MAX } from '../../config/providers.js';
import * as store from '../../shared/storage.js';
import { KEYS } from '../../shared/storage-keys.js';
import * as byok from '../lib/byok.js';
import { isError } from '../lib/errors.js';
import { h, setText } from './h.js';

/**
 * Copy text: the async clipboard API where the page allows it, else a hidden-selection copy.
 * @param {string} text
 * @param {HTMLInputElement | HTMLTextAreaElement} field the box holding the same text (selection fallback)
 */
async function copyText(text, field) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection copy
  }
  field.focus();
  field.select();
  // Deprecated but still the only option on insecure pages (local test harness).
  const ok = document.execCommand('copy');
  field.setSelectionRange(field.value.length, field.value.length);
  return ok;
}

/**
 * @param {import('../lib/runtime.js').Runtime} runtime
 * @returns {HTMLElement}
 */
export function aiSection(runtime) {
  const listingLine = h('p', { class: 'cp-help-text cp-ai-listing' });
  const providerLine = h('p', { class: 'cp-help-text' });
  const addKeyBtn = h('button', { class: 'cp-link-btn cp-hidden', text: 'Add an AI key', attrs: { type: 'button' } });
  const optimizeBtn = h('button', { class: 'cp-btn cp-btn-primary', id: 'cp-ai-optimize', text: 'Optimize with AI', attrs: { type: 'button' } });
  const compsBtn = h('button', { class: 'cp-btn cp-btn-outline', id: 'cp-ai-comps', text: 'Check eBay Sold Comps', attrs: { type: 'button' } });
  const msg = h('p', { class: 'cp-help-text', attrs: { role: 'status', 'aria-live': 'polite' } });

  const titleBox = h('input', { class: 'cp-input', id: 'cp-ai-title', attrs: { type: 'text', maxlength: TITLE_MAX, 'aria-describedby': 'cp-ai-title-count' } });
  const titleCount = h('span', { class: 'cp-muted', id: 'cp-ai-title-count' });
  const descBox = h('textarea', { class: 'cp-input cp-textarea', id: 'cp-ai-desc', attrs: { rows: 9 } });
  const applyBtn = h('button', { class: 'cp-btn cp-btn-primary', id: 'cp-ai-apply', text: 'Apply to Listing Form', attrs: { type: 'button' } });
  const copyTitleBtn = h('button', { class: 'cp-btn cp-btn-outline', text: 'Copy Title', attrs: { type: 'button' } });
  const copyDescBtn = h('button', { class: 'cp-btn cp-btn-outline', text: 'Copy Description', attrs: { type: 'button' } });
  const applyHint = h('p', { class: 'cp-help-text', text: 'To apply, open Edit listing on Poshmark. You can also copy the text.' });
  const result = h('div', { class: 'cp-ai-result cp-hidden', attrs: { role: 'group', 'aria-label': 'AI suggestion' } }, [
    h('div', { class: 'cp-stat-row' }, [h('label', { class: 'cp-label', text: 'SEO title', attrs: { for: 'cp-ai-title' } }), titleCount]),
    titleBox,
    h('label', { class: 'cp-label', text: 'Description', attrs: { for: 'cp-ai-desc' } }),
    descBox,
    applyBtn,
    applyHint,
    h('div', { class: 'cp-row' }, [copyTitleBtn, copyDescBtn]),
  ]);

  const section = h('section', { class: 'cp-ai', attrs: { 'aria-labelledby': 'cp-ai-title-h' } }, [
    h('h3', { class: 'cp-section-title', id: 'cp-ai-title-h', text: 'Listing Optimizer & Sold Comps' }),
    listingLine,
    h('div', {}, [providerLine, addKeyBtn]),
    h('div', { class: 'cp-row' }, [optimizeBtn, compsBtn]),
    msg,
    result,
  ]);

  /** @param {string} text @param {'ok' | 'error' | ''} kind */
  const say = (text, kind) => {
    setText(msg, text);
    msg.className = `cp-help-text${kind ? ` cp-msg-${kind}` : ''}`;
  };

  let busy = false;
  let hasKey = false;

  function refreshPage() {
    const adapter = byok.listingAdapter();
    const listing = adapter?.scrape() ?? null;
    setText(listingLine, listing ? `Listing: ${listing.title}` : 'Open a Poshmark listing or Edit listing page to use these tools.');
    optimizeBtn.disabled = busy || !listing;
    compsBtn.disabled = !listing;
    const canApply = Boolean(adapter?.canApply());
    applyBtn.disabled = busy || !canApply;
    applyHint.classList.toggle('cp-hidden', canApply);
  }

  async function refreshProvider() {
    try {
      const v = await byok.getAiView();
      const p = v.providers.find((x) => x.id === v.provider);
      hasKey = Boolean(p?.saved);
      setText(
        providerLine,
        !p || !p.saved ? 'No AI key yet. Add your own key (Gemini has a free tier).' : `AI: ${p.label} (${p.model}), ${p.verified ? 'Verified & Ready' : 'key not verified'}.`,
      );
      addKeyBtn.classList.toggle('cp-hidden', Boolean(p?.verified));
      setText(addKeyBtn, hasKey ? 'Check your AI key' : 'Add an AI key');
    } catch {
      // service worker restarting: next refresh fills it in
    }
  }

  function updateCount() {
    setText(titleCount, `${titleBox.value.length}/${TITLE_MAX}`);
  }
  titleBox.addEventListener('input', updateCount);

  addKeyBtn.addEventListener('click', () => runtime.bus.emit('navigate', { tab: 'settings', focus: 'cp-ai-key' }));

  async function optimize() {
    if (busy) return;
    const listing = byok.listingAdapter()?.scrape() ?? null;
    if (!listing) {
      say('Open a Poshmark listing or Edit listing page first.', 'error');
      return;
    }
    busy = true;
    refreshPage();
    say('Writing a new title and description with your AI key...', '');
    try {
      const r = await byok.optimizeListing({
        title: listing.title,
        brand: listing.brand,
        description: listing.description,
        size: listing.size,
        condition: listing.condition,
      });
      if (!r.ok) {
        say(r.message, 'error');
        if (r.reason === 'no_key' || r.reason === 'invalid_key') addKeyBtn.classList.remove('cp-hidden');
        runtime.log(`AI optimize failed: ${r.message}`, 'warn');
        return;
      }
      titleBox.value = r.title ?? '';
      descBox.value = r.description ?? '';
      updateCount();
      result.classList.remove('cp-hidden');
      say(`Done with ${r.provider}. Edit the text if you like, then Apply or Copy.`, 'ok');
      runtime.log(`AI suggested a new title and description (${r.provider})`, 'success');
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      busy = false;
      refreshPage();
      void refreshProvider();
    }
  }

  async function comps() {
    const listing = byok.listingAdapter()?.scrape() ?? null;
    if (!listing) {
      say('Open a Poshmark listing page first.', 'error');
      return;
    }
    try {
      const r = await byok.openSoldComps(listing.title);
      say(r.ok ? 'Opened eBay sold listings in a new tab.' : (r.message ?? 'Could not open eBay.'), r.ok ? 'ok' : 'error');
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  optimizeBtn.addEventListener('click', () => void optimize());
  compsBtn.addEventListener('click', () => void comps());

  applyBtn.addEventListener('click', async () => {
    const adapter = byok.listingAdapter();
    const title = titleBox.value.trim();
    const description = descBox.value.trim();
    if (!adapter?.canApply()) {
      say('Open Edit listing on Poshmark to apply the text.', 'error');
      return;
    }
    if (!title && !description) {
      say('Nothing to apply yet.', 'error');
      return;
    }
    busy = true;
    refreshPage();
    say('Writing the text into the edit form...', '');
    try {
      const final = await runtime.queue.start(adapter.applyJob({ title, description }));
      if (final.status === 'done') say('Written into the form. Review it, then click Save on Poshmark.', 'ok');
      else say(final.message || 'Stopped before the form was updated.', 'error');
    } catch (e) {
      if (isError(e, 'RiskNotAcknowledgedError')) say('Accept the safety notice on the Automate tab first.', 'error');
      else say(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      busy = false;
      refreshPage();
    }
  });

  copyTitleBtn.addEventListener('click', async () => {
    const ok = await copyText(titleBox.value, titleBox);
    say(ok ? 'Title copied.' : 'Copy failed: select the text and press Ctrl+C.', ok ? 'ok' : 'error');
  });
  copyDescBtn.addEventListener('click', async () => {
    const ok = await copyText(descBox.value, descBox);
    say(ok ? 'Description copied.' : 'Copy failed: select the text and press Ctrl+C.', ok ? 'ok' : 'error');
  });

  // In-page buttons (next to the listing) ask through the bus.
  runtime.bus.on('ai', (req) => {
    runtime.bus.emit('navigate', { tab: 'ai' });
    if (req.action === 'optimize') void optimize();
    else if (req.action === 'comps') void comps();
  });

  store.onChange([KEYS.BYOK], () => void refreshProvider());
  refreshPage();
  void refreshProvider();
  // Poshmark is a single-page app: follow page changes.
  setInterval(() => {
    if (section.isConnected) refreshPage();
  }, 1500);

  return section;
}
