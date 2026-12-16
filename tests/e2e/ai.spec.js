// M4 e2e: BYOK settings, AI optimizer, sold comps and CAPTCHA auto-solve (AI-01..11, PACE-07; QA P1-BYOK-01..03,
// P1-PM-05, QA 4.3 key privacy). Provider and 2Captcha hosts answer from tests/helpers/fake-providers.js.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures.js';
import { TEST_KEYS } from '../helpers/fake-providers.js';
import { E2E_WORKER_ORIGIN } from '../../scripts/lib/paths.mjs';

const LISTING = 'https://poshmark.com/listing/Madewell-Denim-Jacket-5f2b6c7d8e9fa0b1c2d3e4f5';
const EDIT = `${LISTING}/edit`;
const CLOSET = 'https://poshmark.com/closet/qa_closet';

/** @param {import('@playwright/test').Page} page */
const sb = (page) => page.locator('#cp-sidebar-root');
/** @param {import('@playwright/test').Page} page */
const tools = (page) => page.locator('#cp-listing-tools');
/** @param {import('@playwright/test').Page} page */
const fx = (page) => page.evaluate(() => /** @type {any} */ (window).__fx);

/** @param {import('@playwright/test').Worker} sw */
async function ackRisk(sw) {
  await sw.evaluate(() => chrome.storage.local.set({ cp_risk_ack: Date.now() }));
}

/** @param {import('@playwright/test').Page} page @param {string} url */
async function open(page, url) {
  await page.goto(url);
  await expect(sb(page).getByRole('tab', { name: 'AI & Comps' })).toBeVisible();
}

/**
 * Save & Verify a key through the sidebar.
 * @param {import('@playwright/test').Page} page
 * @param {'Google Gemini' | 'OpenAI' | 'Anthropic Claude'} provider
 * @param {string} key
 */
async function saveKey(page, provider, key) {
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sb(page).getByRole('radio', { name: new RegExp(provider) }).check();
  await sb(page).getByLabel(`${provider} API key`).fill(key);
  await sb(page).getByRole('button', { name: 'Save & Verify' }).click();
}

test('AI-01 / AI-02: provider choice with Gemini recommended, key links, masked fields, accessible', async ({ context }) => {
  const page = await context.newPage();
  await open(page, LISTING);
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  const radios = sb(page).getByRole('radiogroup', { name: 'AI provider' }).getByRole('radio');
  await expect(radios).toHaveCount(3);
  await expect(sb(page).getByRole('radio', { name: /Google Gemini/ })).toBeChecked();
  await expect(sb(page).getByText('Recommended: Free API Key Available (No Credit Card Required)')).toBeVisible();
  /** @type {Array<[string, string, string]>} */
  const links = [
    ['Google Gemini', 'Get a free Google Gemini API key', 'https://aistudio.google.com/app/apikey'],
    ['OpenAI', 'Get your OpenAI API key', 'https://platform.openai.com/api-keys'],
    ['Anthropic Claude', 'Get your Anthropic Claude API key', 'https://console.anthropic.com/settings/keys'],
  ];
  for (const [name, text, href] of links) {
    await sb(page).getByRole('radio', { name: new RegExp(name) }).check();
    await expect(sb(page).getByRole('link', { name: text })).toHaveAttribute('href', href);
    await expect(sb(page).getByLabel(`${name} API key`)).toHaveAttribute('type', 'password');
  }
  await expect(sb(page).getByRole('link', { name: 'Get a 2Captcha key' })).toHaveAttribute('href', 'https://2captcha.com/enterpage');
  await expect(sb(page).getByLabel('2Captcha API key')).toHaveAttribute('type', 'password');
  const axe = await new AxeBuilder({ page }).include('#cp-sidebar-root').analyze();
  expect(axe.violations).toEqual([]);
});

