// M1 e2e: sidebar injection, isolation, SPA persistence, toggle, a11y, rate-limit banner, SW wake.
import AxeBuilder from '@axe-core/playwright';
import { VERSION } from '../../extension/manifest.config.js';
import { expect, test } from './fixtures.js';

const CLOSET = 'https://poshmark.com/closet/fixture_user';

/** @param {import('@playwright/test').Page} page */
const sidebar = (page) => page.locator('#cp-sidebar-root');

/** @param {import('@playwright/test').Page} page */
async function openCloset(page) {
  await page.goto(CLOSET);
  await expect(sidebar(page).getByRole('heading', { name: 'ClosetPilot' })).toBeVisible();
}

test('P1-UI-01: docks on the right, and host and sidebar styles do not bleed either way', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await openCloset(page);

  const box = await sidebar(page).boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(/** @type {any} */ (box).x + /** @type {any} */ (box).width)).toBe(1280 - 16);
  expect(Math.round(/** @type {any} */ (box).y)).toBe(72);
  expect(Math.round(/** @type {any} */ (box).width)).toBe(310);

  // Hostile page rules (* red 30px Georgia, button lime, .cp-btn hidden) do not reach inside.
  const inside = await sidebar(page).locator('.cp-title').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { color: cs.color, size: cs.fontSize, family: cs.fontFamily };
  });
  expect(inside.color).toBe('rgb(255, 255, 255)');
  expect(inside.size).toBe('14px');
  expect(inside.family).not.toContain('Georgia');
  await expect(sidebar(page).getByRole('tab', { name: 'Automate' })).toBeVisible();

  // Our styles do not reach the page: page text keeps its own rules, no cp- classes on page elements.
  const pageText = await page.locator('.fixture-text').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { color: cs.color, size: cs.fontSize, spacing: cs.letterSpacing };
  });
  expect(pageText).toEqual({ color: 'rgb(255, 0, 0)', size: '30px', spacing: '3px' });
  const leaked = await page.evaluate(() => [...document.querySelectorAll('[class*="cp-"]')].filter((e) => e.id !== 'cp-sidebar-root').length);
  expect(leaked).toBe(0);
});

test('P1-UI-02: stays mounted once and responsive across SPA navigation and Back', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await openCloset(page);
  await page.click('#spa-link');
  await expect(page).toHaveURL(/\/listing\//);
  await expect(page.getByText('SPA listing view')).toBeVisible();
  await expect(sidebar(page)).toHaveCount(1);
  await sidebar(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await expect(sidebar(page).getByRole('tab', { name: 'BYOK & Key' })).toHaveAttribute('aria-selected', 'true');

  await page.goBack();
  await expect(page).toHaveURL(/\/closet\//);
  await expect(sidebar(page)).toHaveCount(1);
  await expect(sidebar(page).getByRole('heading', { name: 'ClosetPilot' })).toBeVisible();

  await page.click('#full-link');
  await expect(page.locator('#back-to-closet')).toBeVisible();
  await page.goBack();
  await expect(sidebar(page)).toHaveCount(1);
});

test('UI-05: tabs work by mouse and keyboard, minimize collapses and restores', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await openCloset(page);
  const sb = sidebar(page);
  await sb.getByRole('tab', { name: 'Automate' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(sb.getByRole('tab', { name: 'AI & Comps' })).toBeFocused();
  await expect(sb.getByRole('tab', { name: 'AI & Comps' })).toHaveAttribute('aria-selected', 'true');
  await expect(sb.getByRole('tabpanel')).toContainText('rewrite the title and description');

  await sb.getByRole('button', { name: 'Minimize ClosetPilot' }).click();
  await expect(sb.getByRole('tablist')).toBeHidden();
  await sb.getByRole('button', { name: 'Expand ClosetPilot' }).click();
  await expect(sb.getByRole('tablist')).toBeVisible();
});

test('UI-03: the toolbar toggle hides and shows the sidebar', async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await openCloset(page);
  const toggle = () =>
    serviceWorker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://poshmark.com/*' });
      await chrome.tabs.sendMessage(/** @type {number} */ (tab.id), { type: 'CP_TOGGLE_SIDEBAR', payload: {} });
    });
  await toggle();
  await expect(sidebar(page)).toBeHidden();
  await toggle();
  await expect(sidebar(page).getByRole('heading', { name: 'ClosetPilot' })).toBeVisible();
});

