// M2 e2e: free tier out of the box, LTD activation against the real Worker code, device limit self-service,
// deactivate, silent re-check downgrade, no page reload, and no BYOK key ever sent to the Worker.
import { expect, test } from './fixtures.js';

const CLOSET = 'https://poshmark.com/closet/fixture_user';
/** @param {import('@playwright/test').Page} page */
const sb = (page) => page.locator('#cp-sidebar-root');

/** @param {import('@playwright/test').Page} page */
async function openLicense(page) {
  await page.goto(CLOSET);
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await expect(sb(page).getByRole('heading', { name: 'Lifetime Deal License' })).toBeVisible();
}

/** @param {import('@playwright/test').Page} page @param {string} key */
async function activateKey(page, key) {
  await sb(page).getByLabel('License key').fill(key);
  await sb(page).getByRole('button', { name: 'Activate Lifetime Pro' }).click();
}

test('LIC-01, LIC-03, UI-06: a fresh install works at once on the free tier', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await page.goto(CLOSET);
  await expect(sb(page).locator('.cp-stat-row').first()).toHaveText('Free Daily Shares0 / 50');
  await expect(sb(page).locator('.cp-badge')).toHaveText('FREE TIER (50/DAY)');
});

test('P1-LIC-02 + LIC-11 + LIC-12: activation unlocks Pro without a reload and sends no API keys', async ({ context, serviceWorker, licenseCalls }) => {
  await serviceWorker.evaluate(() =>
    chrome.storage.local.set({ cp_byok: { provider: 'gemini', keys: { gemini: 'AIzaE2E_SECRET_GEMINI' } }, cp_2captcha_key: 'E2E_SECRET_2CAPTCHA' }),
  );
  const page = await context.newPage();
  await openLicense(page);
  await page.evaluate(() => {
    /** @type {any} */ (window).__noReload = true;
  });
  await activateKey(page, 'ltd_valid_3dev');
  await expect(sb(page).getByRole('status').filter({ hasText: 'Pro Lifetime unlocked on this browser.' })).toBeVisible();
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  await expect(sb(page).locator('.cp-stat-row').first()).toHaveText('Daily Shares Used0 / 4500');
  await expect(sb(page).getByText('LTD_****3DEV')).toBeVisible();
  await expect(sb(page).getByText('1 of 3')).toBeVisible();
  expect(await page.evaluate(() => /** @type {any} */ (window).__noReload)).toBe(true);

  expect(licenseCalls.map((c) => c.path)).toEqual(['/api/v1/license/activate']);
  expect(Object.keys(JSON.parse(licenseCalls[0].body)).sort()).toEqual(['device_id', 'license_key']);
  expect(JSON.stringify(licenseCalls)).not.toContain('SECRET');
  // The full key never reaches the page DOM.
  expect(await page.content()).not.toContain('LTD_VALID_3DEV');

  // Other tabs update too.
  const other = await context.newPage();
  await other.goto('https://poshmark.ca/closet/fixture_user');
  await expect(sb(other).locator('.cp-badge')).toHaveText('PRO LIFETIME');
});

test('P1-LIC-02: a full key offers self-service device reset with the purchase email', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await openLicense(page);
  await activateKey(page, 'LTD_FULL_3DEV');
  await expect(sb(page).getByRole('status').filter({ hasText: 'All 3 device slots for this license are in use' })).toBeVisible();
  await expect(sb(page).locator('.cp-badge')).toHaveText('FREE TIER (50/DAY)');
  await sb(page).getByLabel('Purchase email').fill('wrong@example.com');
  await sb(page).getByRole('button', { name: 'Reset all devices' }).click();
  await expect(sb(page).getByRole('status').filter({ hasText: 'does not match the purchase email' })).toBeVisible();
  await sb(page).getByLabel('Purchase email').fill('qa@example.com');
  await sb(page).getByRole('button', { name: 'Reset all devices' }).click();
  await expect(sb(page).getByRole('status').filter({ hasText: 'All device slots were cleared' })).toBeVisible();
  await sb(page).getByRole('button', { name: 'Activate Lifetime Pro' }).click();
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
});

