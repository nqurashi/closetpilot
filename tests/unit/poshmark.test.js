import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChrome } from '../helpers/chrome-mock.js';
import { POSHMARK_REGIONS } from '../../extension/src/config/fees.js';
import { JobAbortError, SelectorMissingError, isError } from '../../extension/src/content/lib/errors.js';
import { PACE_SCALE } from '../../extension/src/content/lib/pacing.js';
import { findTile, loadAllTiles, scrapeCloset, scrapeTile, tileId } from '../../extension/src/content/poshmark/closet.js';
import { otlJob, shareJob, shareOrder } from '../../extension/src/content/poshmark/jobs.js';
import { CSV_HEADERS, cleanOtlSettings, csvRow, poshmarkSection } from '../../extension/src/content/sidebar/poshmark-section.js';
import { Emitter } from '../../extension/src/content/lib/emitter.js';
import { initialOrder, moveTo, openSorter } from '../../extension/src/content/sidebar/sorter.js';
import { cleanTimes, isClosetUrl, nextOccurrence, onScheduleAlarm, syncScheduleAlarms } from '../../extension/src/background/schedule.js';
import { pageType } from '../../extension/src/selectors/poshmark.js';
import { toCsv } from '../../extension/src/content/lib/csv.js';

/** @param {number} i @param {Partial<{ price: string, likers: boolean, size: string }>} [o] */
function tileHtml(i, o = {}) {
  return `<div class="tile" data-et-name="listing" data-post-id="p${i}">
    <a class="tile__covershot" href="/listing/Item-${i}-abc${i}"><img src="/img/${i}.png" alt=""></a>
    <a class="tile__title">Item ${i}</a><span class="p--t--1">${o.price ?? `$${10 * i}`}</span><span class="td--lt">$${20 * i}</span>
    <span class="tile__details__pipe__size">${o.size ?? 'Size: M'}</span><span class="tile__details__pipe__brand">Brand ${i}</span>
    <button data-et-name="share">s</button><button data-et-name="menu">m</button></div>`;
}

beforeEach(() => {
  installChrome();
  document.body.replaceChildren();
});
afterEach(() => vi.useRealTimers());

describe('closet reading (PM-01, PM-12)', () => {
  it('reads every field, absolute URLs, size without the label, ids from the listing URL', () => {
    document.body.innerHTML = tileHtml(1) + tileHtml(2, { size: 'XL' });
    const [a, b] = scrapeCloset();
    expect(a).toEqual({
      id: 'Item-1-abc1',
      title: 'Item 1',
      brand: 'Brand 1',
      size: 'M',
      price: 10,
      originalPrice: 20,
      coverUrl: 'http://localhost:3000/img/1.png',
      listingUrl: 'http://localhost:3000/listing/Item-1-abc1',
    });
    expect(b.size).toBe('XL');
    expect(findTile('Item-2-abc2')?.getAttribute('data-post-id')).toBe('p2');
  });

  it('drops javascript: links and duplicate tiles', () => {
    document.body.innerHTML = tileHtml(1) + tileHtml(1);
    const tile = /** @type {Element} */ (document.querySelector('.tile'));
    tile.querySelector('a')?.setAttribute('href', 'javascript:alert(1)');
    expect(scrapeTile(tile).listingUrl).toBe('');
    expect(tileId(tile)).toBe('p1');
    expect(scrapeCloset()).toHaveLength(2);
  });

  it('scrolls until no new tiles load, then returns all of them', async () => {
    document.body.innerHTML = tileHtml(1);
    let next = 2;
    vi.stubGlobal('scrollTo', () => {
      if (next <= 7) setTimeout(() => document.body.insertAdjacentHTML('beforeend', tileHtml(next++) + tileHtml(next++)), 5);
    });
    const progress = vi.fn();
    const tiles = await loadAllTiles({ roundTimeoutMs: 60, onProgress: progress });
    expect(tiles).toHaveLength(7);
    expect(progress).toHaveBeenLastCalledWith(7);
    vi.unstubAllGlobals();
  });

  it('page types include the mock edit route', () => {
    expect(pageType(new URL('https://poshmark.com/closet/me'))).toBe('closet');
    expect(pageType(new URL('https://poshmark.com/listing/x-1/edit'))).toBe('edit');
    expect(pageType(new URL('https://poshmark.com/edit-listing/abc'))).toBe('edit');
    expect(pageType(new URL('https://poshmark.com/listing/x-1'))).toBe('listing');
  });
});

