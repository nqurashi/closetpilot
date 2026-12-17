// M3 e2e: Poshmark engine on the synthetic closet app fixture (tests/fixtures/poshmark/closet-app.html).
// The e2e build runs pacing 100x faster (same code path); real-time pacing is covered by unit tests.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures.js';

const APP = 'https://poshmark.com/closet/qa_closet';
/** @param {import('@playwright/test').Page} page */
const sb = (page) => page.locator('#cp-sidebar-root');
/** @param {import('@playwright/test').Page} page */
const fx = (page) => page.evaluate(() => /** @type {any} */ (window).__fx);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** @param {import('@playwright/test').Worker} sw @param {Record<string, unknown>} [extra] */
async function prepare(sw, extra = {}) {
  await sw.evaluate((x) => chrome.storage.local.set({ cp_risk_ack: Date.now(), ...x }), extra);
}

/** @param {import('@playwright/test').Page} page @param {string} [query] */
async function openApp(page, query = '') {
  await page.goto(`${APP}${query}`);
  await expect(sb(page).getByRole('button', { name: 'Start Self-Share' })).toBeEnabled();
}

/** @param {import('@playwright/test').Page} page */
async function goPro(page) {
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sb(page).getByLabel('License key').fill('LTD_VALID_3DEV');
  await sb(page).getByRole('button', { name: 'Activate Lifetime Pro' }).click();
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  await sb(page).getByRole('tab', { name: 'Automate' }).click();
}

/** @param {import('@playwright/test').Page} page @param {string | RegExp} text */
const status = (page, text) => expect(sb(page).locator('.cp-status')).toContainText(text, { timeout: 30_000 });

test('P1-PM-01, PM-01, PM-05: loads every lazy tile, shares bottom first and keeps the closet order', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=14');
  const before = (await fx(page)).order;
  expect(await page.locator('.tile').count()).toBe(6); // only the first chunk is loaded
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await status(page, 'Self-Share (reverse order): finished. 14 done, 0 skipped.');
  const after = await fx(page);
  expect(after.shares).toHaveLength(14);
  expect(after.shares[0].id).toBe(before[13]);
  expect(after.shares[13].id).toBe(before[0]);
  expect(after.shares.every((/** @type {any} */ s) => s.target === 'followers')).toBe(true);
  expect(after.order).toEqual(before);
  await expect(sb(page).locator('.cp-stat-row').first()).toHaveText('Free Daily Shares14 / 50');
  await expect(sb(page).getByRole('log', { name: 'Activity feed' })).toContainText('Shared "Item A Denim Jacket" to followers');
});

test('PM-04: with Reverse Order off the closet is shared top first', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=4');
  const before = (await fx(page)).order;
  await sb(page).getByLabel('Reverse Order (Keep Closet Layout)').uncheck();
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await status(page, 'Self-Share: finished. 4 done');
  const after = await fx(page);
  expect(after.shares.map((/** @type {any} */ s) => s.id)).toEqual(before);
  expect(after.order).toEqual([...before].reverse());
});

test('P1-LIC-01 / LIC-04: the free cap stops before the 51st share and opens the upgrade prompt', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker, { cp_usage: { date: today(), shares: 48 } });
  const page = await context.newPage();
  await openApp(page, '?n=6');
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  const prompt = sb(page).getByRole('alert').filter({ hasText: 'Unlock Unlimited Pro (Lifetime Deal)' });
  await expect(prompt).toBeVisible({ timeout: 30_000 });
  expect((await fx(page)).shares).toHaveLength(2);
  await expect(sb(page).locator('.cp-stat-row').first()).toHaveText('Free Daily Shares50 / 50');
  await prompt.getByRole('button', { name: 'Enter license key' }).click();
  await expect(sb(page).getByLabel('License key')).toBeFocused();
});

test('P1-PM-04 / PACE-06 / PACE-08: a CAPTCHA pauses the run at once and it resumes after solving', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=6&captchaAfter=2');
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await expect.poll(async () => (await fx(page)).captchaShown, { timeout: 30_000 }).toBe(1);
  await expect(sb(page).getByRole('alert').filter({ hasText: 'CAPTCHA Detected - Solve to Resume' })).toBeVisible({ timeout: 500 });
  await page.waitForTimeout(400);
  expect((await fx(page)).shares).toHaveLength(2);
  expect(await serviceWorker.evaluate(async () => (await chrome.tabs.query({ url: 'https://poshmark.com/*' })).length)).toBeGreaterThan(0);
  await page.locator('#fx-solve').click();
  await status(page, 'finished. 6 done');
  expect((await fx(page)).shares).toHaveLength(6);
});