test('LIC-08: Reset device slots is reachable from the Free view and from the Pro view (owner QA Dec 18)', async ({ context, serviceWorker: _sw, licenseKV }) => {
  const page = await context.newPage();
  await openLicense(page);
  const reset = sb(page).getByRole('group', { name: 'Reset all devices' });
  const freeLink = sb(page).getByRole('button', { name: 'Lost a device? Reset device slots' });
  await expect(reset).toBeHidden();
  await freeLink.click();
  await expect(reset).toBeVisible();
  await expect(freeLink).toHaveAttribute('aria-expanded', 'true');
  await expect(sb(page).getByLabel('Purchase email')).toBeFocused();
  await freeLink.click();
  await expect(reset).toBeHidden();

  await activateKey(page, 'LTD_VALID_3DEV');
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  const proLink = sb(page).getByRole('button', { name: 'Lost a device? Reset device slots' });
  await expect(proLink).toBeVisible();
  await expect(reset).toBeHidden();
  await proLink.click();
  await expect(reset.getByText('This browser is signed out too')).toBeVisible();
  await sb(page).getByLabel('Purchase email').fill('wrong@example.com');
  await reset.getByRole('button', { name: 'Reset all devices' }).click();
  await expect(sb(page).getByRole('status').filter({ hasText: 'does not match the purchase email' })).toBeVisible();
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  await sb(page).getByLabel('Purchase email').fill('qa@example.com');
  await reset.getByRole('button', { name: 'Reset all devices' }).click();
  await expect(sb(page).getByRole('status').filter({ hasText: 'this browser included' })).toBeVisible();
  await expect(sb(page).locator('.cp-badge')).toHaveText('FREE TIER (50/DAY)');
  expect(licenseKV.read('LTD_VALID_3DEV').activated_devices).toEqual([]);
  await expect(page.locator('html')).not.toContainText('LTD_VALID_3DEV');
  await activateKey(page, 'LTD_VALID_3DEV');
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  await expect(sb(page).getByText('1 of 3')).toBeVisible();
});

test('LIC-08: Deactivate This Device asks first, then frees the slot and returns to Free', async ({ context, serviceWorker: _sw, licenseKV }) => {
  const page = await context.newPage();
  await openLicense(page);
  await activateKey(page, 'LTD_VALID_3DEV');
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  await sb(page).getByRole('button', { name: 'Deactivate This Device' }).click();
  const confirm = sb(page).getByRole('group', { name: 'Confirm deactivation' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  await sb(page).getByRole('button', { name: 'Deactivate This Device' }).click();
  await confirm.getByRole('button', { name: 'Deactivate' }).click();
  await expect(sb(page).locator('.cp-badge')).toHaveText('FREE TIER (50/DAY)');
  await expect(sb(page).getByRole('status').filter({ hasText: 'device slot is free again' })).toBeVisible();
  expect(licenseKV.read('LTD_VALID_3DEV').activated_devices).toEqual([]);
});

test('P1-LIC-03: the silent re-check returns a refunded key to Free limits', async ({ context, serviceWorker, licenseKV }) => {
  const page = await context.newPage();
  await openLicense(page);
  await activateKey(page, 'LTD_VALID_3DEV');
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  const rec = licenseKV.read('LTD_VALID_3DEV');
  licenseKV.map.set('LTD_VALID_3DEV', JSON.stringify({ ...rec, status: 'refunded' }));
  // Fire the 24 h alarm now (unpacked extensions allow short alarms).
  await serviceWorker.evaluate(() => chrome.alarms.create('cp_license_reverify', { when: Date.now() + 50 }));
  await expect(sb(page).locator('.cp-badge')).toHaveText('FREE TIER (50/DAY)', { timeout: 10_000 });
  await expect(sb(page).locator('.cp-stat-row').first()).toHaveText('Free Daily Shares0 / 50');
  await expect(sb(page).getByRole('status').filter({ hasText: 'refunded or suspended' })).toBeVisible();
});

test('LIC-10: the re-check keeps Pro when the license server is unreachable', async ({ context, serviceWorker, licenseKV }) => {
  const page = await context.newPage();
  await openLicense(page);
  await activateKey(page, 'LTD_VALID_3DEV');
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  let attempts = 0;
  await context.route('https://license.closetpilot.test/**', (route) => {
    attempts++;
    return route.abort('internetdisconnected');
  });
  licenseKV.map.delete('LTD_VALID_3DEV');
  await serviceWorker.evaluate(() => chrome.alarms.create('cp_license_reverify', { when: Date.now() + 50 }));
  await expect.poll(() => attempts, { timeout: 10_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const stored = await serviceWorker.evaluate(() => chrome.storage.local.get('cp_license'));
  expect(/** @type {any} */ (stored).cp_license.status).toBe('active');
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
});