/** Fake queue context: records calls, never waits. */
function fakeCtx() {
  const calls = /** @type {string[]} */ ([]);
  return {
    calls,
    ctx: /** @type {any} */ ({
      find: vi.fn(async () => {
        calls.push('find');
        throw new Error('should not be called');
      }),
      click: vi.fn(async () => calls.push('click')),
      setValue: vi.fn(async () => calls.push('setValue')),
      consumeShare: vi.fn(async () => calls.push('consume')),
      waitGone: vi.fn(async () => true),
      wait: vi.fn(async () => {}),
      log: vi.fn(),
      status: vi.fn(),
    }),
  };
}
const rt = { reportRateLimit: vi.fn(async () => null), captchaActive: () => false, lastCaptchaAt: () => 0 };

describe('jobs', () => {
  it('reverse order shares the bottom listing first (PM-04)', () => {
    const items = [1, 2, 3].map((i) => ({ id: `i${i}`, title: `T${i}` }));
    expect(shareOrder(items, true).map((x) => x.id)).toEqual(['i3', 'i2', 'i1']);
    expect(shareOrder(items, false).map((x) => x.id)).toEqual(['i1', 'i2', 'i3']);
  });

  it('OTL skips a listing below the floor without touching the page (PM-08)', async () => {
    const job = otlJob({ rows: [], settings: { discountPct: 20, minNet: 15, shipping: 'free' }, region: POSHMARK_REGIONS.US, runtime: rt });
    const { ctx, calls } = fakeCtx();
    const row = { id: 'b', title: 'Item B', brand: '', size: '', price: 12, originalPrice: null, coverUrl: '', listingUrl: '' };
    const r = await job.process(row, ctx, 0);
    expect(r.outcome).toBe('skipped');
    expect(r.text).toContain('below your 15.00 floor');
    expect(calls).toEqual([]);
  });

  describe('OTL with no likers closes the menu it opened (PM-06, pre-launch fix 6)', () => {
    const job = () => otlJob({ rows: [], settings: { discountPct: 10, minNet: 0, shipping: 'none' }, region: POSHMARK_REGIONS.US, runtime: rt });
    const row = { id: 'Item-1-abc1', title: 'Item 1', brand: '', size: '', price: 50, originalPrice: null, coverUrl: '', listingUrl: '' };
    /** @param {{ closesOn: 'dismiss' | 'toggle' | 'never' }} o */
    function setup({ closesOn }) {
      document.body.innerHTML = tileHtml(1);
      const menuBtn = /** @type {HTMLElement} */ (document.querySelector('[data-et-name="menu"]'));
      const openMenu = () => {
        const m = document.createElement('div');
        m.className = 'menu';
        m.innerHTML = '<button data-et-name="offer_to_likers" disabled>Offer to Likers</button>';
        document.body.append(m);
      };
      const { ctx, calls } = fakeCtx();
      ctx.find = vi.fn(async (/** @type {any} */ def) => {
        const el = document.querySelector(def.primary);
        if (!el) throw new Error(`missing ${def.name}`);
        return el;
      });
      ctx.click = vi.fn(async (/** @type {Element} */ el) => {
        calls.push(el === menuBtn ? 'click:menu' : 'click');
        if (el !== menuBtn) return;
        const open = document.querySelector('.menu');
        if (!open) openMenu();
        else if (closesOn === 'toggle') open.remove();
      });
      ctx.dismiss = vi.fn(async () => {
        calls.push('dismiss');
        if (closesOn === 'dismiss') document.querySelector('.menu')?.remove();
      });
      return { ctx, calls };
    }

    it('Escape / outside click closes it: no extra click on the menu button', async () => {
      const { ctx, calls } = setup({ closesOn: 'dismiss' });
      const r = await job().process(row, ctx, 0);
      expect(r).toMatchObject({ outcome: 'skipped', text: 'Skipped "Item 1": no likers' });
      expect(calls).toEqual(['click:menu', 'dismiss']);
      expect(document.querySelector('.menu')).toBeNull();
    });

    it('falls back to clicking the menu button again when Escape does not close it', async () => {
      const { ctx, calls } = setup({ closesOn: 'toggle' });
      await job().process(row, ctx, 0);
      expect(calls).toEqual(['click:menu', 'dismiss', 'click:menu']);
      expect(document.querySelector('.menu')).toBeNull();
    });

    it('a menu that never closes is logged and the run goes on (not an error)', async () => {
      const { ctx, calls } = setup({ closesOn: 'never' });
      const r = await job().process(row, ctx, 0);
      expect(r.outcome).toBe('skipped');
      expect(calls).toEqual(['click:menu', 'dismiss', 'click:menu']);
      expect(ctx.log).toHaveBeenCalledWith('The listing menu did not close by itself: continuing', 'warn');
    });
  });

  it('a share consumes the daily counter before the first click (LIC-04)', async () => {
    document.body.innerHTML = tileHtml(1);
    const job = shareJob({ items: [{ id: 'Item-1-abc1', title: 'Item 1' }], target: 'followers', label: 'Self-Share', runtime: rt });
    const { ctx, calls } = fakeCtx();
    const choice = document.createElement('button');
    ctx.find = vi.fn(async (/** @type {any} */ def) => {
      if (def.name === 'poshmark.tile.shareButton') return document.querySelector('[data-et-name="share"]');
      if (def.name === 'poshmark.share.toFollowers') return choice;
      throw new SelectorMissingError(def.name);
    });
    const r = await job.process({ id: 'Item-1-abc1', title: 'Item 1' }, ctx, 0);
    expect(r.outcome).toBe('done');
    expect(calls).toEqual(['consume', 'click', 'click']);
  });

  it('party share without a live party aborts the run instead of pausing (PM-03)', async () => {
    document.body.innerHTML = tileHtml(1);
    const job = shareJob({ items: [], target: 'party', label: 'Party Share', runtime: rt });
    const { ctx } = fakeCtx();
    ctx.find = vi.fn(async (/** @type {any} */ def) => {
      if (def.name === 'poshmark.tile.shareButton') return document.querySelector('[data-et-name="share"]');
      throw new SelectorMissingError(def.name);
    });
    await expect(job.process({ id: 'Item-1-abc1', title: 'Item 1' }, ctx, 0)).rejects.toThrow('No live Posh Party');
  });

  it('a "slow down" notice trips the circuit breaker instead of waiting for the menu (PACE-09)', async () => {
    document.body.innerHTML = tileHtml(1);
    const report = vi.fn(async () => ({ until: 1, status: 429 }));
    const job = shareJob({ items: [], target: 'followers', label: 'Self-Share', runtime: { reportRateLimit: report, captchaActive: () => false, lastCaptchaAt: () => 0 } });
    const { ctx } = fakeCtx();
    ctx.find = vi.fn(async (/** @type {any} */ def) => {
      if (def.name === 'poshmark.tile.shareButton') return document.querySelector('[data-et-name="share"]');
      if (def.name === 'poshmark.rateLimit.modal') return document.body;
      return new Promise(() => {}); // the share menu never opens
    });
    await expect(job.process({ id: 'Item-1-abc1', title: 'Item 1' }, ctx, 0)).rejects.toMatchObject({ name: 'CircuitOpenError' });
    expect(report).toHaveBeenCalledWith(429, 'localhost', 'Poshmark asked to slow down');
  });

  it('a CAPTCHA that blocked the share menu and was already solved still gets one retry (PACE-07)', async () => {
    document.body.innerHTML = tileHtml(1);
    let captchaAt = 0;
    const job = shareJob({
      items: [],
      target: 'followers',
      label: 'Self-Share',
      runtime: { reportRateLimit: vi.fn(async () => null), captchaActive: () => false, lastCaptchaAt: () => captchaAt },
    });
    const { ctx, calls } = fakeCtx();
    const choice = document.createElement('button');
    let attempt = 0;
    ctx.find = vi.fn(async (/** @type {any} */ def) => {
      if (def.name === 'poshmark.tile.shareButton') return document.querySelector('[data-et-name="share"]');
      if (def.name === 'poshmark.share.toFollowers') {
        attempt++;
        if (attempt === 1) {
          captchaAt = Date.now(); // the CAPTCHA came up instead of the menu, and was solved before the wait ended
          throw new SelectorMissingError(def.name);
        }
        return choice;
      }
      return new Promise(() => {});
    });
    const r = await job.process({ id: 'Item-1-abc1', title: 'Item 1' }, ctx, 0);
    expect(r.outcome).toBe('done');
    expect(calls).toEqual(['consume', 'click', 'click', 'click']);
  });

  it('error types are recognised across bundles by name', () => {
    const foreign = new Error('x');
    foreign.name = 'JobAbortError';
    expect(isError(foreign, 'JobAbortError')).toBe(true);
    expect(isError(new JobAbortError('y'), 'JobAbortError')).toBe(true);
    expect(isError(new Error('z'), 'JobAbortError')).toBe(false);
    expect(isError('JobAbortError', 'JobAbortError')).toBe(false);
  });

  it('unit tests run with real pacing (scale 1)', () => {
    expect(PACE_SCALE).toBe(1);
  });
});

