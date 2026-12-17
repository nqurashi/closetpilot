// Sidebar UI (UI-01..12). Renders inside a Shadow DOM, reads state from the runtime, never touches marketplace DOM.
// Feature sections (engines, settings) register in globalThis.ClosetPilot.features and are rendered into tabs.
import * as store from '../../shared/storage.js';
import { FREE_DAILY_LIMIT, KEYS } from '../../shared/storage-keys.js';
import { formatCountdown } from '../../shared/time.js';
import { formatDiagReport } from '../lib/diag-report.js';
import { copyText } from './clipboard.js';
import { h, setText } from './h.js';
import { SIDEBAR_CSS } from './styles.js';
import { APP_NAME } from '../../config/brand.js';

export const ROOT_ID = 'cp-sidebar-root';
export const TABS = /** @type {const} */ ([
  { id: 'automate', label: 'Automate' },
  { id: 'ai', label: 'AI & Comps' },
  { id: 'settings', label: 'BYOK & Key' },
]);

/** @typedef {typeof TABS[number]['id']} TabId */
/** @typedef {{ tab: TabId, order?: number, render: (runtime: any) => Node }} Feature */

/** Host styles set inline with !important so page CSS cannot move or hide the host (UI-02). */
const HOST_STYLE = {
  all: 'initial',
  position: 'fixed',
  top: '72px',
  right: '16px',
  width: '310px',
  'z-index': '2147483647',
  display: 'block',
};

