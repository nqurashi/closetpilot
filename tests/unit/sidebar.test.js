import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChrome } from '../helpers/chrome-mock.js';
import { Emitter } from '../../extension/src/content/lib/emitter.js';
import { ROOT_ID, mountSidebar } from '../../extension/src/content/sidebar/app.js';
import { KEYS } from '../../extension/src/shared/storage-keys.js';

/** Fake runtime with the surface the sidebar uses. */
function fakeRuntime(over = {}) {
  const bus = new Emitter();
  const queue = Object.assign(new Emitter(), {
    stop: vi.fn(),
    resume: vi.fn(),
    lastState: null,
  });
  let acked = false;
  return {
    bus,
    queue,
    ready: Promise.resolve(null),
    activity: { list: vi.fn(async () => []), clear: vi.fn(async () => {}) },
    log: vi.fn(),
    alerts: () => [],
    clearAlert: vi.fn((_id) => bus.emit('alerts', [])),
    refreshUsage: vi.fn(async () => ({ date: '2026-12-16', shares: 12, limit: 50, plan: 'free' })),
    circuit: vi.fn(async () => null),
    riskAcknowledged: vi.fn(async () => acked),
    acknowledgeRisk: vi.fn(async () => {
      acked = true;
    }),
    pageType: () => 'closet',
    diagnostics: () => [
      { name: 'poshmark.closet.tile', found: true, via: 'primary', verified: null },
      { name: 'poshmark.tile.title', found: false, via: null, verified: '2026-12-20' },
    ],
    ...over,
  };
}

/** @type {any} */
let sb;
beforeEach(() => {
  installChrome();
});
afterEach(() => {
  sb?.destroy();
  sb = null;
  document.documentElement.querySelectorAll('cp-sidebar').forEach((n) => n.remove());
});

/** @param {any} [rt] */
async function mount(rt = fakeRuntime()) {
  sb = await mountSidebar(/** @type {any} */ (rt));
  return { rt, sb, $: (/** @type {string} */ s) => sb.shadow.querySelector(s), $$: (/** @type {string} */ s) => [...sb.shadow.querySelectorAll(s)] };
}