test('P1-PM-03 / PM-06..09: Offer to Likers sends Item A and skips Item B below the floor', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=3');
  await goPro(page);
  await sb(page).getByLabel('Discount %').selectOption('20');
  await sb(page).getByLabel('Min Net Profit (USD)').fill('15');
  await sb(page).getByLabel('Shipping discount').selectOption('free');
  await sb(page).getByRole('button', { name: 'Send Safe Bulk Offers' }).click();
  await status(page, 'Offer to Likers: finished. 1 done, 2 skipped.');
  expect((await fx(page)).offers).toEqual([{ id: 'fx001a1b2c3', price: 40, freeShipping: true }]);
  const feed = sb(page).getByRole('log', { name: 'Activity feed' });
  await expect(feed).toContainText('Offer 40 USD sent on "Item A Denim Jacket" (net 24.05, floor 15.00)');
  await expect(feed).toContainText('Skipped "Item B Silk Scarf" (12 USD): net -1.90 is below your 15.00 floor');
  // Settings are remembered.
  expect(await serviceWorker.evaluate(() => chrome.storage.local.get('cp_otl_settings'))).toEqual({
    cp_otl_settings: { discountPct: 20, minNet: 15, shipping: 'free' },
  });
});

test('PM-06: a listing without likers is skipped, nothing is sent', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=3');
  await goPro(page);
  await sb(page).getByLabel('Min Net Profit (USD)').fill('0');
  await sb(page).getByRole('button', { name: 'Send Safe Bulk Offers' }).click();
  await status(page, 'Offer to Likers: finished. 2 done, 1 skipped.');
  await expect(sb(page).getByRole('log', { name: 'Activity feed' })).toContainText('no likers');
  expect((await fx(page)).offers.map((/** @type {any} */ o) => o.id)).toEqual(['fx001a1b2c3', 'fx002a1b2c3']);
  // The menu opened for the skipped listing was closed again, so it cannot block the next tile.
  await expect(page.locator('.menu')).toHaveCount(0);
});

test('LIC-07: Offer to Likers and Sort Mode ask for Pro on the free plan', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=3');
  await sb(page).getByRole('button', { name: 'Send Safe Bulk Offers (Pro)' }).click();
  await expect(sb(page).getByRole('alert').filter({ hasText: 'Bulk Offer to Likers is part of Lifetime Pro' })).toBeVisible();
  expect((await fx(page)).offers).toHaveLength(0);
});

test('PM-03: party share needs a live party, then shares to it', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=3');
  await sb(page).getByRole('button', { name: 'Share to Posh Party' }).click();
  await expect(sb(page).getByRole('alert').filter({ hasText: 'No live Posh Party' })).toBeVisible({ timeout: 30_000 });

  await openApp(page, '?n=3&party=1');
  await sb(page).getByRole('button', { name: 'Share to Posh Party' }).click();
  await status(page, 'Party Share: finished. 3 done');
  expect((await fx(page)).shares.map((/** @type {any} */ s) => s.target)).toEqual(['party', 'party', 'party']);
});

test('UI-08 / PACE-14: a missing share button pauses with its name, and Stop ends the run', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=3&breakShare=1');
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await expect(sb(page).getByRole('alert').filter({ hasText: 'poshmark.tile.shareButton' })).toBeVisible({ timeout: 30_000 });
  await sb(page).getByRole('button', { name: 'Stop' }).click();
  await status(page, 'Stopped by you.');
  expect((await fx(page)).shares).toHaveLength(0);
});

test('PACE-09: a Poshmark "slow down" notice trips the 15 minute circuit breaker', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=3&slowdown=1');
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await expect(sb(page).getByRole('alert').filter({ hasText: 'Rate limit detected' })).toBeVisible({ timeout: 30_000 });
  expect(await serviceWorker.evaluate(() => chrome.alarms.get('cp_circuit_end'))).toBeTruthy();
  expect((await fx(page)).shares).toHaveLength(0);
});

test('P1-PM-06 / PM-12 / PM-13: CSV backup of every listing, local file, free plan once a day', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=16');
  const [download] = await Promise.all([page.waitForEvent('download'), sb(page).getByRole('button', { name: 'Export Closet CSV Backup' }).click()]);
  expect(download.suggestedFilename()).toBe(`closet-backup-${today()}.csv`);
  const text = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
  const lines = text.replace(String.fromCharCode(0xfeff), '').trimEnd().split('\r\n');
  expect(lines[0]).toBe('Title,Brand,Size,Price,Original Price,Cover Image URL,Listing URL');
  expect(lines).toHaveLength(17);
  expect(lines).toContain(
    'Item A Denim Jacket,Levi’s,M,50,100,https://poshmark.com/img/fx001a1b2c3.png,https://poshmark.com/listing/Item-A-Denim-Jacket-fx001a1b2c3',
  );
  expect(text).toContain('"Fixture Listing 4, ""quoted"" =SUM(1)"');

  await sb(page).getByRole('button', { name: 'Export Closet CSV Backup' }).click();
  await expect(sb(page).getByRole('alert').filter({ hasText: 'Daily CSV backup used' })).toBeVisible({ timeout: 15_000 });
});

