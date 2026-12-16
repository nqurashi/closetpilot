// Our harness build against the client's Poshmark mock (closet of 24 lazy tiles, share modal, OTL, CAPTCHA,
// "slow down" limiter). Pacing is 20x faster than real (same code path), so the mock limiter is switched off
// except in the rate-limit test.
import { expect, mockDb, openMock, sb, test } from './harness-fixtures.js';

test.skip(!process.env.CP_HARNESS_DIR, 'Set CP_HARNESS_DIR to the mock harness folder to run this suite');

/**
 * @param {any} context @param {any} sw @param {Record<string, unknown>} faults
 * @returns {Promise<import('@playwright/test').Page>}
 */
async function open(context, sw, faults) {
  const page = await openMock(context, sw, faults);
  await expect(sb(page).getByRole('button', { name: 'Start Self-Share' })).toBeEnabled({ timeout: 15_000 });
  return page;
}

/** @param {import('@playwright/test').Page} page @param {string | RegExp} text */
const status = (page, text) => expect(sb(page).locator('.cp-status')).toContainText(text, { timeout: 150_000 });

test('P1-PM-01 on the mock: all 24 lazy tiles shared in reverse, closet order preserved', async ({ context, serviceWorker }) => {
  const page = await open(context, serviceWorker, {});
  const before = await page.evaluate(() => [...document.querySelectorAll('.tile')].map((t) => t.getAttribute('data-id')));
  expect(before.length).toBeLessThan(24);
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await status(page, 'Self-Share (reverse order): finished. 24 done, 0 skipped.');
  const after = await page.evaluate(() => [...document.querySelectorAll('.tile')].map((t) => t.getAttribute('data-id')));
  expect(after).toHaveLength(24);
  expect(after.slice(0, before.length)).toEqual(before);
});

test('P1-PM-04 on the mock: CAPTCHA after 3 shares pauses, solving resumes', async ({ context, serviceWorker }) => {
  const page = await open(context, serviceWorker, { captchaAfter: 3 });
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await expect(sb(page).getByRole('alert').filter({ hasText: 'CAPTCHA Detected - Solve to Resume' })).toBeVisible({ timeout: 60_000 });
  await page.locator('#mock-solve-btn').click();
  await expect(sb(page).getByRole('alert').filter({ hasText: 'CAPTCHA Detected' })).toBeHidden({ timeout: 10_000 });
  // Solved quickly: the blocked share is retried and sharing goes on.
  await expect.poll(async () => (await mockDb(page)).totalShares, { timeout: 60_000 }).toBeGreaterThan(3);
  await sb(page).getByRole('button', { name: 'Stop' }).click();
  await status(page, 'Stopped by you.');
});

test('PACE-09 on the mock: the strict limiter "slow down" notice trips the 15 minute breaker', async ({ context, serviceWorker }) => {
  const page = await open(context, serviceWorker, { rateMode: 'strict' });
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await expect(sb(page).getByRole('alert').filter({ hasText: 'Rate limit detected' })).toBeVisible({ timeout: 60_000 });
  expect(await serviceWorker.evaluate(() => chrome.alarms.get('cp_circuit_end'))).toBeTruthy();
});

test('P1-PM-06 on the mock: CSV backup has all 24 listings', async ({ context, serviceWorker }) => {
  const page = await open(context, serviceWorker, {});
  const [download] = await Promise.all([page.waitForEvent('download'), sb(page).getByRole('button', { name: 'Export Closet CSV Backup' }).click()]);
  const text = Buffer.concat(await (await download.createReadStream()).toArray()).toString('utf8');
  const lines = text.trimEnd().split('\r\n');
  expect(lines).toHaveLength(25);
  expect(lines[1]).toMatch(/^.+,.+,.+,\d+,,http:\/\/images\.mock:8080\/pm\/\d+\.png,http:\/\/poshmark\.mock:8080\/listing\/pm-\d+$/);
});

test('P1-PM-03 on the mock: OTL sends the $50 listing at $40 with free shipping and never the $12 one', async ({ context, serviceWorker }) => {
  // Pro without a running license Worker: a stored active license (the 24 h re-check is not due).
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ cp_license: { key: 'LTD_VALID_3DEV', status: 'active', plan: 'tier_1', checkedAt: Date.now(), activatedAt: Date.now(), devicesUsed: 1, deviceLimit: 3, notice: '' } }),
  );
  const page = await open(context, serviceWorker, {});
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  await sb(page).getByLabel('Discount %').selectOption('20');
  await sb(page).getByLabel('Min Net Profit (USD)').fill('15');
  await sb(page).getByLabel('Shipping discount').selectOption('free');
  await sb(page).getByRole('button', { name: 'Send Safe Bulk Offers' }).click();
  await status(page, /Offer to Likers: finished\. \d+ done, \d+ skipped\./);
  const offers = (await mockDb(page)).offers;
  expect(offers).toContainEqual(expect.objectContaining({ id: 'pm-001', price: 40, freeShipping: true }));
  expect(offers.some((/** @type {any} */ o) => o.id === 'pm-002')).toBe(false);
  await expect(sb(page).getByRole('log', { name: 'Activity feed' })).toContainText('below your 15.00 floor');
});
