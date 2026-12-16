// Poshmark listing scraper (PM-14), Apply job (AI-08), in-page AI buttons (AI-06/09) and CAPTCHA token
// plumbing (PACE-07).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAiJob, listingIdFromPath, scrapeListing } from '../../extension/src/content/poshmark/listing.js';
import { TOOLS_ID, installListingTools } from '../../extension/src/content/poshmark/listing-tools.js';
import { readSitekey } from '../../extension/src/content/lib/captcha.js';
import { CAPTCHA_TOKEN_TAG, findRecaptchaCallbacks } from '../../extension/src/content/lib/captcha-bridge.js';
import { injectCaptchaToken, setNativeInputValue } from '../../extension/src/content/lib/actions.js';
import { POSHMARK_LIST } from '../../extension/src/selectors/poshmark.js';
import { CAPTCHA_RESPONSE, CAPTCHA_SITEKEY } from '../../extension/src/selectors/common.js';
import { validate } from '../../extension/src/selectors/registry.js';

const LISTING_HTML = `
  <div data-testid="listing-images"><img class="listing__image" src="/img/a.jpg"><img class="listing__image" src="https://cdn.example/b.jpg"><img src="javascript:alert(1)"></div>
  <h1 class="listing__title" data-testid="listing-title">  Madewell Denim
    Jacket </h1>
  <div data-testid="listing-price">$48.00</div>
  <b data-testid="listing-brand">Madewell</b>
  <b data-testid="listing-size">Size: M</b>
  <p data-testid="listing-description">Classic jacket.  Worn twice.</p>`;

const EDIT_HTML = `
  <form data-testid="listing-edit-form" id="edit-form">
    <input type="text" name="title" value="Old title">
    <textarea name="description">Old description</textarea>
    <input name="brand" value="Madewell"><input name="size" value="M"><input name="price" value="48">
    <select name="condition"><option>Good</option><option selected>Excellent</option></select>
  </form>`;

beforeEach(() => {
  document.body.replaceChildren();
});

/** @param {string} html */
function mount(html) {
  document.body.insertAdjacentHTML('beforeend', html);
}

describe('selectors', () => {
  it('new listing, edit and CAPTCHA selectors are valid', () => {
    expect(validate([...POSHMARK_LIST, CAPTCHA_SITEKEY, CAPTCHA_RESPONSE])).toEqual([]);
  });
});

describe('scrapeListing (PM-14)', () => {
  it('reads a listing page', () => {
    mount(LISTING_HTML);
    const r = scrapeListing(document, new URL('https://poshmark.com/listing/Madewell-Denim-Jacket-5f2b6c7d8e9fa0b1c2d3e4f5'));
    expect(r).toEqual({
      id: '5f2b6c7d8e9fa0b1c2d3e4f5',
      url: 'https://poshmark.com/listing/Madewell-Denim-Jacket-5f2b6c7d8e9fa0b1c2d3e4f5',
      page: 'listing',
      title: 'Madewell Denim Jacket',
      brand: 'Madewell',
      size: 'M',
      condition: '',
      price: '$48.00',
      description: 'Classic jacket. Worn twice.',
      images: ['https://poshmark.com/img/a.jpg', 'https://cdn.example/b.jpg'],
    });
  });

  it('reads the edit form', () => {
    mount(EDIT_HTML);
    const r = scrapeListing(document, new URL('http://poshmark.mock:8080/listing/pm-001/edit'));
    expect(r).toMatchObject({ id: 'pm-001', page: 'edit', title: 'Old title', description: 'Old description', brand: 'Madewell', size: 'M', price: '48', condition: 'Excellent' });
  });

  it('null off listing pages or without a title', () => {
    mount(LISTING_HTML);
    expect(scrapeListing(document, new URL('https://poshmark.com/closet/me'))).toBeNull();
    document.body.replaceChildren();
    expect(scrapeListing(document, new URL('https://poshmark.com/listing/x'))).toBeNull();
  });

  it('listingIdFromPath', () => {
    expect(listingIdFromPath(new URL('https://poshmark.com/listing/A-B-0123456789abcdef01234567'))).toBe('0123456789abcdef01234567');
    expect(listingIdFromPath(new URL('https://poshmark.com/edit-listing/0123456789abcdef01234567'))).toBe('0123456789abcdef01234567');
    expect(listingIdFromPath(new URL('https://poshmark.com/feed'))).toBe('');
  });
});

/** A React-like controlled input: the instance value setter is overridden, so `el.value = x` does not stick. */
function controlled(/** @type {HTMLInputElement | HTMLTextAreaElement} */ el) {
  let state = el.value;
  const proto = Object.getPrototypeOf(el);
  const native = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(proto, 'value'));
  Object.defineProperty(el, 'value', {
    configurable: true,
    get: () => state,
    set: () => {
      // framework ignores direct writes
    },
  });
  el.addEventListener('input', () => {
    state = /** @type {any} */ (native.get).call(el);
  });
  return { get: () => state };
}

