// Playwright fixtures: Chromium with the unpacked extension, marketplace hosts served from local fixture pages.
// Network is closed: any request that is not a fixture route is aborted, so tests never touch live sites.
import { test as base, chromium, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { EXT_OUT, ROOT } from '../../scripts/lib/paths.mjs';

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
    [/^\/closet\/[^/]+/, 'closet.html'],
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
 *   },
 *   import('@playwright/test').PlaywrightWorkerArgs & import('@playwright/test').PlaywrightWorkerOptions
 * >}
 */
export const test = base.extend({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    if (!existsSync(path.join(EXT_OUT, 'manifest.json'))) throw new Error('Build missing: run pnpm build');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [`--disable-extensions-except=${EXT_OUT}`, `--load-extension=${EXT_OUT}`],
    });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      // `/__status/<code>` on a marketplace host answers with that status (rate-limit tests).
      const status = /^\/__status\/(\d{3})$/.exec(url.pathname);
      if (status && url.hostname in HOSTS) {
        await route.fulfill({ status: Number(status[1]), contentType: 'application/json', body: '{}' });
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
