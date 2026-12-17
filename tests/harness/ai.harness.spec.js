// M4 on the client's mock harness: BYOK Save & Verify against the mock Gemini/OpenAI/Anthropic APIs, Optimize and
// Apply on the mock's React-controlled edit form (the mock rejects text that only changed the DOM) (P1-BYOK-01..03).
// CAPTCHAs are never auto-solved in v1.0: the pause and manual solve are covered in poshmark.harness.spec.js.
import { expect, mockDb, openMock, sb, test } from './harness-fixtures.js';

test.skip(!process.env.CP_HARNESS_DIR, 'Set CP_HARNESS_DIR to the mock harness folder to run this suite');

const EDIT = 'http://poshmark.mock:8080/listing/pm-001/edit';

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} provider
 * @param {string} key
 */
async function saveKey(page, provider, key) {
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sb(page).getByRole('radio', { name: new RegExp(provider) }).check();
  await sb(page).getByLabel(`${provider} API key`).fill(key);
  await sb(page).getByRole('button', { name: 'Save & Verify' }).click();
}

test('P1-BYOK-01/02 on the mock: valid keys verify, bad and $0 keys show the spec error, for every provider', async ({ context, serviceWorker }) => {
  const page = await openMock(context, serviceWorker, {}, EDIT);
  for (const provider of ['Google Gemini', 'OpenAI', 'Anthropic Claude']) {
    await saveKey(page, provider, 'mock-valid-key-0001');
    await expect(sb(page).getByRole('status').filter({ hasText: `Verified & Ready: ${provider}` })).toBeVisible();
    for (const key of ['mock-bad-key-0001', 'mock-zero-key-0001']) {
      await saveKey(page, provider, key);
      await expect(sb(page).getByRole('status').filter({ hasText: 'Invalid API key or insufficient quota/credits' })).toBeVisible();
    }
  }
});

test('P1-BYOK-03 on the mock: Optimize with AI, Apply, and the mock form saves the new title', async ({ context, serviceWorker }) => {
  const page = await openMock(context, serviceWorker, {}, EDIT);
  await saveKey(page, 'OpenAI', 'mock-valid-key-0001');
  await expect(sb(page).getByRole('status').filter({ hasText: 'Verified & Ready: OpenAI' })).toBeVisible();
  await page.locator('#cp-listing-tools').getByRole('button', { name: 'Optimize with AI' }).click();
  await expect(sb(page).getByText('Done with OpenAI.', { exact: false })).toBeVisible();
  const title = await sb(page).getByLabel('SEO title').inputValue();
  expect(title.length).toBeGreaterThan(0);
  expect(title.length).toBeLessThanOrEqual(80);
  await sb(page).getByRole('button', { name: 'Apply to Listing Form' }).click();
  await expect(sb(page).getByText('Written into the form. Review it, then click Save on Poshmark.')).toBeVisible({ timeout: 30_000 });
  // The user saves. The mock refuses the save if only the DOM changed and not the component state.
  await page.locator('#edit-form').evaluate((f) => /** @type {HTMLFormElement} */ (f).requestSubmit());
  await expect(page).toHaveURL(/\/listing\/pm-001$/);
  expect((await mockDb(page)).items['pm-001'].title).toBe(title);
});