describe('sidebar shell (UI-01, UI-02, UI-05)', () => {
  it('mounts one host with an open Shadow DOM and fixed right-side position', async () => {
    const { sb } = await mount();
    const host = document.getElementById(ROOT_ID);
    expect(host).toBe(sb.host);
    expect(host?.shadowRoot).toBeTruthy();
    expect(host?.style.getPropertyValue('position')).toBe('fixed');
    expect(host?.style.getPropertyValue('right')).toBe('16px');
    expect(host?.style.getPropertyValue('top')).toBe('72px');
    expect(host?.style.getPropertyPriority('position')).toBe('important');
    expect(await mountSidebar(/** @type {any} */ (fakeRuntime()))).toBeNull();
    expect(document.querySelectorAll(`#${ROOT_ID}`)).toHaveLength(1);
  });

  it('every class and id it creates is cp- prefixed', async () => {
    const { $$ } = await mount();
    for (const el of $$('*')) {
      if (el.id) expect(el.id).toMatch(/^cp-/);
      for (const c of el.classList) expect(c).toMatch(/^cp-/);
    }
  });

  it('has three accessible tabs: Automate, AI & Comps, BYOK & Key', async () => {
    const { $$ } = await mount();
    const tabs = $$('[role="tab"]');
    expect(tabs.map((t) => t.textContent)).toEqual(['Automate', 'AI & Comps', 'BYOK & Key']);
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect($$('[role="tabpanel"]').filter((p) => !p.classList.contains('cp-hidden'))).toHaveLength(1);
  });

  it('switches tabs by click and by arrow keys, and remembers the tab', async () => {
    const { $, $$ } = await mount();
    const tabs = $$('[role="tab"]');
    tabs[2].click();
    expect($('#cp-panel-settings')?.classList.contains('cp-hidden')).toBe(false);
    expect($('#cp-panel-automate')?.classList.contains('cp-hidden')).toBe(true);
    $('[role="tablist"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    $('[role="tablist"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    await new Promise((r) => setTimeout(r, 0));
    const saved = /** @type {any} */ (await chrome.storage.local.get(KEYS.UI));
    expect(saved[KEYS.UI].activeTab).toBe('settings');
  });

  it('minimize collapses the body and updates aria-expanded', async () => {
    const { $ } = await mount();
    const btn = /** @type {HTMLButtonElement} */ ($('.cp-icon-btn'));
    btn.click();
    expect($('#cp-body')?.classList.contains('cp-hidden')).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-label')).toBe('Expand ClosetPilot');
    btn.click();
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });

  it('toolbar toggle hides and shows without touching the queue (UI-03)', async () => {
    const { rt, sb } = await mount();
    sb.toggle();
    expect(sb.host.style.getPropertyValue('display')).toBe('none');
    sb.toggle();
    expect(sb.host.style.getPropertyValue('display')).toBe('block');
    expect(rt.queue.stop).not.toHaveBeenCalled();
  });
});

describe('sidebar state', () => {
  it('shows the free daily share bar from the service worker count (UI-06 base)', async () => {
    const { $ } = await mount();
    expect($('.cp-stat-row')?.textContent).toBe('Free Daily Shares12 / 50');
    expect($('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('12');
    expect(/** @type {HTMLElement} */ ($('.cp-progress-fill')).style.width).toBe('24%');
    expect($('.cp-badge')?.textContent).toBe('FREE TIER (50/DAY)');
  });

  it('renders activity as plain text, never HTML (UI-07, SOURCE_REVIEW S22)', async () => {
    const { rt, $, $$ } = await mount();
    expect($('.cp-feed')?.textContent).toBe('No activity yet.');
    rt.bus.emit('activity', { ts: Date.now(), level: 'skip', text: '<img src=x onerror="alert(1)"> Skipped Item B' });
    expect($$('.cp-feed img')).toHaveLength(0);
    expect($('.cp-feed .cp-lv-skip')?.textContent).toContain('<img src=x onerror="alert(1)"> Skipped Item B');
  });

  it('shows alerts with a dismiss button, except for CAPTCHA (UI-08)', async () => {
    const { rt, $, $$ } = await mount();
    rt.bus.emit('alerts', [
      { id: 'selector', level: 'error', title: 'Page element not found', text: '"poshmark.tile.shareButton" was not found.' },
      { id: 'captcha', level: 'warning', title: 'CAPTCHA Detected - Solve to Resume', text: 'Paused' },
    ]);
    const alerts = $$('[data-alert-id]');
    expect(alerts.map((a) => a.getAttribute('role'))).toEqual(['alert', 'alert']);
    expect(alerts[0].textContent).toContain('poshmark.tile.shareButton');
    expect(alerts[1].querySelector('button')).toBeNull();
    /** @type {HTMLButtonElement} */ ($('[data-alert-id="selector"] button')).click();
    expect(rt.clearAlert).toHaveBeenCalledWith('selector');
  });

  it('shows the red rate-limit banner with a countdown (UI-09)', async () => {
    const { rt, $ } = await mount();
    expect($('.cp-banner')?.classList.contains('cp-hidden')).toBe(true);
    rt.bus.emit('circuit', { until: Date.now() + 15 * 60 * 1000, status: 429 });
    expect($('.cp-banner')?.classList.contains('cp-hidden')).toBe(false);
    expect($('.cp-banner')?.textContent).toMatch(/HTTP 429.*Cooldown: 1[45]:\d\d/);
    rt.bus.emit('circuit', null);
    expect($('.cp-banner')?.classList.contains('cp-hidden')).toBe(true);
  });

  it('shows Stop while running and Resume when paused for an error, not for CAPTCHA (PACE-14)', async () => {
    const { rt, $ } = await mount();
    const stop = /** @type {HTMLButtonElement} */ ($('.cp-btn-danger'));
    const resume = /** @type {HTMLButtonElement} */ ([...sb.shadow.querySelectorAll('.cp-btn-primary')].find((b) => b.textContent === 'Resume'));
    expect(stop.classList.contains('cp-hidden')).toBe(true);
    rt.queue.emit('state', { status: 'running', reason: '', message: 'Share: item 1 of 4' });
    expect(stop.classList.contains('cp-hidden')).toBe(false);
    expect($('.cp-status')?.textContent).toBe('Share: item 1 of 4');
    stop.click();
    expect(rt.queue.stop).toHaveBeenCalled();
    rt.queue.emit('state', { status: 'paused', reason: 'captcha', message: 'CAPTCHA' });
    expect(resume.classList.contains('cp-hidden')).toBe(true);
    rt.queue.emit('state', { status: 'paused', reason: 'selector_missing', message: 'Paused' });
    expect(resume.classList.contains('cp-hidden')).toBe(false);
    resume.click();
    expect(rt.queue.resume).toHaveBeenCalled();
  });

  it('shows the safety notice until accepted', async () => {
    const { rt, $ } = await mount();
    const notice = $('.cp-notice');
    expect(notice?.classList.contains('cp-hidden')).toBe(false);
    const accept = /** @type {HTMLButtonElement} */ (notice?.querySelector('button'));
    accept.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(rt.acknowledgeRisk).toHaveBeenCalled();
    expect(notice?.classList.contains('cp-hidden')).toBe(true);
  });

  it('diagnostics lists found, missing and verification status (ENG-02)', async () => {
    const { $, $$ } = await mount();
    /** @type {HTMLButtonElement} */ ([...sb.shadow.querySelectorAll('button')].find((b) => b.textContent === 'Check page elements')).click();
    const rows = $$('.cp-diag li').map((li) => li.textContent);
    expect(rows[0]).toContain('found (primary)');
    expect(rows[0]).toContain('unverified');
    expect(rows[1]).toContain('missing');
    expect(rows[1]).toContain('verified 2026-12-20');
    expect($('#cp-panel-settings [role="status"]')?.textContent).toBe('Page type "closet": 1 of 2 elements found.');
  });

  it('Copy report fills the report box and copies it (ENG-02)', async () => {
    const exec = vi.fn(() => true);
    /** @type {any} */ (document).execCommand = exec;
    const { $ } = await mount(fakeRuntime({ pageHints: () => [{ attr: 'data-testid', values: [['grid', 2]], more: false }] }));
    /** @type {HTMLButtonElement} */ ($('#cp-diag-copy')).click();
    await vi.waitFor(() => expect($('#cp-panel-settings [role="status"]')?.textContent).toContain('Report copied'));
    const box = /** @type {HTMLTextAreaElement} */ ($('#cp-diag-report'));
    expect(box.classList.contains('cp-hidden')).toBe(false);
    expect(box.value).toContain('Page type: closet');
    expect(box.value).toContain('- poshmark.tile.title: MISSING, verified 2026-12-20');
    expect(box.value).toContain('data-testid: grid x2');
    expect(exec).toHaveBeenCalledWith('copy');
  });

  it('renders registered feature sections into their tab, and survives a broken one', async () => {
    const rt = fakeRuntime();
    sb = await mountSidebar(/** @type {any} */ (rt), {
      features: [
        { tab: 'automate', render: () => Object.assign(document.createElement('div'), { className: 'cp-test-feature', textContent: 'Share' }) },
        { tab: 'ai', render: () => { throw new Error('boom'); } },
      ],
    });
    expect(sb.shadow.querySelector('#cp-panel-automate .cp-test-feature')?.textContent).toBe('Share');
    expect(rt.log).toHaveBeenCalledWith(expect.stringContaining('boom'), 'error');
  });
});

describe('alert actions (LIC-04, UI-06)', () => {
  it('the upgrade button opens the key tab and focuses the license field; only https links render', async () => {
    const alert = {
      id: 'cap',
      level: 'info',
      title: 'Unlock Unlimited Pro (Lifetime Deal)',
      text: 'Free shares used.',
      action: { label: 'Enter license key', tab: 'settings', focus: 'cp-license-key' },
      link: { label: 'Get Lifetime Deal', href: 'javascript:alert(1)' },
    };
    const rt = fakeRuntime({ alerts: () => [alert] });
    sb = await mountSidebar(/** @type {any} */ (rt), {
      features: [{ tab: 'settings', render: () => Object.assign(document.createElement('input'), { id: 'cp-license-key' }) }],
    });
    const $ = (/** @type {string} */ s) => sb.shadow.querySelector(s);
    rt.bus.emit('alerts', [alert]);
    const box = $('[data-alert-id="cap"]');
    expect(box?.querySelector('a')).toBeNull();
    const btn = /** @type {HTMLButtonElement} */ (box?.querySelector('button.cp-alert-btn'));
    expect(btn.textContent).toBe('Enter license key');
    btn.click();
    expect($('#cp-panel-settings')?.classList.contains('cp-hidden')).toBe(false);
    expect(sb.shadow.activeElement?.id).toBe('cp-license-key');

    rt.bus.emit('alerts', [{ ...alert, link: { label: 'Get Lifetime Deal', href: 'https://example.com/buy' } }]);
    const a = $('[data-alert-id="cap"] a');
    expect(a?.getAttribute('href')).toBe('https://example.com/buy');
    expect(a?.getAttribute('rel')).toBe('noopener noreferrer');
  });
});
