// BYOK settings, key privacy and sold comps, service worker side (AI-01..05, AI-09).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChrome } from '../helpers/chrome-mock.js';
import { TEST_KEYS, fakeFetch } from '../helpers/fake-providers.js';
import {
  getAiView,
  openComps,
  optimize,
  removeAiKey,
  saveAiKey,
  setProvider,
} from '../../extension/src/background/byok.js';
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
    const sender = /** @type {any} */ ({ tab: { id: 1, index: 0, url: 'https://poshmark.com/listing/x' } });
    const replies = await Promise.all([
      handlers[MSG.AI_SETTINGS_GET]({}, sender),
      handlers[MSG.AI_PROVIDER_SET]({ provider: 'openai' }, sender),
      handlers[MSG.AI_OPTIMIZE]({ title: 'T', brand: 'B', description: 'D' }, sender),
    ]);
    for (const r of replies) {
      for (const k of [TEST_KEYS.openai, TEST_KEYS.anthropic]) expect(strings(r)).not.toContain(k);
    }
  });

  it('each key goes only to its own provider host', async () => {
    await saveAiKey('openai', TEST_KEYS.openai);
    await saveAiKey('anthropic', TEST_KEYS.anthropic);
    await saveAiKey('gemini', TEST_KEYS.gemini);
    await optimize({ title: 'T', brand: 'B', description: 'D' });
    /** @type {Record<string, string>} */
    const home = {
      [TEST_KEYS.openai]: 'api.openai.com',
      [TEST_KEYS.anthropic]: 'api.anthropic.com',
      [TEST_KEYS.gemini]: 'generativelanguage.googleapis.com',
    };
    for (const c of calls) {
      const raw = `${c.url} ${JSON.stringify(c.headers)} ${c.body}`;
      for (const [key, host] of Object.entries(home)) {
        if (raw.includes(key)) expect(new URL(c.url).hostname).toBe(host);
      }
    }
  });
});

describe('no CAPTCHA solving in v1.0 (store policy)', () => {
  it('the service worker has no CAPTCHA key or solve handlers and the AI view has no CAPTCHA section', async () => {
    const names = Object.values(MSG).filter((m) => /CAPTCHA/.test(m));
    expect(names).toEqual([MSG.CAPTCHA_ALERT]);
    expect(Object.keys(handlers).filter((m) => /CAPTCHA/.test(m))).toEqual([MSG.CAPTCHA_ALERT]);
    expect(Object.keys(await getAiView())).toEqual(['provider', 'providers']);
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
