import { afterEach, describe, expect, it, vi } from 'vitest';
import { health, resolveAll, resolveOne, validate } from '../../extension/src/selectors/registry.js';
import { POSHMARK_LIST, pageType } from '../../extension/src/selectors/poshmark.js';
import { CAPTCHA } from '../../extension/src/selectors/common.js';
import { isVisible, waitForSelector } from '../../extension/src/content/lib/dom.js';
import { findVisibleCaptcha, watchCaptcha } from '../../extension/src/content/lib/captcha.js';
import { SelectorMissingError, StoppedError } from '../../extension/src/content/lib/errors.js';

afterEach(() => {
  document.body.replaceChildren();
});

const def = (primary, fallbacks = []) => ({ name: 'test.el', primary, fallbacks, pages: ['closet'], verified: null });

describe('selector registry (ENG-02)', () => {
  it('Poshmark and common selectors are well formed, unique and marked with a verified date or null', () => {
    expect(validate([...POSHMARK_LIST, CAPTCHA])).toEqual([]);
  });

  it('validate catches bad definitions', () => {
    const bad = [def('div'), def('div'), { ...def('[[bad'), name: 'x' }, { ...def('a'), name: 'y', verified: 'yesterday' }];
    const out = validate(/** @type {any} */ (bad)).join('\n');
    expect(out).toMatch(/duplicate/);
    expect(out).toMatch(/invalid CSS/);
    expect(out).toMatch(/verified must be/);
  });

  it('uses the primary first, then fallbacks in order', () => {
    document.body.append(Object.assign(document.createElement('span'), { className: 'b' }));
    expect(resolveOne(def('.a', ['.b']))?.via).toBe(1);
    document.body.append(Object.assign(document.createElement('span'), { className: 'a' }));
    expect(resolveOne(def('.a', ['.b']))?.via).toBe(0);
    expect(resolveAll(def('.zzz', ['span']))).toHaveLength(2);
    expect(resolveOne(def('.zzz'))).toBeNull();
  });

  it('health reports only selectors expected on the page type', () => {
    document.body.append(Object.assign(document.createElement('div'), { className: 'tile' }));
    const out = health(POSHMARK_LIST, 'closet');
    expect(out.find((r) => r.name === 'poshmark.closet.tile')).toMatchObject({ found: true, via: 'fallback 1', verified: null });
    expect(out.some((r) => r.name === 'poshmark.share.toFollowers')).toBe(false);
  });

  it('detects Poshmark page types', () => {
    const t = (p) => pageType(new URL(`https://poshmark.com${p}`));
    expect(t('/closet/jane')).toBe('closet');
    expect(t('/listing/Red-Dress-123')).toBe('listing');
    expect(t('/edit-listing/123')).toBe('edit');
    expect(t('/party/abc')).toBe('party');
    expect(t('/create-listing')).toBe('create');
    expect(t('/feed')).toBe('other');
  });
});

describe('waitForSelector (PACE-11)', () => {
  it('resolves at once when present', async () => {
    document.body.append(Object.assign(document.createElement('p'), { className: 'x' }));
    await expect(waitForSelector(def('.x'))).resolves.toBeInstanceOf(HTMLParagraphElement);
  });

  it('resolves when the element appears later (MutationObserver), including via a fallback', async () => {
    const p = waitForSelector(def('.nope', ['.late']), { timeoutMs: 1000 });
    setTimeout(() => document.body.append(Object.assign(document.createElement('i'), { className: 'late' })), 20);
    await expect(p).resolves.toBeInstanceOf(HTMLElement);
  });

  it('rejects with the selector name on timeout', async () => {
    const err = await waitForSelector(def('.never'), { timeoutMs: 30 }).catch((e) => e);
    expect(err).toBeInstanceOf(SelectorMissingError);
    expect(err.selectorName).toBe('test.el');
  });

  it('stops waiting when aborted', async () => {
    const ctrl = new AbortController();
    const p = waitForSelector(def('.never'), { timeoutMs: 5000, signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toBeInstanceOf(StoppedError);
  });
});

describe('CAPTCHA watcher (PACE-06)', () => {
  it('ignores hidden challenge widgets', () => {
    const el = Object.assign(document.createElement('div'), { id: 'captcha-modal' });
    el.style.display = 'none';
    document.body.append(el);
    expect(isVisible(el)).toBe(false);
    expect(findVisibleCaptcha(CAPTCHA)).toBeNull();
  });

  it('reports a challenge as soon as it is added, and again when it goes away', async () => {
    const fn = vi.fn();
    const stop = watchCaptcha(CAPTCHA, fn);
    const t0 = performance.now();
    const modal = Object.assign(document.createElement('div'), { id: 'captcha-modal' });
    document.body.append(modal);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(fn).toHaveBeenCalledWith(true, modal);
    expect(performance.now() - t0).toBeLessThan(500);
    modal.remove();
    await new Promise((r) => setTimeout(r, 0));
    expect(fn).toHaveBeenLastCalledWith(false, null);
    stop();
  });

  it('notices a recaptcha iframe becoming visible', async () => {
    const fn = vi.fn();
    const f = document.createElement('iframe');
    f.src = 'https://www.google.com/recaptcha/api2/anchor';
    f.style.visibility = 'hidden';
    document.body.append(f);
    const stop = watchCaptcha(CAPTCHA, fn);
    expect(fn).not.toHaveBeenCalled();
    f.style.visibility = 'visible';
    await new Promise((r) => setTimeout(r, 0));
    expect(fn).toHaveBeenCalledWith(true, f);
    stop();
  });
});
