// Shared harness fixtures: Chromium with the harness test build, only the client's *.mock hosts resolve.
import { test as base, chromium, expect } from '@playwright/test';
import { HARNESS_E2E_OUT } from './global-setup.js';

/** @type {import('@playwright/test').TestType<any, any>} */
export const test = /** @type {any} */ (base).extend({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      args: [
        `--disable-extensions-except=${HARNESS_E2E_OUT}`,
        `--load-extension=${HARNESS_E2E_OUT}`,
        // Only the mock hosts resolve (to this machine); every other host fails, so nothing reaches a live site.
        '--host-resolver-rules=MAP poshmark.mock 127.0.0.1, MAP images.mock 127.0.0.1, MAP api.mock 127.0.0.1, MAP * ~NOTFOUND',
      ],
    });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')));
  },
});

export const CLOSET = 'http://poshmark.mock:8080/closet/mockcloset';

/** @param {import('@playwright/test').Page} page */
export const sb = (page) => page.locator('#cp-sidebar-root');
/** @param {import('@playwright/test').Page} page */
export const mockDb = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('pm_db_v1') || '{}'));

/**
 * Open a mock page with a fresh mock database and the given fault settings.
 * @param {any} context @param {any} sw @param {Record<string, unknown>} faults @param {string} [url]
 * @returns {Promise<import('@playwright/test').Page>}
 */
export async function openMock(context, sw, faults, url = CLOSET) {
  await sw.evaluate(() => chrome.storage.local.set({ cp_risk_ack: Date.now() }));
  const page = await context.newPage();
  await page.addInitScript((f) => {
    if (!sessionStorage.getItem('cp-harness-init')) {
      sessionStorage.setItem('cp-harness-init', '1');
      Object.keys(localStorage).forEach((k) => localStorage.removeItem(k));
      localStorage.setItem('mock_faults', JSON.stringify({ rateMode: 'off', captchaAfter: 0, realisticReorder: true, ...f }));
    }
  }, faults);
  await page.goto(url);
  await expect(sb(page).getByRole('tab', { name: 'Automate' })).toBeVisible({ timeout: 15_000 });
  return page;
}

export { expect };