test('UI-12: the sidebar has no axe accessibility violations', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await openCloset(page);
  for (const tab of ['Automate', 'AI & Comps', 'BYOK & Key']) {
    await sidebar(page).getByRole('tab', { name: tab }).click();
    const results = await new AxeBuilder({ page }).include('#cp-sidebar-root').analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`), tab).toEqual([]);
  }
});

test('safety notice: shown first, accepted once, remembered after reload', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await openCloset(page);
  const notice = sidebar(page).getByRole('region', { name: 'Safety notice' });
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'I understand, continue' }).click();
  await expect(notice).toBeHidden();
  await expect(sidebar(page).getByRole('log', { name: 'Activity feed' })).toContainText('Safety notice accepted');
  await page.reload();
  await expect(sidebar(page).getByRole('heading', { name: 'ClosetPilot' })).toBeVisible();
  await expect(sidebar(page).getByRole('region', { name: 'Safety notice' })).toBeHidden();
});

test('UI-09 / PACE-09: a 429 from the marketplace shows the red banner with a 15 minute countdown', async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await openCloset(page);
  await page.evaluate(() => fetch('/__status/403'));
  await page.waitForTimeout(300);
  await expect(sidebar(page).locator('.cp-banner')).toBeHidden();

  await page.evaluate(() => fetch('/__status/429'));
  const banner = sidebar(page).getByRole('alert').filter({ hasText: 'Rate limit detected' });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/HTTP 429\). Automation halted for safety\. Cooldown: 1[45]:\d\d/);
  expect(await serviceWorker.evaluate(() => chrome.action.getBadgeText({}))).toBe('WAIT');
  const alarm = await serviceWorker.evaluate(() => chrome.alarms.get('cp_circuit_end'));
  expect(alarm).toBeTruthy();

  // Another tab sees the same cooldown (state lives in the service worker storage).
  const other = await context.newPage();
  await other.goto('https://poshmark.ca/closet/fixture_user');
  await expect(sidebar(other).getByRole('alert').filter({ hasText: 'Rate limit detected' })).toBeVisible();
});

test('ENG-02: diagnostics checks page elements on the closet page', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await openCloset(page);
  await sidebar(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sidebar(page).getByRole('button', { name: 'Check page elements' }).click();
  await expect(sidebar(page).getByRole('status').filter({ hasText: 'Page type "closet"' })).toContainText('8 of 8 elements found');
  await expect(sidebar(page).getByRole('list', { name: 'Selector check results' })).toContainText('poshmark.closet.tile');
});

test('ENG-02: Copy report puts a plain-text report on the clipboard with element names and structure only', async ({ context, serviceWorker: _sw }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(CLOSET).origin });
  const page = await context.newPage();
  await openCloset(page);
  await sidebar(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sidebar(page).getByRole('button', { name: 'Copy report' }).click();
  await expect(sidebar(page).getByRole('status').filter({ hasText: 'Page type "closet"' })).toContainText('Report copied');
  const report = await sidebar(page).getByRole('textbox', { name: 'Diagnostics report' }).inputValue();
  expect(report).toContain('ClosetPilot diagnostics report');
  expect(report).toContain(`Version: ${VERSION}`);
  expect(report).toContain('Elements found: 8 of 8');
  expect(report).toContain('- poshmark.closet.tile: found (primary), unverified');
  expect(report).toMatch(/data-et-name: .*listing/);
  // Listing text from the page never goes into the report.
  expect(report).not.toContain('Fixture Denim Jacket');
  expect(report).not.toContain('?');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(report);
});

test('ARCH-12 / P1-UI-03: the service worker answers after being stopped', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/manifest.json`);
  const cdp = await context.newCDPSession(page);
  const { targetInfos } = await cdp.send('Target.getTargets');
  const sw = targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${extensionId}/`));
  expect(sw).toBeTruthy();
  await cdp.send('Target.closeTarget', { targetId: /** @type {any} */ (sw).targetId });
  await expect
    .poll(async () => (await cdp.send('Target.getTargets')).targetInfos.some((t) => t.targetId === /** @type {any} */ (sw).targetId))
    .toBe(false);
  const reply = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'CP_PING', payload: {} }));
  expect(reply).toMatchObject({ ok: true, data: { pong: true } });
});

test('ARCH-01: the extension only talks to marketplace fixture hosts during normal use', async ({ context, serviceWorker: _sw }) => {
  /** @type {string[]} */
  const hosts = [];
  context.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol.startsWith('http')) hosts.push(u.hostname);
  });
  const page = await context.newPage();
  await openCloset(page);
  await sidebar(page).getByRole('tab', { name: 'BYOK & Key' }).click();
  await sidebar(page).getByRole('button', { name: 'Check page elements' }).click();
  await page.reload();
  await expect(sidebar(page)).toHaveCount(1);
  expect([...new Set(hosts)]).toEqual(['poshmark.com']);
});