describe('OTL settings and CSV rows', () => {
  it('cleans stored settings', () => {
    expect(cleanOtlSettings(null)).toEqual({ discountPct: 20, minNet: 12, shipping: 'none' });
    expect(cleanOtlSettings({ discountPct: '30', minNet: '15.005', shipping: 'free' })).toEqual({ discountPct: 30, minNet: 15.01, shipping: 'free' });
    expect(cleanOtlSettings({ discountPct: 99, minNet: -1, shipping: 'x' })).toEqual({ discountPct: 20, minNet: 12, shipping: 'none' });
  });

  it('writes the 7 spec columns with the formula guard (PM-12, ENG-05)', () => {
    const csv = toCsv(CSV_HEADERS, [
      csvRow({ id: 'a', title: '=HYPERLINK("x")', brand: 'B', size: 'M', price: 5, originalPrice: null, coverUrl: 'https://c', listingUrl: 'https://l' }),
    ]);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines[0]).toBe('Title,Brand,Size,Price,Original Price,Cover Image URL,Listing URL');
    expect(lines[1]).toBe(`"'=HYPERLINK(""x"")",B,M,5,,https://c,https://l`);
  });
});

describe('Visual Closet Sorter (PM-10, PM-11)', () => {
  it('keeps the saved order for listings still present and appends new ones', () => {
    expect(initialOrder(['a', 'b', 'c', 'd'], ['c', 'x', 'a'])).toEqual(['c', 'a', 'b', 'd']);
    expect(moveTo(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a']);
    expect(moveTo(['a', 'b', 'c'], 'c', -5)).toEqual(['c', 'a', 'b']);
  });

  it('opens an accessible dialog, moves by keyboard and buttons, saves the order', async () => {
    const rows = ['a', 'b', 'c'].map((id) => ({ id, title: `T ${id}`, brand: '', size: '', price: 1, originalPrice: null, coverUrl: '', listingUrl: '' }));
    const onSave = vi.fn(async () => {});
    const s = openSorter({ rows, saved: [], onSave, onApply: vi.fn(async () => {}) });
    const root = /** @type {ShadowRoot} */ (s.host.shadowRoot);
    expect(root.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
    const first = /** @type {HTMLElement} */ (root.querySelector('li[data-id="a"]'));
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }));
    expect(s.order()).toEqual(['b', 'a', 'c']);
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Moved "T a" to position 2 of 3.');
    /** @type {HTMLButtonElement} */ (root.querySelector('button[aria-label="Move \\"T c\\" earlier"]')).click();
    expect(s.order()).toEqual(['b', 'c', 'a']);
    /** @type {HTMLButtonElement} */ ([...root.querySelectorAll('button')].find((b) => b.textContent === 'Save Order')).click();
    await Promise.resolve();
    expect(onSave).toHaveBeenCalledWith(['b', 'c', 'a']);
    expect(document.getElementById('cp-sorter-root')).toBeNull();
  });

  it('Escape closes without saving', () => {
    const onSave = vi.fn(async () => {});
    openSorter({ rows: [], saved: [], onSave, onApply: vi.fn(async () => {}) });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.getElementById('cp-sorter-root')).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('scheduled sharing (PACE-13)', () => {
  it('cleans times and validates the closet URL against the injected hosts', () => {
    expect(cleanTimes(['09:00', 'bad', '24:00', '07:30', '09:00', '1:00', '23:59', '12:00'])).toEqual(['07:30', '09:00', '12:00', '23:59']);
    const m = ['https://poshmark.com/*'];
    expect(isClosetUrl('https://poshmark.com/closet/me', m)).toBe(true);
    expect(isClosetUrl('https://poshmark.com/closet/me?x=1', m)).toBe(false);
    expect(isClosetUrl('https://evil.example/closet/me', m)).toBe(false);
    expect(isClosetUrl('https://poshmark.com/listing/me', m)).toBe(false);
    expect(isClosetUrl('javascript:alert(1)', m)).toBe(false);
  });

  it('next occurrence is today if still ahead, else tomorrow, in local time', () => {
    const now = new Date(2026, 11, 17, 10, 0, 0);
    expect(new Date(nextOccurrence('10:30', now)).getHours()).toBe(10);
    expect(new Date(nextOccurrence('10:30', now)).getDate()).toBe(17);
    expect(new Date(nextOccurrence('09:00', now)).getDate()).toBe(18);
    expect(new Date(nextOccurrence('10:00', now)).getDate()).toBe(18);
  });

  it('arms alarms only for Pro, and a fired alarm marks a pending run and opens the closet', async () => {
    const mock = installChrome();
    const now = () => new Date(2026, 11, 17, 8, 0, 0);
    await chrome.storage.local.set({ cp_schedule: { enabled: true, times: ['09:00', '21:00'], closetUrl: 'https://poshmark.com/closet/me', reverse: true, pendingAt: 0 } });
    expect(await syncScheduleAlarms(now)).toBe(0); // free plan
    await chrome.storage.local.set({ cp_license: { status: 'active', key: 'LTD_X' } });
    expect(await syncScheduleAlarms(now)).toBe(2);
    expect([...mock.alarms.keys()].sort()).toEqual(['cp_schedule_0', 'cp_schedule_1']);
    expect(await onScheduleAlarm('cp_schedule_0', now)).toBe('started');
    const s = /** @type {any} */ (await chrome.storage.local.get('cp_schedule')).cp_schedule;
    expect(s.pendingAt).toBe(now().getTime());
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'https://poshmark.com/closet/me', active: false });
  });

  it('never opens a URL outside the marketplace hosts', async () => {
    installChrome();
    await chrome.storage.local.set({
      cp_license: { status: 'active' },
      cp_schedule: { enabled: true, times: ['09:00'], closetUrl: 'https://evil.example/closet/me', reverse: true, pendingAt: 0 },
    });
    expect(await onScheduleAlarm('cp_schedule_0')).toBe('skipped');
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });
});

describe('hidden tab (ENG-03)', () => {
  it('warns while a run is active in a hidden tab and clears the warning when visible again', async () => {
    const queue = Object.assign(new Emitter(), { running: true, start: vi.fn() });
    const runtime = /** @type {any} */ ({
      bus: new Emitter(),
      queue,
      ready: Promise.resolve(null),
      refreshUsage: vi.fn(async () => ({ plan: 'free' })),
      pageType: () => 'closet',
      setAlert: vi.fn(),
      clearAlert: vi.fn(),
      log: vi.fn(),
      riskAcknowledged: vi.fn(async () => true),
    });
    const el = poshmarkSection(runtime);
    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(runtime.setAlert).toHaveBeenCalledWith(expect.objectContaining({ id: 'hidden', title: 'Tab in the background' }));
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(runtime.clearAlert).toHaveBeenCalledWith('hidden');
    el.dispatchEvent(new Event('cp-destroy'));
  });
});
