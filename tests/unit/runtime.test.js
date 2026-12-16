// Runtime integration: content runtime + real service worker handlers over a mocked chrome.runtime.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChrome } from '../helpers/chrome-mock.js';
import { handlers } from '../../extension/src/background/handlers.js';
import { createRuntime } from '../../extension/src/content/lib/runtime.js';
import { POSHMARK_LIST, pageType } from '../../extension/src/selectors/poshmark.js';
import { NET_EVENT_TAG } from '../../extension/src/content/lib/net-shared.js';
import { KEYS } from '../../extension/src/shared/storage-keys.js';
import { MSG } from '../../extension/src/shared/messages.js';

/** @type {ReturnType<typeof installChrome>} */
let mock;
/** @type {ReturnType<typeof createRuntime>} */
let rt;
/** @type {any[]} */
let sent;

beforeEach(async () => {
  mock = installChrome();
  sent = [];
  mock.chrome.runtime.sendMessage.mockImplementation(async (/** @type {any} */ msg) => {
    sent.push(msg);
    try {
      return { ok: true, data: await handlers[msg.type](msg.payload ?? {}, /** @type {any} */ ({ tab: { id: 3 } })) };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });
  rt = createRuntime({ marketplace: 'poshmark', selectors: POSHMARK_LIST, pageType });
  await rt.ready;
});

afterEach(() => {
  rt.destroy();
  document.body.replaceChildren();
});

const until = async (/** @type {() => boolean} */ cond, ms = 3000) => {
  const t = Date.now();
  while (!cond()) {
    if (Date.now() - t > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** @param {number} status */
const postNet = (status) =>
  window.dispatchEvent(new MessageEvent('message', { data: { tag: NET_EVENT_TAG, status, host: 'poshmark.com' }, source: window, origin: location.origin }));

describe('runtime: CAPTCHA during a run (P1-PM-04, PACE-06)', () => {
  it('pauses before the next click, alerts and badges, then resumes by itself when solved', async () => {
    await rt.acknowledgeRisk();
    const btn = document.createElement('button');
    const onClick = vi.fn();
    btn.addEventListener('click', onClick);
    document.body.append(btn);
    const done = rt.queue.start({
      type: 'test',
      label: 'Share',
      items: [btn],
      process: async (el, ctx) => {
        await ctx.wait(30);
        await ctx.click(el);
        return { outcome: 'done' };
      },
    });
    const modal = Object.assign(document.createElement('div'), { id: 'captcha-modal' });
    document.body.append(modal);
    await until(() => rt.queue.state?.status === 'paused');
    expect(rt.queue.state?.message).toBe('CAPTCHA Detected - Solve to Resume');
    expect(rt.alerts().map((a) => a.title)).toContain('CAPTCHA Detected - Solve to Resume');
    await until(() => mock.badges.some((b) => b.text === '!'));
    await new Promise((r) => setTimeout(r, 1600));
    expect(onClick).not.toHaveBeenCalled();
    modal.remove();
    expect(await done).toMatchObject({ status: 'done' });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(rt.alerts()).toEqual([]);
    expect(mock.badges.at(-1)).toEqual({ tabId: 3, text: '' });
  });

  it('shows nothing for a CAPTCHA while idle', async () => {
    document.body.append(Object.assign(document.createElement('div'), { id: 'captcha-modal' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(rt.captchaActive()).toBe(true);
    expect(rt.alerts()).toEqual([]);
    expect(sent.some((m) => m.type === MSG.CAPTCHA_ALERT)).toBe(false);
  });
});

describe('runtime: rate limits (PACE-09)', () => {
  it('a 429 trips the 15 minute breaker even while idle', async () => {
    const seen = vi.fn();
    rt.bus.on('circuit', seen);
    postNet(429);
    await until(() => Boolean(mock.data[KEYS.CIRCUIT]));
    expect(mock.data[KEYS.CIRCUIT]).toMatchObject({ status: 429, host: 'poshmark.com' });
    await until(() => seen.mock.calls.length > 0);
    expect(seen.mock.calls[0][0]).toMatchObject({ status: 429 });
  });

  it('a 403 while idle is ignored', async () => {
    postNet(403);
    await new Promise((r) => setTimeout(r, 30));
    expect(mock.data[KEYS.CIRCUIT]).toBeUndefined();
  });

  it('a 403 during a run halts it', async () => {
    await rt.acknowledgeRisk();
    const done = rt.queue.start({
      type: 'test',
      label: 'Offers',
      items: [1, 2, 3],
      process: async (_i, ctx) => {
        await ctx.wait(5000);
        return { outcome: 'done' };
      },
    });
    await until(() => rt.queue.running);
    postNet(403);
    expect(await done).toMatchObject({ status: 'stopped', reason: 'circuit' });
  });
});
