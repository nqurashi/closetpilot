// BYOK settings, key privacy, 2Captcha and sold comps, service worker side (AI-01..05, AI-09, AI-11, PACE-07).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChrome } from '../helpers/chrome-mock.js';
import { TEST_KEYS, fakeFetch } from '../helpers/fake-providers.js';
import {
  getAiView,
  openComps,
  optimize,
  removeAiKey,
  removeCaptchaKey,
  saveAiKey,
  saveCaptchaKey,
  setProvider,
  solveCaptcha,
} from '../../extension/src/background/byok.js';
import { CaptchaError, getBalance, solveRecaptcha } from '../../extension/src/background/captcha-solver.js';
import { handlers } from '../../extension/src/background/handlers.js';
import { MSG } from '../../extension/src/shared/messages.js';
import { KEYS } from '../../extension/src/shared/storage-keys.js';
import { soldCompsUrl } from '../../extension/src/shared/comps.js';

/** @type {ReturnType<typeof installChrome>} */
let mock;
/** @type {Array<{ url: string, headers: Record<string, string>, body: string }>} */
let calls;

beforeEach(() => {
  mock = installChrome();
  calls = [];
  vi.stubGlobal('fetch', fakeFetch(calls));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Every string anywhere inside a value. */
function strings(/** @type {any} */ v) {
  return JSON.stringify(v);
}

describe('Save & Verify (AI-04, P1-BYOK-01/02)', () => {
  it('stores the key, verifies it and reports Verified & Ready without echoing the key', async () => {
    const r = await saveAiKey('openai', `  ${TEST_KEYS.openai}  `);
    expect(r.ok).toBe(true);
    expect(r.message).toContain('Verified & Ready');
    expect(mock.data[KEYS.BYOK].keys.openai).toBe(TEST_KEYS.openai);
    expect(mock.data[KEYS.BYOK].provider).toBe('openai');
    const p = r.view.providers.find((x) => x.id === 'openai');
    expect(p).toMatchObject({ saved: true, verified: true, error: '' });
    expect(strings(r)).not.toContain(TEST_KEYS.openai);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0].url).hostname).toBe('api.openai.com');
  });

  it('an invalid or $0 key shows the spec message and stays unverified', async () => {
    for (const key of [TEST_KEYS.badOpenai, TEST_KEYS.zeroOpenai]) {
      const r = await saveAiKey('openai', key);
      expect(r.ok).toBe(false);
      expect(r.message).toBe('Invalid API key or insufficient quota/credits');
      expect(r.view.providers.find((x) => x.id === 'openai')).toMatchObject({ saved: true, verified: false, error: 'Invalid API key or insufficient quota/credits' });
    }
  });

  it('rejects junk before any network call', async () => {
    const r = await saveAiKey('openai', 'short');
    expect(r.ok).toBe(false);
    expect(calls).toHaveLength(0);
    const r2 = await saveAiKey('nope', TEST_KEYS.openai);
    expect(r2.ok).toBe(false);
  });

  it('Gemini is the default provider and is marked recommended', async () => {
    const v = await getAiView();
    expect(v.provider).toBe('gemini');
    expect(v.providers.map((p) => p.id)).toEqual(['gemini', 'openai', 'anthropic']);
    expect(v.providers[0].recommended).toContain('Free API Key');
  });

  it('setProvider and removeAiKey', async () => {
    await saveAiKey('anthropic', TEST_KEYS.anthropic);
    expect((await setProvider('gemini')).view.provider).toBe('gemini');
    const r = await removeAiKey('anthropic');
    expect(r.view.providers.find((x) => x.id === 'anthropic')?.saved).toBe(false);
    expect(mock.data[KEYS.BYOK].keys.anthropic).toBeUndefined();
  });
});

describe('optimize (AI-07)', () => {
  it('asks for a key when none is saved', async () => {
    const r = await optimize({ title: 'Jacket', brand: 'X', description: '' });
    expect(r).toMatchObject({ ok: false, reason: 'no_key' });
    expect(calls).toHaveLength(0);
  });

  it('uses the selected provider and returns title and description only', async () => {
    await saveAiKey('gemini', TEST_KEYS.gemini);
    calls.length = 0;
    const r = /** @type {any} */ (await optimize({ title: 'Denim jacket', brand: 'Levis', description: 'Blue', size: 'M', extra: 'ignored' }));
    expect(r.ok).toBe(true);
    expect(r.title?.length).toBeLessThanOrEqual(80);
    expect(r.provider).toBe('Google Gemini');
    expect(strings(r)).not.toContain(TEST_KEYS.gemini);
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0].url).hostname).toBe('generativelanguage.googleapis.com');
    expect(calls[0].url).not.toContain(TEST_KEYS.gemini);
  });

  it('marks the key unverified when the provider rejects it later', async () => {
    await saveAiKey('openai', TEST_KEYS.openai);
    const s = mock.data[KEYS.BYOK];
    s.keys.openai = TEST_KEYS.badOpenai;
    mock.data[KEYS.BYOK] = s;
    const r = await optimize({ title: 'Jacket', brand: '', description: '' });
    expect(r).toMatchObject({ ok: false, reason: 'invalid_key', message: 'Invalid API key or insufficient quota/credits' });
    expect((await getAiView()).providers.find((x) => x.id === 'openai')?.verified).toBe(false);
  });
});