test('PM-10 / PM-11: Sort Mode reorders by keyboard and drag, saves, then shares to lock the order', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=5');
  await goPro(page);
  const before = (await fx(page)).order;
  await sb(page).getByRole('button', { name: 'Sort Mode (Visual Closet Sorter)' }).click();
  const dialog = page.locator('#cp-sorter-root').getByRole('dialog', { name: 'Visual Closet Sorter' });
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  const cards = dialog.locator('li.cp-card');
  await expect(cards).toHaveCount(5);
  const axe = await new AxeBuilder({ page }).include('#cp-sorter-root').analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  // Keyboard: first card one place later.
  await cards.nth(0).focus();
  await page.keyboard.press('Alt+ArrowRight');
  await expect(dialog.getByRole('status')).toContainText('to position 2 of 5');
  // Drag: last card to the front.
  await cards.nth(4).dragTo(cards.nth(0));
  const want = [before[4], before[1], before[0], before[2], before[3]];
  /** Tile ids are listing URL slugs ending in the fixture id. @param {string[]} ids */
  const fxIds = (ids) => ids.map((id) => id.slice(-11));
  expect(fxIds(await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-id') ?? '')))).toEqual(want);
  await dialog.getByRole('button', { name: 'Save & Share to Lock Order' }).click();
  await status(page, 'Apply sorted order: finished. 5 done');
  const saved = /** @type {any} */ (await serviceWorker.evaluate(() => chrome.storage.local.get('cp_sort_order')));
  expect(fxIds(saved.cp_sort_order)).toEqual(want);
  expect((await fx(page)).order).toEqual(want);
});

test('PACE-04 / PACE-13: Pro cap setting and a scheduled run that opens the closet and shares', async ({ context, serviceWorker }) => {
  test.setTimeout(120_000);
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=3');
  await goPro(page);
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sb(page).getByLabel('Daily share cap').fill('6001');
  await sb(page).getByRole('button', { name: 'Save daily cap' }).click();
  await expect(sb(page).getByText('Enter a whole number from 1 to 6000.')).toBeVisible();
  await sb(page).getByLabel('Daily share cap').fill('120');
  await sb(page).getByRole('button', { name: 'Save daily cap' }).click();
  await expect(sb(page).locator('.cp-stat-row').first()).toHaveText('Daily Shares Used0 / 120');

  // Schedule on the plain closet URL (no query), then leave the closet so the worker has to open it.
  await page.goto(APP);
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sb(page).getByLabel('Scheduled sharing (every day)').check();
  await sb(page).getByLabel('Start time 1').fill('23:59');
  await sb(page).getByRole('button', { name: 'Save schedule' }).click();
  await expect(sb(page).getByText('Scheduled daily at 23:59.')).toBeVisible();
  await expect.poll(() => serviceWorker.evaluate(() => chrome.alarms.get('cp_schedule_0').then((a) => Boolean(a)))).toBe(true);
  await page.goto('https://example.com/');

  const opened = context.waitForEvent('page');
  await serviceWorker.evaluate(() => chrome.alarms.create('cp_schedule_0', { when: Date.now() + 50 }));
  const run = await opened;
  // The worker opened the saved closet. Its first load is not routed to the fixture (see fixtures.js), so load it
  // again now that Playwright is attached; the pending scheduled run is still waiting for a closet tab.
  const tabUrls = await serviceWorker.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.pendingUrl || t.url));
  expect(tabUrls).toContain(APP);
  await run.goto(APP);
  await expect.poll(async () => (await run.evaluate(() => /** @type {any} */ (window).__fx?.shares?.length ?? 0)), { timeout: 60_000 }).toBe(6);
  const sched = /** @type {any} */ (await serviceWorker.evaluate(() => chrome.storage.local.get('cp_schedule')));
  expect(sched.cp_schedule.pendingAt).toBe(0);
  const alarm = await serviceWorker.evaluate(() => chrome.alarms.get('cp_schedule_0'));
  expect(alarm?.scheduledTime).toBeGreaterThan(Date.now() + 60_000);
});

test('UI-03: hiding and showing the sidebar during a run keeps the run going', async ({ context, serviceWorker }) => {
  await prepare(serviceWorker);
  const page = await context.newPage();
  await openApp(page, '?n=12');
  const toggle = () =>
    serviceWorker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://poshmark.com/*' });
      await chrome.tabs.sendMessage(/** @type {number} */ (tab.id), { type: 'CP_TOGGLE_SIDEBAR', payload: {} });
    });
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await expect.poll(async () => (await fx(page)).shares.length, { timeout: 30_000 }).toBeGreaterThan(1);
  await toggle();
  await expect(sb(page)).toBeHidden();
  const during = (await fx(page)).shares.length;
  await expect.poll(async () => (await fx(page)).shares.length, { timeout: 30_000 }).toBeGreaterThan(during);
  await toggle();
  await status(page, 'Self-Share (reverse order): finished. 12 done, 0 skipped.');
});
