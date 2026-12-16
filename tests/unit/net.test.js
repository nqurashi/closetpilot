import { afterEach, describe, expect, it, vi } from 'vitest';
import { NET_EVENT_TAG, listenNetStatus } from '../../extension/src/content/lib/net-shared.js';

/** @param {any} data @param {any} [source] @param {string} [origin] */
function post(data, source = window, origin = location.origin) {
  window.dispatchEvent(new MessageEvent('message', { data, source, origin }));
}

let off = () => {};
afterEach(() => off());

describe('net status listener (PACE-09, SOURCE_REVIEW S20)', () => {
  it('accepts well-formed 429/403 reports from this window', () => {
    const fn = vi.fn();
    off = listenNetStatus(fn);
    post({ tag: NET_EVENT_TAG, status: 429, host: 'poshmark.com' });
    post({ tag: NET_EVENT_TAG, status: 403, host: 'poshmark.com' });
    expect(fn.mock.calls).toEqual([
      [429, 'poshmark.com'],
      [403, 'poshmark.com'],
    ]);
  });

  it('ignores other statuses, other tags, other windows and other origins', () => {
    const fn = vi.fn();
    off = listenNetStatus(fn);
    post({ tag: NET_EVENT_TAG, status: 500 });
    post({ tag: 'other', status: 429 });
    post({ tag: NET_EVENT_TAG, status: '429' });
    post({ tag: NET_EVENT_TAG, status: 429 }, null);
    post({ tag: NET_EVENT_TAG, status: 429 }, window, 'https://evil.example');
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('MAIN-world monitor', () => {
  it('reports only same-origin 429/403 fetch responses, and never changes the response', async () => {
    const posted = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
    const responses = {
      '/api/a': new Response('x', { status: 429 }),
      '/api/b': new Response('y', { status: 200 }),
      'https://cdn.other.com/z': new Response('z', { status: 403 }),
    };
    vi.stubGlobal('fetch', vi.fn(async (u) => responses[String(u)]));
    await import('../../extension/src/content/net-monitor.js');
    const r = await window.fetch('/api/a');
    expect(r.status).toBe(429);
    await window.fetch('/api/b');
    await window.fetch('https://cdn.other.com/z');
    await new Promise((res) => setTimeout(res, 0));
    expect(posted).toHaveBeenCalledTimes(1);
    expect(posted.mock.calls[0][0]).toEqual({ tag: NET_EVENT_TAG, status: 429, host: location.host });
  });
});