test('P1-BYOK-01 / AI-04 / AI-05: Save & Verify shows Verified & Ready and the key never comes back to the page', async ({ context, netLog }) => {
  const page = await context.newPage();
  await open(page, LISTING);
  await saveKey(page, 'OpenAI', TEST_KEYS.openai);
  await expect(sb(page).getByText('Verified & Ready: OpenAI (gpt-4o-mini).')).toBeVisible();
  await expect(sb(page).locator('.cp-pill')).toHaveText('Verified & Ready');
  await expect(sb(page).getByLabel('OpenAI API key')).toHaveValue('');
  // Nothing in the page or the sidebar carries the key, even after a reload.
  await page.reload();
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await expect(sb(page).getByRole('radio', { name: /OpenAI/ })).toBeChecked();
  await expect(sb(page).getByRole('radio', { name: /OpenAI/ }).locator('xpath=..')).toContainText('Verified & Ready');
  const dom = await page.evaluate(() => {
    const host = document.getElementById('cp-sidebar-root');
    const inputs = [...(host?.shadowRoot?.querySelectorAll('input, textarea') ?? [])].map((i) => /** @type {HTMLInputElement} */ (i).value);
    return `${document.documentElement.outerHTML}${host?.shadowRoot?.innerHTML ?? ''}${inputs.join('|')}`;
  });
  expect(dom).not.toContain(TEST_KEYS.openai);
  const withKey = netLog.filter((r) => `${r.url}${JSON.stringify(r.headers)}${r.body}`.includes(TEST_KEYS.openai));
  expect(withKey.length).toBe(1);
  expect(new URL(withKey[0].url).hostname).toBe('api.openai.com');
  expect(JSON.parse(withKey[0].body).max_tokens).toBe(1);
});

test('P1-BYOK-02: a fake or $0 key shows the plain-English error', async ({ context }) => {
  const page = await context.newPage();
  await open(page, LISTING);
  for (const key of [TEST_KEYS.badOpenai, TEST_KEYS.zeroOpenai]) {
    await saveKey(page, 'OpenAI', key);
    await expect(sb(page).getByRole('status').filter({ hasText: 'Invalid API key or insufficient quota/credits' })).toBeVisible();
    await expect(sb(page).locator('.cp-pill')).toHaveText('Not verified');
  }
  await sb(page).getByRole('button', { name: 'Remove key' }).click();
  await expect(sb(page).getByText('OpenAI key removed from this browser.')).toBeVisible();
  await expect(sb(page).getByRole('radio', { name: /OpenAI/ }).locator('xpath=..')).toContainText('No key yet');
});

test('P1-BYOK-03 / AI-06..08 / AI-10: Optimize with AI on the edit page, Apply updates the form state', async ({ context, serviceWorker }) => {
  await ackRisk(serviceWorker);
  const page = await context.newPage();
  await open(page, EDIT);
  await saveKey(page, 'Google Gemini', TEST_KEYS.gemini);
  await expect(sb(page).getByText('Verified & Ready: Google Gemini (gemini-2.5-flash).')).toBeVisible();
  // In-page button above the edit form opens the AI tab and runs.
  const pageBtn = tools(page).getByRole('button', { name: 'Optimize with AI' });
  await expect(pageBtn).toBeVisible();
  await pageBtn.click();
  await expect(sb(page).getByRole('tab', { name: 'AI & Comps' })).toHaveAttribute('aria-selected', 'true');
  await expect(sb(page).getByText('Done with Google Gemini.', { exact: false })).toBeVisible();
  const title = await sb(page).getByLabel('SEO title').inputValue();
  expect(title.length).toBeLessThanOrEqual(80);
  expect(title.startsWith('Madewell Madewell Denim Jacket')).toBe(true);
  await expect(sb(page).locator('#cp-ai-title-count')).toHaveText(`${title.length}/80`);
  const desc = await sb(page).getByLabel('Description').inputValue();
  expect(desc).toContain('\n- Brand: Madewell');
  expect(desc).toContain('Style tags:');
  // The user edits the suggestion, then applies it.
  await sb(page).getByLabel('SEO title').fill('Madewell Denim Jacket Medium Wash Womens M');
  await sb(page).getByRole('button', { name: 'Apply to Listing Form' }).click();
  await expect(sb(page).getByText('Written into the form. Review it, then click Save on Poshmark.')).toBeVisible({ timeout: 20_000 });
  expect((await fx(page)).state).toEqual({ title: 'Madewell Denim Jacket Medium Wash Womens M', description: desc });
  expect((await fx(page)).saved).toBeNull(); // ClosetPilot never clicks Save
  // The user saves (the sidebar covers the fixture's button, so submit the form the way the button does).
  await page.locator('#edit-form').evaluate((f) => /** @type {HTMLFormElement} */ (f).requestSubmit());
  expect((await fx(page)).saved.title).toBe('Madewell Denim Jacket Medium Wash Womens M');
  await sb(page).getByRole('tab', { name: 'Automate' }).click();
  await expect(sb(page).getByRole('log', { name: 'Activity feed' })).toContainText('AI suggested a new title and description (Google Gemini)');
});