/** @param {number} ts */
function clock(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/**
 * Build and mount the sidebar. Returns controls used by the entry script and tests.
 * @param {import('../lib/runtime.js').Runtime} runtime
 * @param {{ features?: Feature[], doc?: Document }} [opts]
 */
export async function mountSidebar(runtime, opts = {}) {
  const doc = opts.doc ?? document;
  const existing = doc.getElementById(ROOT_ID);
  if (existing) return null;

  const host = doc.createElement('cp-sidebar');
  host.id = ROOT_ID;
  for (const [k, v] of Object.entries(HOST_STYLE)) host.style.setProperty(k, v, 'important');
  const shadow = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = SIDEBAR_CSS;
  shadow.append(style);

  const ui = await store.get(KEYS.UI);
  /** @type {TabId} */
  let activeTab = TABS.some((t) => t.id === ui.activeTab) ? ui.activeTab : 'automate';
  let minimized = Boolean(ui.minimized);
  const saveUi = () => void store.set(KEYS.UI, { minimized, activeTab }).catch(() => {});

  // ---------- header ----------
  const badge = h('span', { class: 'cp-badge cp-badge-free', text: `FREE TIER (${FREE_DAILY_LIMIT}/DAY)` });
  const minBtn = h('button', {
    class: 'cp-icon-btn',
    attrs: { type: 'button', 'aria-label': `Minimize ${APP_NAME}`, 'aria-expanded': 'true', 'aria-controls': 'cp-body' },
    text: '_',
  });
  const header = h('div', { class: 'cp-header' }, [
    h('div', { class: 'cp-brand' }, [
      h('span', { class: 'cp-logo', attrs: { 'aria-hidden': 'true' }, text: 'CP' }),
      h('div', {}, [h('h2', { class: 'cp-title', text: APP_NAME }), badge]),
    ]),
    minBtn,
  ]);

  // ---------- circuit banner + alerts ----------
  const bannerTime = h('span', { class: 'cp-banner-time' });
  const bannerText = h('span');
  const banner = h('div', { class: 'cp-banner cp-hidden', attrs: { role: 'alert' } }, [bannerText, ' ', bannerTime]);
  const alertList = h('div', { class: 'cp-alerts', attrs: { 'aria-live': 'assertive' } });

  // ---------- tabs ----------
  /** @type {Record<string, HTMLButtonElement>} */
  const tabBtns = {};
  /** @type {Record<string, HTMLDivElement>} */
  const panels = {};
  const tablist = h('div', { class: 'cp-tabs', attrs: { role: 'tablist', 'aria-label': `${APP_NAME} sections` } });
  for (const t of TABS) {
    const btn = h('button', {
      class: 'cp-tab',
      id: `cp-tab-${t.id}`,
      text: t.label,
      attrs: { type: 'button', role: 'tab', 'aria-controls': `cp-panel-${t.id}` },
      on: { click: () => selectTab(t.id, false) },
    });
    tabBtns[t.id] = btn;
    tablist.append(btn);
    panels[t.id] = h('div', {
      class: 'cp-panel',
      id: `cp-panel-${t.id}`,
      attrs: { role: 'tabpanel', 'aria-labelledby': `cp-tab-${t.id}`, tabindex: '0' },
    });
  }
  tablist.addEventListener('keydown', (e) => {
    const ids = TABS.map((t) => t.id);
    const i = ids.indexOf(activeTab);
    /** @type {Record<string, number>} */
    const moves = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: ids.length - 1 };
    if (!(e.key in moves)) return;
    e.preventDefault();
    selectTab(ids[(moves[e.key] + ids.length) % ids.length], true);
  });

  /** @param {TabId} id @param {boolean} focus */
  function selectTab(id, focus) {
    activeTab = id;
    for (const t of TABS) {
      const on = t.id === id;
      tabBtns[t.id].setAttribute('aria-selected', String(on));
      tabBtns[t.id].tabIndex = on ? 0 : -1;
      panels[t.id].classList.toggle('cp-hidden', !on);
    }
    if (focus) tabBtns[id].focus();
    saveUi();
  }

  // ---------- automate panel ----------
  const usageText = h('strong', { text: `0 / ${FREE_DAILY_LIMIT}` });
  const usageLabel = h('span', { text: 'Free Daily Shares' });
  const usageFill = h('div', { class: 'cp-progress-fill', attrs: { style: 'width: 0%' } });
  const usageBar = h('div', {
    class: 'cp-progress-track',
    attrs: { role: 'progressbar', 'aria-label': 'Daily shares used', 'aria-valuemin': 0, 'aria-valuemax': FREE_DAILY_LIMIT, 'aria-valuenow': 0 },
  }, [usageFill]);
  const statusLine = h('p', { class: 'cp-status', text: 'Ready. Safe human pacing is on.', attrs: { role: 'status', 'aria-live': 'polite' } });
  const stopBtn = h('button', {
    class: 'cp-btn cp-btn-danger cp-hidden',
    text: 'Stop Automation',
    attrs: { type: 'button' },
    on: { click: () => runtime.queue.stop() },
  });
  const resumeBtn = h('button', {
    class: 'cp-btn cp-btn-primary cp-hidden',
    text: 'Resume',
    attrs: { type: 'button' },
    on: { click: () => runtime.queue.resume() },
  });

  const riskBtn = h('button', { class: 'cp-btn cp-btn-primary', text: 'I understand, continue', attrs: { type: 'button' } });
  const riskNotice = h('div', { class: 'cp-notice cp-hidden', attrs: { role: 'region', 'aria-label': 'Safety notice' } }, [
    h('p', { text: `Safety notice: bulk automation may go against marketplace terms and can lead to account limits. ${APP_NAME} paces every action like a person and stops on CAPTCHAs and rate limits, but you use it at your own risk.` }),
    riskBtn,
  ]);
  riskBtn.addEventListener('click', async () => {
    await runtime.acknowledgeRisk();
    riskNotice.classList.add('cp-hidden');
    runtime.log('Safety notice accepted');
  });

  const featureSlots = {
    automate: h('div', { class: 'cp-features' }),
    ai: h('div', { class: 'cp-features' }),
    settings: h('div', { class: 'cp-features' }),
  };

  const feed = h('ul', { class: 'cp-feed' });
  const feedLog = h('div', { attrs: { role: 'log', 'aria-label': 'Activity feed', 'aria-live': 'off' } }, [feed]);
  const feedEmpty = h('li', { class: 'cp-feed-empty', text: 'No activity yet.' });
  const clearFeed = h('button', {
    class: 'cp-link-btn',
    text: 'Clear',
    attrs: { type: 'button', 'aria-label': 'Clear activity feed' },
    on: {
      click: async () => {
        await runtime.activity.clear();
        feed.replaceChildren(feedEmpty);
      },
    },
  });

  panels.automate.append(
    riskNotice,
    h('div', { class: 'cp-stat-box' }, [h('div', { class: 'cp-stat-row' }, [usageLabel, usageText]), usageBar]),
    statusLine,
    h('div', { class: 'cp-row' }, [resumeBtn, stopBtn]),
    featureSlots.automate,
    h('div', { class: 'cp-feed-head' }, [h('h3', { class: 'cp-section-title', text: 'Activity' }), clearFeed]),
    feedLog,
  );

  // ---------- AI panel ----------
  panels.ai.append(
    h('p', { class: 'cp-help-text', text: 'Open a listing or edit-listing page to rewrite the title and description with your own AI key, or to check eBay sold prices.' }),
    featureSlots.ai,
  );

  // ---------- settings panel: features + diagnostics ----------
  const diagList = h('ul', { class: 'cp-diag', attrs: { 'aria-label': 'Selector check results' } });
  const diagInfo = h('p', { class: 'cp-help-text', attrs: { role: 'status' } });
  const diagBtn = h('button', {
    class: 'cp-btn cp-btn-outline',
    text: 'Check page elements',
    attrs: { type: 'button' },
    on: { click: () => runDiagnostics() },
  });
  const reportBtn = h('button', {
    class: 'cp-btn cp-btn-outline',
    id: 'cp-diag-copy',
    text: 'Copy report',
    attrs: { type: 'button' },
    on: { click: () => copyReport() },
  });
  const reportBox = /** @type {HTMLTextAreaElement} */ (
    h('textarea', {
      class: 'cp-textarea cp-hidden',
      id: 'cp-diag-report',
      attrs: { readonly: '', rows: '8', 'aria-label': 'Diagnostics report' },
    })
  );
  panels.settings.append(
    featureSlots.settings,
    h('h3', { class: 'cp-section-title', text: 'Diagnostics' }),
    h('p', {
      class: 'cp-help-text',
      text: `Checks that ${APP_NAME} can find the page elements it needs here. Use it if an action stops with "page element not found". Copy report gives a text you can paste to support: it lists element names and page structure only, never your listings, messages or keys.`,
    }),
    h('div', { class: 'cp-row' }, [diagBtn, reportBtn]),
    diagInfo,
    diagList,
    reportBox,
  );

  /** @returns {ReturnType<typeof runtime.diagnostics>} */
  function runDiagnostics() {
    const results = runtime.diagnostics();
    const page = runtime.pageType();
    diagList.replaceChildren(
      ...results.map((/** @type {any} */ r) =>
        h('li', {}, [
          h('span', { text: r.name }),
          h('span', {}, [
            h('span', { class: r.found ? 'cp-ok' : 'cp-bad', text: r.found ? `found (${r.via})` : 'missing' }),
            ' ',
            h('span', { class: 'cp-muted', text: r.verified ? `verified ${r.verified}` : 'unverified' }),
          ]),
        ]),
      ),
    );
    const missing = results.filter((/** @type {any} */ r) => !r.found).length;
    setText(
      diagInfo,
      results.length === 0
        ? `Page type "${page}": nothing to check on this page.`
        : `Page type "${page}": ${results.length - missing} of ${results.length} elements found.`,
    );
    return results;
  }

  async function copyReport() {
    const results = runDiagnostics();
    const summary = diagInfo.textContent ?? '';
    reportBox.value = formatDiagReport({
      version: globalThis.chrome?.runtime?.getManifest?.().version ?? 'unknown',
      now: new Date(),
      host: location.host,
      path: location.pathname,
      page: runtime.pageType(),
      results,
      hints: runtime.pageHints?.() ?? [],
    });
    reportBox.classList.remove('cp-hidden');
    const ok = await copyText(reportBox.value, reportBox);
    setText(
      diagInfo,
      ok
        ? `${summary} Report copied: paste it into your message.`
        : `${summary} Copy did not work: select the report below and copy it.`,
    );
  }

  // ---------- assemble ----------
  const body = h('div', { id: 'cp-body' }, [alertList, tablist, ...TABS.map((t) => panels[t.id])]);
  const shell = h('section', { class: 'cp-shell', attrs: { 'aria-label': `${APP_NAME} sidebar` } }, [header, banner, body]);
  shadow.append(shell);

  const features = /** @type {Feature[]} */ (opts.features ?? []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const f of features) {
    try {
      featureSlots[f.tab].append(f.render(runtime));
    } catch (e) {
      runtime.log(`Could not load a sidebar section: ${e instanceof Error ? e.message : e}`, 'error');
    }
  }

  /** @param {boolean} v */
  function setMinimized(v) {
    minimized = v;
    body.classList.toggle('cp-hidden', v);
    minBtn.setAttribute('aria-expanded', String(!v));
    minBtn.setAttribute('aria-label', v ? `Expand ${APP_NAME}` : `Minimize ${APP_NAME}`);
    setText(minBtn, v ? '+' : '_');
    saveUi();
  }
  minBtn.addEventListener('click', () => setMinimized(!minimized));

  // ---------- state rendering ----------
  /** @param {import('../../shared/messages.js').UsageReply} u */
  function renderUsage(u) {
    const pct = u.limit > 0 ? Math.min(100, (u.shares / u.limit) * 100) : 0;
    setText(usageText, `${u.shares} / ${u.limit}`);
    setText(usageLabel, u.plan === 'pro' ? 'Daily Shares Used' : 'Free Daily Shares');
    usageFill.style.width = `${pct}%`;
    usageBar.setAttribute('aria-valuemax', String(u.limit));
    usageBar.setAttribute('aria-valuenow', String(u.shares));
    badge.className = `cp-badge ${u.plan === 'pro' ? 'cp-badge-pro' : 'cp-badge-free'}`;
    setText(badge, u.plan === 'pro' ? 'PRO LIFETIME' : `FREE TIER (${FREE_DAILY_LIMIT}/DAY)`);
  }

  /** @param {import('../lib/queue.js').QueueState | null} s */
  function renderQueue(s) {
    const active = Boolean(s && (s.status === 'running' || s.status === 'paused'));
    stopBtn.classList.toggle('cp-hidden', !active);
    const canResume = Boolean(s && s.status === 'paused' && s.reason !== 'captcha');
    resumeBtn.classList.toggle('cp-hidden', !canResume);
    if (s?.message) setText(statusLine, s.message);
  }

  /** @param {import('../lib/queue.js').QueueAlert[]} list */
  function renderAlerts(list) {
    alertList.replaceChildren(
      ...list.map((a) => {
        const close =
          a.id === 'captcha'
            ? null
            : h('button', {
                class: 'cp-alert-close',
                text: 'x',
                attrs: { type: 'button', 'aria-label': `Dismiss: ${a.title}` },
                on: { click: () => runtime.clearAlert(a.id) },
              });
        const actions = [];
        if (a.action) {
          const act = a.action;
          actions.push(
            h('button', {
              class: 'cp-alert-btn',
              text: act.label,
              attrs: { type: 'button' },
              on: {
                click: () => {
                  if (TABS.some((t) => t.id === act.tab)) selectTab(/** @type {TabId} */ (act.tab), false);
                  if (act.focus) /** @type {HTMLElement | null} */ (shadow.getElementById(act.focus))?.focus();
                },
              },
            }),
          );
        }
        if (a.link && /^https:\/\//.test(a.link.href)) {
          actions.push(h('a', { class: 'cp-alert-btn', text: a.link.label, attrs: { href: a.link.href, target: '_blank', rel: 'noopener noreferrer' } }));
        }
        return h('div', { class: `cp-alert cp-alert-${a.level}`, attrs: { role: 'alert', 'data-alert-id': a.id } }, [
          h('div', { class: 'cp-alert-body' }, [
            h('strong', { class: 'cp-alert-title', text: a.title }),
            h('span', { text: a.text }),
            actions.length ? h('div', { class: 'cp-alert-actions' }, actions) : null,
          ]),
          close,
        ]);
      }),
    );
  }

  /** @param {import('../lib/activity.js').ActivityEntry} e */
  function feedItem(e) {
    return h('li', { class: `cp-lv-${e.level}` }, [h('span', { class: 'cp-feed-time', text: clock(e.ts) }), h('span', { text: e.text })]);
  }
  /** @param {import('../lib/activity.js').ActivityEntry} e */
  function appendFeed(e) {
    if (feedEmpty.isConnected) feedEmpty.remove();
    feed.append(feedItem(e));
    while (feed.childElementCount > 200) feed.firstElementChild?.remove();
    feed.scrollTop = feed.scrollHeight;
  }

  /** @type {ReturnType<typeof setInterval> | undefined} */
  let bannerTimer;
  /** @param {{ until: number, status: number } | null} c */
  function renderCircuit(c) {
    clearInterval(bannerTimer);
    const tick = () => {
      const left = c ? c.until - Date.now() : 0;
      if (!c || left <= 0) {
        banner.classList.add('cp-hidden');
        clearInterval(bannerTimer);
        return;
      }
      banner.classList.remove('cp-hidden');
      setText(bannerText, `Rate limit detected (HTTP ${c.status}). Automation halted for safety. Cooldown:`);
      setText(bannerTime, formatCountdown(left));
    };
    tick();
    if (c && c.until > Date.now()) bannerTimer = setInterval(tick, 1000);
  }

  const unsubs = [
    runtime.bus.on('usage', renderUsage),
    runtime.bus.on('alerts', renderAlerts),
    runtime.bus.on('activity', appendFeed),
    runtime.bus.on('circuit', renderCircuit),
    runtime.queue.on('state', renderQueue),
    runtime.queue.on('status', (st) => setText(statusLine, st.text)),
    // Another part of the extension (e.g. the in-page AI buttons) asks to show a tab.
    runtime.bus.on('navigate', (n) => {
      host.style.setProperty('display', 'block', 'important');
      if (minimized) setMinimized(false);
      if (TABS.some((t) => t.id === n.tab)) selectTab(/** @type {TabId} */ (n.tab), false);
      if (n.focus) /** @type {HTMLElement | null} */ (shadow.getElementById(n.focus))?.focus();
    }),
  ];

  // Initial state
  selectTab(activeTab, false);
  setMinimized(minimized);
  renderAlerts(runtime.alerts());
  const [entries, circuit, acked] = await Promise.all([runtime.activity.list(), runtime.circuit(), runtime.riskAcknowledged()]);
  feed.replaceChildren(...(entries.length ? entries.map(feedItem) : [feedEmpty]));
  renderCircuit(circuit);
  riskNotice.classList.toggle('cp-hidden', acked);
  await runtime.ready;
  renderQueue(runtime.queue.lastState);
  const usage = await runtime.refreshUsage();
  if (usage) renderUsage(usage);

  doc.documentElement.append(host);

  return {
    host,
    shadow,
    selectTab,
    setMinimized,
    /** Show or hide without touching the queue (UI-03). */
    toggle() {
      host.style.setProperty('display', host.style.getPropertyValue('display') === 'none' ? 'block' : 'none', 'important');
    },
    destroy() {
      unsubs.forEach((u) => u());
      clearInterval(bannerTimer);
      host.remove();
    },
  };
}