describe('key privacy (AI-05)', () => {
  it('no handler reply ever contains a saved key', async () => {
    await saveAiKey('openai', TEST_KEYS.openai);
    await saveAiKey('anthropic', TEST_KEYS.anthropic);
    await saveCaptchaKey(TEST_KEYS.captcha);
    const sender = /** @type {any} */ ({ tab: { id: 1, index: 0, url: 'https://poshmark.com/listing/x' } });
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const all = Promise.all([
      handlers[MSG.AI_SETTINGS_GET]({}, sender),
      handlers[MSG.AI_PROVIDER_SET]({ provider: 'openai' }, sender),
      handlers[MSG.AI_OPTIMIZE]({ title: 'T', brand: 'B', description: 'D' }, sender),
      handlers[MSG.CAPTCHA_SOLVE]({ sitekey: '6LcABCDEFGHIJKLMNOP' }, sender),
    ]);
    await vi.advanceTimersByTimeAsync(11_000);
    const replies = await all;
    vi.useRealTimers();
    expect(/** @type {any} */ (replies[3]).token).toBe('FAKE_TOKEN_7001');
    for (const r of replies) {
      for (const k of [TEST_KEYS.openai, TEST_KEYS.anthropic, TEST_KEYS.captcha]) expect(strings(r)).not.toContain(k);
    }
  });

  it('each key goes only to its own provider host', async () => {
    await saveAiKey('openai', TEST_KEYS.openai);
    await saveAiKey('anthropic', TEST_KEYS.anthropic);
    await saveAiKey('gemini', TEST_KEYS.gemini);
    await optimize({ title: 'T', brand: 'B', description: 'D' });
    await saveCaptchaKey(TEST_KEYS.captcha);
    /** @type {Record<string, string>} */
    const home = {
      [TEST_KEYS.openai]: 'api.openai.com',
      [TEST_KEYS.anthropic]: 'api.anthropic.com',
      [TEST_KEYS.gemini]: 'generativelanguage.googleapis.com',
      [TEST_KEYS.captcha]: 'api.2captcha.com',
    };
    for (const c of calls) {
      const raw = `${c.url} ${JSON.stringify(c.headers)} ${c.body}`;
      for (const [key, host] of Object.entries(home)) {
        if (raw.includes(key)) expect(new URL(c.url).hostname).toBe(host);
      }
    }
  });
});