/** Minimal queue context. */
function fakeCtx() {
  return /** @type {any} */ ({
    find: async (/** @type {any} */ def) => document.querySelector(def.primary),
    setValue: async (/** @type {any} */ el, /** @type {string} */ v) => setNativeInputValue(el, v),
    wait: async () => {},
  });
}

describe('applyAiJob (AI-08, P1-BYOK-03)', () => {
  it('writes into controlled fields so the framework state changes, and never clicks Save', async () => {
    mount(EDIT_HTML);
    const title = /** @type {HTMLInputElement} */ (document.querySelector('[name="title"]'));
    const desc = /** @type {HTMLTextAreaElement} */ (document.querySelector('[name="description"]'));
    const t = controlled(title);
    const d = controlled(desc);
    const submit = vi.fn((e) => e.preventDefault());
    document.querySelector('form')?.addEventListener('submit', submit);
    const job = applyAiJob({ title: `New ${'x'.repeat(100)}`, description: 'Line 1\n- Bullet' });
    const r = await job.process(job.items[0], fakeCtx(), 0);
    expect(r.outcome).toBe('done');
    expect(t.get()).toHaveLength(80);
    expect(d.get()).toBe('Line 1\n- Bullet');
    expect(submit).not.toHaveBeenCalled();
  });

  it('stops with a clear message when the form does not take the text', async () => {
    mount(EDIT_HTML);
    const ctx = fakeCtx();
    ctx.setValue = async () => {};
    const job = applyAiJob({ title: 'New title', description: 'New description' });
    await expect(job.process(job.items[0], ctx, 0)).rejects.toMatchObject({ name: 'JobAbortError' });
  });
});

describe('in-page buttons (AI-06, AI-09)', () => {
  it('sit after the listing title and send clicks to the AI tab through the bus', () => {
    mount(LISTING_HTML);
    window.history.replaceState(null, '', '/listing/Madewell-Denim-Jacket-5f2b6c7d8e9fa0b1c2d3e4f5');
    const emit = vi.fn();
    const tools = installListingTools({ bus: { emit } }, { intervalMs: 60_000 });
    const host = /** @type {HTMLElement} */ (document.getElementById(TOOLS_ID));
    expect(host.previousElementSibling?.getAttribute('data-testid')).toBe('listing-title');
    const buttons = [...(host.shadowRoot?.querySelectorAll('button') ?? [])];
    expect(buttons.map((b) => b.textContent)).toEqual(['Optimize with AI', 'Check eBay Sold Comps']);
    buttons[0].click();
    buttons[1].click();
    expect(emit.mock.calls).toEqual([
      ['ai', { action: 'optimize' }],
      ['ai', { action: 'comps' }],
    ]);
    // Leaving the listing page removes them.
    window.history.replaceState(null, '', '/closet/me');
    tools.sync();
    expect(document.getElementById(TOOLS_ID)).toBeNull();
    tools.stop();
  });

  it('sit above the edit form', () => {
    mount(EDIT_HTML);
    window.history.replaceState(null, '', '/listing/pm-001/edit');
    const tools = installListingTools({ bus: { emit: vi.fn() } }, { intervalMs: 60_000 });
    expect(document.getElementById(TOOLS_ID)?.nextElementSibling?.tagName).toBe('FORM');
    tools.stop();
    window.history.replaceState(null, '', '/');
  });
});

describe('CAPTCHA token plumbing (PACE-07)', () => {
  it('reads the site key from data-sitekey or the iframe k parameter', () => {
    mount('<div class="g-recaptcha" data-sitekey="6LcABCDEFGHIJKLMNOP"></div>');
    expect(readSitekey()).toBe('6LcABCDEFGHIJKLMNOP');
    document.body.replaceChildren();
    mount('<iframe src="https://www.google.com/recaptcha/api2/anchor?ar=1&k=6LcQRSTUVWXYZ012345&co=x"></iframe>');
    expect(readSitekey()).toBe('6LcQRSTUVWXYZ012345');
    document.body.replaceChildren();
    mount('<div data-sitekey="bad key!"></div>');
    expect(readSitekey()).toBeNull();
  });

  it('writes the token into the response field and posts it to the page bridge', () => {
    mount('<textarea name="g-recaptcha-response" id="g-recaptcha-response"></textarea>');
    const posted = vi.spyOn(window, 'postMessage');
    expect(injectCaptchaToken('TOKEN_1')).toBe(1);
    expect(/** @type {HTMLTextAreaElement} */ (document.querySelector('textarea')).value).toBe('TOKEN_1');
    expect(posted).toHaveBeenCalledWith({ tag: CAPTCHA_TOKEN_TAG, token: 'TOKEN_1' }, window.location.origin);
    posted.mockRestore();
  });

  it('finds the page reCAPTCHA callbacks in nested config', () => {
    const fn = () => {};
    const cfg = { clients: { 0: { a: { b: { callback: fn, sitekey: 'k' } } }, 1: { x: { callback: 'onDone' } } } };
    expect(findRecaptchaCallbacks(cfg)).toEqual([fn, 'onDone']);
    expect(findRecaptchaCallbacks(undefined)).toEqual([]);
  });
});
