// M0 smoke: the unpacked build loads, the service worker answers, the sidebar mounts on a Poshmark page.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { E2E_OUT as EXT_OUT } from '../../scripts/lib/paths.mjs';
import { expect, test } from './fixtures.js';

const manifest = JSON.parse(readFileSync(path.join(EXT_OUT, 'manifest.json'), 'utf8'));

test('service worker starts with the built manifest', async ({ serviceWorker }) => {
  const version = await serviceWorker.evaluate(() => chrome.runtime.getManifest().version);
  expect(version).toBe(manifest.version);
});

test('service worker answers a message from an extension page', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/manifest.json`);
  const reply = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'CP_PING', payload: {} }));
  expect(reply).toEqual({ ok: true, data: { pong: true, version: manifest.version } });
  const unknown = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'NOPE' }));
  expect(unknown).toEqual({ ok: false, error: 'unknown_message' });
});

for (const host of ['poshmark.com', 'poshmark.ca']) {
  test(`sidebar mounts once in a Shadow DOM on ${host}`, async ({ context, serviceWorker: _sw }) => {
    const page = await context.newPage();
    await page.goto(`https://${host}/closet/fixture_user`);
    const root = page.locator('#cp-sidebar-root');
    await expect(root).toHaveCount(1);
    await expect(root.getByRole('heading', { name: 'ClosetPilot' })).toBeVisible();
    const hasShadow = await root.evaluate((el) => el.shadowRoot !== null);
    expect(hasShadow).toBe(true);
  });
}

test('sidebar is not injected on unsupported hosts', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await page.goto('https://example.com/');
  await expect(page.getByText('Not a marketplace.')).toBeVisible();
  await expect(page.locator('#cp-sidebar-root')).toHaveCount(0);
});

test('Poshmark Australia (closed) is no longer a supported host', async ({ context, serviceWorker: _sw }) => {
  const page = await context.newPage();
  await page.goto('https://poshmark.com.au/closet/fixture_user');
  await expect(page.locator('body')).not.toBeEmpty();
  await page.waitForTimeout(1500);
  await expect(page.locator('#cp-sidebar-root')).toHaveCount(0);
});