describe('2Captcha (AI-11, PACE-07)', () => {
  it('saves the key and reports the balance', async () => {
    const r = await saveCaptchaKey(TEST_KEYS.captcha);
    expect(r).toMatchObject({ ok: true, message: '2Captcha key verified. Balance: $3.46.' });
    expect(r.view.captcha).toMatchObject({ saved: true, verified: true, balance: 3.4567 });
    expect(strings(r)).not.toContain(TEST_KEYS.captcha);
  });

  it('bad key and zero balance give clear errors', async () => {
    expect((await saveCaptchaKey(TEST_KEYS.badCaptcha)).message).toBe('Invalid 2Captcha key or zero balance');
    const z = await saveCaptchaKey(TEST_KEYS.zeroCaptcha);
    expect(z.ok).toBe(false);
    expect(z.message).toContain('$0.00');
    expect((await saveCaptchaKey('not a key')).ok).toBe(false);
  });

  it('removeCaptchaKey clears key and status', async () => {
    await saveCaptchaKey(TEST_KEYS.captcha);
    const r = await removeCaptchaKey();
    expect(r.view.captcha.saved).toBe(false);
    expect(mock.data[KEYS.CAPTCHA_KEY]).toBeUndefined();
    expect(mock.data[KEYS.CAPTCHA_STATUS]).toBeUndefined();
  });

  it('solves for the sender tab URL, never a URL from the page', async () => {
    await saveCaptchaKey(TEST_KEYS.captcha);
    calls.length = 0;
    const r = await solveCaptcha(
      { sitekey: '6LcABCDEFGHIJKLMNOP', pageUrl: 'https://evil.example/' },
      /** @type {any} */ ({ tab: { url: 'https://poshmark.com/closet/me' } }),
      { sleep: async () => {} },
    );
    expect(r).toMatchObject({ ok: true, token: 'FAKE_TOKEN_7001' });
    const task = JSON.parse(calls[0].body).task;
    expect(task).toEqual({ type: 'RecaptchaV2TaskProxyless', websiteURL: 'https://poshmark.com/closet/me', websiteKey: '6LcABCDEFGHIJKLMNOP' });
  });

  it('no key: tells the page to fall back to the user', async () => {
    const r = await solveCaptcha({ sitekey: '6LcABCDEFGHIJKLMNOP' }, /** @type {any} */ ({ tab: { url: 'https://poshmark.com/' } }));
    expect(r).toMatchObject({ ok: false, reason: 'no_key' });
  });

  it('polls until ready, then returns the token', async () => {
    let polls = 0;
    const f = /** @type {any} */ (
      async (/** @type {string} */ url) => {
        if (url.endsWith('/createTask')) return new Response(JSON.stringify({ errorId: 0, taskId: 5 }));
        polls++;
        return new Response(JSON.stringify(polls < 3 ? { errorId: 0, status: 'processing' } : { errorId: 0, status: 'ready', solution: { gRecaptchaResponse: 'TOK' } }));
      }
    );
    /** @type {number[]} */
    const waits = [];
    const token = await solveRecaptcha({ key: TEST_KEYS.captcha, sitekey: 'SITEKEY_123', pageUrl: 'https://poshmark.com/', fetchImpl: f, sleep: async (ms) => void waits.push(ms) });
    expect(token).toBe('TOK');
    expect(polls).toBe(3);
    expect(waits).toEqual([10000, 5000, 5000]);
  });

  it('times out after the limit and maps unsolvable', async () => {
    let t = 0;
    const processing = /** @type {any} */ (
      async (/** @type {string} */ url) => new Response(JSON.stringify(url.endsWith('/createTask') ? { errorId: 0, taskId: 5 } : { errorId: 0, status: 'processing' }))
    );
    await expect(
      solveRecaptcha({ key: TEST_KEYS.captcha, sitekey: 'SITEKEY_123', pageUrl: 'https://poshmark.com/', fetchImpl: processing, sleep: async (ms) => void (t += ms), now: () => t }),
    ).rejects.toMatchObject({ reason: 'timeout' });
    const unsolvable = /** @type {any} */ (
      async (/** @type {string} */ url) =>
        new Response(JSON.stringify(url.endsWith('/createTask') ? { errorId: 0, taskId: 5 } : { errorId: 12, errorCode: 'ERROR_CAPTCHA_UNSOLVABLE' }))
    );
    await expect(solveRecaptcha({ key: TEST_KEYS.captcha, sitekey: 'SITEKEY_123', pageUrl: 'https://poshmark.com/', fetchImpl: unsolvable, sleep: async () => {} })).rejects.toBeInstanceOf(CaptchaError);
    await expect(solveRecaptcha({ key: TEST_KEYS.captcha, sitekey: 'x', pageUrl: 'https://poshmark.com/' })).rejects.toMatchObject({ reason: 'bad_input' });
  });

  it('getBalance network failure', async () => {
    const down = /** @type {any} */ (async () => {
      throw new TypeError('offline');
    });
    await expect(getBalance(TEST_KEYS.captcha, { fetchImpl: down })).rejects.toMatchObject({ reason: 'network' });
  });
});

describe('eBay sold comps (AI-09)', () => {
  it('builds the sold + completed search URL', () => {
    expect(soldCompsUrl('  Madewell  Denim\nJacket M ')).toBe('https://www.ebay.com/sch/i.html?_nkw=Madewell+Denim+Jacket+M&LH_Sold=1&LH_Complete=1');
    expect(soldCompsUrl('   ')).toBe('');
    const u = new URL(soldCompsUrl('A & B #1 / 50% off'));
    expect(u.searchParams.get('_nkw')).toBe('A & B #1 / 50% off');
  });

  it('opens it in a background tab next to the listing', async () => {
    const r = await openComps({ title: 'Levis 501' }, /** @type {any} */ ({ tab: { id: 4, index: 2 } }));
    expect(r.ok).toBe(true);
    expect(mock.chrome.tabs.create).toHaveBeenCalledWith({
      url: 'https://www.ebay.com/sch/i.html?_nkw=Levis+501&LH_Sold=1&LH_Complete=1',
      active: false,
      index: 3,
      openerTabId: 4,
    });
    expect((await openComps({ title: '' })).ok).toBe(false);
  });
});