test('AI-06 / AI-09: listing page buttons, sold comps open in a background tab, Copy', async ({ context, serviceWorker }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://poshmark.com' });
  await serviceWorker.evaluate(() => {
    const g = /** @type {any} */ (globalThis);
    g.__created = [];
    const orig = chrome.tabs.create.bind(chrome.tabs);
    /** @type {any} */ (chrome.tabs).create = (/** @type {chrome.tabs.CreateProperties} */ o) => {
      g.__created.push(o);
      return orig(o);
    };
  });
  const page = await context.newPage();
  await open(page, LISTING);
  const host = tools(page);
  await expect(host).toBeVisible();
  expect(await page.evaluate(() => document.getElementById('cp-listing-tools')?.previousElementSibling?.getAttribute('data-testid'))).toBe('listing-title');
  await host.getByRole('button', { name: 'Check eBay Sold Comps' }).click();
  await expect(sb(page).getByText('Opened eBay sold listings in a new tab.')).toBeVisible();
  const created = await serviceWorker.evaluate(() => /** @type {any} */ (globalThis).__created);
  expect(created).toHaveLength(1);
  expect(created[0]).toMatchObject({ url: 'https://www.ebay.com/sch/i.html?_nkw=Madewell+Denim+Jacket&LH_Sold=1&LH_Complete=1', active: false });
  // No key yet: Optimize explains and links to the key settings.
  await sb(page).getByRole('button', { name: 'Optimize with AI' }).click();
  await expect(sb(page).getByRole('status').filter({ hasText: 'Add and verify an API key in the BYOK & Key tab first.' })).toBeVisible();
  await sb(page).getByRole('button', { name: 'Add an AI key' }).click();
  await expect(sb(page).locator('#cp-ai-key')).toBeFocused();
  // With a key: optimize on the listing page, Apply needs the edit page, Copy works.
  await saveKey(page, 'Anthropic Claude', TEST_KEYS.anthropic);
  await expect(sb(page).getByText('Verified & Ready: Anthropic Claude (claude-haiku-5-5).')).toBeVisible();
  await sb(page).getByRole('tab', { name: 'AI & Comps' }).click();
  await sb(page).getByRole('button', { name: 'Optimize with AI' }).click();
  await expect(sb(page).getByText('Done with Anthropic Claude.', { exact: false })).toBeVisible();
  await expect(sb(page).getByRole('button', { name: 'Apply to Listing Form' })).toBeDisabled();
  await expect(sb(page).getByText('To apply, open Edit listing on Poshmark. You can also copy the text.')).toBeVisible();
  await sb(page).getByRole('button', { name: 'Copy Title' }).click();
  await expect(sb(page).getByText('Title copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await sb(page).getByLabel('SEO title').inputValue());
});

test('AI-10: off a listing page the AI tab explains what to open', async ({ context }) => {
  const page = await context.newPage();
  await page.goto(CLOSET);
  await sb(page).getByRole('tab', { name: 'AI & Comps' }).click();
  await expect(sb(page).getByText('Open a Poshmark listing or Edit listing page to use these tools.')).toBeVisible();
  await expect(sb(page).getByRole('button', { name: 'Optimize with AI' })).toBeDisabled();
  await expect(sb(page).getByRole('button', { name: 'Check eBay Sold Comps' })).toBeDisabled();
  await expect(page.locator('#cp-listing-tools')).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).include('#cp-sidebar-root').analyze();
  expect(axe.violations).toEqual([]);
});

test('P1-PM-05 / PACE-07 / AI-11: with a 2Captcha key a CAPTCHA is solved and the run resumes by itself', async ({ context, serviceWorker }) => {
  test.setTimeout(120_000);
  await ackRisk(serviceWorker);
  const page = await context.newPage();
  await page.goto(`${CLOSET}?n=5&captchaAfter=2&recaptcha=1`);
  await sb(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sb(page).getByLabel('2Captcha API key').fill(TEST_KEYS.captcha);
  await sb(page).getByRole('button', { name: 'Save & Check Balance' }).click();
  await expect(sb(page).getByText('2Captcha key verified. Balance: $3.46.')).toBeVisible();
  await sb(page).getByRole('tab', { name: 'Automate' }).click();
  await sb(page).getByRole('button', { name: 'Start Self-Share' }).click();
  await expect.poll(async () => (await fx(page)).captchaShown, { timeout: 30_000 }).toBe(1);
  await expect(sb(page).getByRole('alert').filter({ hasText: 'CAPTCHA Detected - Solving with 2Captcha' })).toBeVisible({ timeout: 2000 });
  await expect(sb(page).locator('.cp-status')).toContainText('finished. 5 done', { timeout: 60_000 });
  const state = await fx(page);
  expect(state.captchaToken).toBe('FAKE_TOKEN_7001');
  expect(state.shares).toHaveLength(5);
  await expect(sb(page).getByRole('log', { name: 'Activity feed' })).toContainText('2Captcha returned a solution: submitted to the page');
});

test('QA 4.3 / AI-05: across every BYOK flow, keys reach only their own provider host and never the licensing Worker', async ({ context, serviceWorker, netLog }) => {
  await ackRisk(serviceWorker);
  const page = await context.newPage();
  await open(page, EDIT);
  await saveKey(page, 'OpenAI', TEST_KEYS.openai);
  await expect(sb(page).getByText('Verified & Ready: OpenAI (gpt-4o-mini).')).toBeVisible();
  await saveKey(page, 'Anthropic Claude', TEST_KEYS.anthropic);
  await expect(sb(page).getByText('Verified & Ready: Anthropic Claude (claude-haiku-5-5).')).toBeVisible();
  await saveKey(page, 'Google Gemini', TEST_KEYS.gemini);
  await expect(sb(page).getByText('Verified & Ready: Google Gemini (gemini-2.5-flash).')).toBeVisible();
  await sb(page).getByLabel('2Captcha API key').fill(TEST_KEYS.captcha);
  await sb(page).getByRole('button', { name: 'Save & Check Balance' }).click();
  await expect(sb(page).getByText('2Captcha key verified.', { exact: false })).toBeVisible();
  await sb(page).getByLabel('License key').fill('LTD_VALID_3DEV');
  await sb(page).getByRole('button', { name: 'Activate Lifetime Pro' }).click();
  await expect(sb(page).locator('.cp-badge')).toHaveText('PRO LIFETIME');
  await sb(page).getByRole('tab', { name: 'AI & Comps' }).click();
  await sb(page).getByRole('button', { name: 'Optimize with AI' }).click();
  await expect(sb(page).getByText('Done with Google Gemini.', { exact: false })).toBeVisible();

  /** @type {Record<string, string>} */
  const home = {
    [TEST_KEYS.openai]: 'api.openai.com',
    [TEST_KEYS.anthropic]: 'api.anthropic.com',
    [TEST_KEYS.gemini]: 'generativelanguage.googleapis.com',
    [TEST_KEYS.captcha]: 'api.2captcha.com',
  };
  const workerHost = new URL(E2E_WORKER_ORIGIN).hostname;
  let seen = 0;
  for (const r of netLog) {
    const raw = `${r.url} ${JSON.stringify(r.headers)} ${r.body}`;
    for (const [key, host] of Object.entries(home)) {
      if (!raw.includes(key)) continue;
      seen++;
      expect(new URL(r.url).hostname).toBe(host);
      expect(new URL(r.url).search).not.toContain(key);
    }
  }
  expect(seen).toBe(5); // 3 verifies, 1 balance check, 1 optimize
  expect(netLog.some((r) => new URL(r.url).hostname === workerHost)).toBe(true);
});
