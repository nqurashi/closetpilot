// Playwright fixtures: Chromium with the unpacked extension, marketplace hosts served from local fixture pages.
// Network is closed: any request that is not a fixture route is aborted, so tests never touch live sites.
import { test as base, chromium, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { E2E_OUT as EXT_OUT, E2E_WORKER_ORIGIN, ROOT } from '../../scripts/lib/paths.mjs';
import worker from '../../worker/src/index.js';
import { MemoryKV } from '../../worker/test/memory-kv.js';
import { QA_RECORDS } from '../../worker/scripts/seed.mjs';
import { fakeProviderResponse } from '../helpers/fake-providers.js';

const LICENSE_HOST = new URL(E2E_WORKER_ORIGIN).hostname;

const FIXTURES = path.join(ROOT, 'tests/fixtures');

/** Marketplace host to fixture folder. Paths map to `<folder>/<route name>.html` via ROUTES. */
const HOSTS = {
  'poshmark.com': 'poshmark',
  'poshmark.ca': 'poshmark',
  'poshmark.com.au': 'poshmark',
  'example.com': 'other',
};

/**
 * URL path pattern to fixture file name, per fixture folder.
 * @type {Record<string, Array<[RegExp, string]>>}
 */
const ROUTES = {
  poshmark: [
    [/^\/closet\/qa_closet\/?$/, 'closet-app.html'],
    [/^\/closet\/[^/]+/, 'closet.html'],
    [/^\/listing\/[^/]+\/edit\/?$/, 'edit.html'],
    [/^\/listing\//, 'listing.html'],
  ],
  other: [[/.*/, 'page.html']],
};

/** @param {URL} url @returns {string | null} absolute fixture path */
export function fixtureFor(url) {
  const folder = HOSTS[/** @type {keyof typeof HOSTS} */ (url.hostname)];
  if (!folder) return null;
  for (const [re, file] of ROUTES[folder]) {
    if (re.test(url.pathname)) return path.join(FIXTURES, folder, file);
  }
  return null;
}

/**
 * @type {import('@playwright/test').TestType<
 *   import('@playwright/test').PlaywrightTestArgs & import('@playwright/test').PlaywrightTestOptions & {
 *     context: import('@playwright/test').BrowserContext,
 *     serviceWorker: import('@playwright/test').Worker,
 *     extensionId: string,
 *     licenseKV: MemoryKV,
 *     licenseCalls: Array<{ path: string, body: string }>,
 *     netLog: Array<{ url: string, headers: Record<string, string>, body: string }>,
 *   },
 *   import('@playwright/test').PlaywrightWorkerArgs & import('@playwright/test').PlaywrightWorkerOptions
 * >}
 */
export const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  licenseKV: async ({}, use) => {
    const kv = new MemoryKV();
    for (const r of QA_RECORDS) kv.map.set(r.license_key, JSON.stringify(r));
    await use(kv);
  },
  // eslint-disable-next-line no-empty-pattern
  licenseCalls: async ({}, use) => {
    await use([]);
  },
  /** Every request the browser (pages and service worker) made, with headers and body (key-privacy checks). */
  // eslint-disable-next-line no-empty-pattern
  netLog: async ({}, use) => {
    await use([]);
  },
  context: async ({ licenseKV, licenseCalls, netLog }, use) => {
    if (!existsSync(path.join(EXT_OUT, 'manifest.json'))) throw new Error('Build missing: run pnpm build');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [
        `--disable-extensions-except=${EXT_OUT}`,
        `--load-extension=${EXT_OUT}`,
        // Safety net: tabs the extension opens itself (chrome.tabs.create) are not intercepted by context.route
        // until Playwright attaches, so DNS fails for every host. Nothing can reach a live site from e2e.
        '--host-resolver-rules=MAP * ~NOTFOUND',
      ],
    });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const headers = await route.request().allHeaders();
      const postData = route.request().postData() ?? '';
      netLog.push({ url: url.href, headers, body: postData });
      // AI providers and 2Captcha: fake answers with the real response shapes (tests/helpers/fake-providers.js).
      const fake = fakeProviderResponse({ url: url.href, headers, body: postData });
      if (fake) {
        await route.fulfill({
          status: fake.status,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify(fake.body),
        });
        return;
      }
      // The licensing Worker host is served by the real Worker code with the QA keys (in-memory KV).
      if (url.hostname === LICENSE_HOST) {
        const req = route.request();
        const body = req.postData() ?? undefined;
        licenseCalls.push({ path: url.pathname, body: body ?? '' });
        const res = await worker.fetch(
          new Request(url, { method: req.method(), headers: await req.allHeaders(), body: req.method() === 'GET' ? undefined : body }),
          { LICENSE_KV: licenseKV, STRIPE_WEBHOOK_SECRET: 'e2e' },
        );
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
        return;
      }
      // `/__status/<code>` on a marketplace host answers with that status (rate-limit tests).
      const status = /^\/__status\/(\d{3})$/.exec(url.pathname);
      if (status && url.hostname in HOSTS) {
        await route.fulfill({ status: Number(status[1]), contentType: 'application/json', body: '{}' });
        return;
      }
      if (url.hostname in HOSTS && url.pathname.startsWith('/img/')) {
        await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' });
        return;
      }
      const file = fixtureFor(url);
      if (file && existsSync(file)) {
        await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: readFileSync(file, 'utf8') });
      } else {
        await route.abort('blockedbyclient');
      }
    });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(sw);
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).host);
  },
});

export { expect };
