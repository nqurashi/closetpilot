// The per-tab ClosetPilot runtime, created by content/marketplace-helpers.js and shared through
// globalThis.ClosetPilot with the engine and sidebar bundles (same isolated world).
import { MSG, sendToBackground } from '../../shared/messaging.js';
import * as store from '../../shared/storage.js';
import { KEYS } from '../../shared/storage-keys.js';
import { health, pageHints } from '../../selectors/registry.js';
import { CAPTCHA, PAGE_HINT_ATTRS } from '../../selectors/common.js';
import { ActivityLog } from './activity.js';
import * as byok from './byok.js';
import { readSitekey, watchCaptcha } from './captcha.js';
import { playChime } from './chime.js';
import { Emitter } from './emitter.js';
import { listenNetStatus } from './net-shared.js';
import { QueueRunner } from './queue.js';
import { PURCHASE_URL } from '../../config/product.js';
import { FREE_DAILY_LIMIT } from '../../shared/storage-keys.js';

/**
 * At the free limit the cap alert becomes the upgrade prompt (LIC-04).
 * @param {import('./queue.js').QueueAlert} a
 * @returns {import('./queue.js').QueueAlert}
 */
export function decorateAlert(a) {
  if (a.id !== 'cap' || a.plan !== 'free') return a;
  return {
    id: 'cap',
    level: 'info',
    title: 'Unlock Unlimited Pro (Lifetime Deal)',
    text: `You have used all ${FREE_DAILY_LIMIT} free shares for today, so sharing paused. Free shares reset at midnight. A Lifetime Deal key unlocks up to 6,000 shares a day plus every Pro tool.`,
    action: { label: 'Enter license key', tab: 'settings', focus: 'cp-license-key' },
    ...(PURCHASE_URL ? { link: { label: 'Get Lifetime Deal', href: PURCHASE_URL } } : {}),
  };
}

/**
 * @typedef {import('./queue.js').QueueAlert} Alert
 * @typedef {{
 *   alerts: Alert[],
 *   activity: import('./activity.js').ActivityEntry,
 *   usage: import('../../shared/messages.js').UsageReply,
 *   circuit: { until: number, status: number, host: string } | null,
 *   captcha: boolean,
 *   ai: { action: 'optimize' | 'comps' },
 *   navigate: { tab: string, focus?: string },
 * }} RuntimeEvents
 */

/** Per-tab id that survives reloads in the same tab (so a reload is recognised as this tab's own run). */
function tabInstanceId() {
  const k = 'cp-tab-instance';
  try {
    let id = sessionStorage.getItem(k);
    if (!id) {
      id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem(k, id);
    }
    return id;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

/**
 * @param {{
 *   marketplace: string,
 *   selectors: import('../../selectors/registry.js').SelectorDef[],
 *   pageType: (loc: Location) => string,
 * }} config
 */
export function createRuntime(config) {
  /** @type {Emitter<RuntimeEvents>} */
  const bus = new Emitter();
  /** @type {Map<string, Alert>} */
  const alerts = new Map();
  const emitAlerts = () => bus.emit('alerts', [...alerts.values()]);
  /** @param {Alert} raw */
  const setAlert = (raw) => {
    const a = decorateAlert(raw);
    alerts.set(a.id, a);
    emitAlerts();
  };
  /** @param {string} id */
  const clearAlert = (id) => {
    if (alerts.delete(id)) emitAlerts();
  };

  const activity = new ActivityLog(store, (entry) => bus.emit('activity', entry));
  const log = activity.add.bind(activity);

  const queue = new QueueRunner({
    owner: tabInstanceId(),
    load: () => store.get(KEYS.QUEUE),
    persist: (s) => store.set(KEYS.QUEUE, s),
    consumeShare: async (count) => {
      const r = await sendToBackground(MSG.USAGE_CONSUME, { count });
      if (!r?.ok) throw new Error(r?.error ?? 'Could not update the daily counter');
      return r.data;
    },
    getCircuit: () => store.get(KEYS.CIRCUIT),
    riskAcknowledged: async () => Boolean(await store.get(KEYS.RISK_ACK)),
    log,
  });
  queue.on('alert', setAlert);
  queue.on('clearAlert', clearAlert);
  queue.on('usage', (u) => bus.emit('usage', u));

  // CAPTCHA (P1-PM-04, P1-PM-05): during a run, pause before the next action and badge the tab. With a verified
  // 2Captcha key the challenge is solved automatically (PACE-07); otherwise, or if that fails, chime and ask the
  // user to solve it. The run resumes by itself once the challenge is gone. While idle a CAPTCHA is just part of
  // normal browsing, so nothing is shown.
  let captchaActive = false;
  let captchaAlerted = false;
  /** When a CAPTCHA last appeared (ms), so a job can tell it was blocked even if it is already solved. */
  let lastCaptchaAt = 0;
  let solveAttempt = 0;
  /** @param {string} [why] shown when auto-solve was tried and failed */
  const askUser = (why) => {
    setAlert({
      id: 'captcha',
      level: 'warning',
      title: 'CAPTCHA Detected - Solve to Resume',
      text: `${why ? `${why} ` : ''}Automation is paused. Solve the CAPTCHA on the page and it will continue by itself.`,
    });
    queue.emit('status', { phase: 'paused', text: 'CAPTCHA Detected - Solve to Resume' });
    log(why ? `CAPTCHA auto-solve failed: ${why}` : 'CAPTCHA detected: paused', 'warn');
    playChime();
  };
  const autoSolve = async () => {
    const attempt = ++solveAttempt;
    const stillOn = () => attempt === solveAttempt && captchaActive && captchaAlerted;
    const sitekey = readSitekey();
    const view = sitekey ? await byok.getAiView().catch(() => null) : null;
    if (!stillOn()) return;
    if (!sitekey || !view?.captcha.saved || (view.captcha.error && !view.captcha.verified)) {
      askUser();
      return;
    }
    setAlert({
      id: 'captcha',
      level: 'info',
      title: 'CAPTCHA Detected - Solving with 2Captcha',
      text: 'Automation is paused while 2Captcha solves it (usually 15 to 45 seconds). It continues by itself.',
    });
    queue.emit('status', { phase: 'paused', text: 'Solving CAPTCHA with 2Captcha...' });
    log('CAPTCHA detected: solving with 2Captcha', 'warn');
    const r = await byok.solveCaptcha(sitekey).catch((e) => ({ ok: false, token: '', message: e instanceof Error ? e.message : String(e) }));
    if (!stillOn()) return;
    if (!r.ok || !r.token) {
      askUser(r.message);
      return;
    }
    if (!queue.submitCaptchaToken(r.token)) {
      askUser('The CAPTCHA on this page has no answer field ClosetPilot can fill.');
      return;
    }
    log('2Captcha returned a solution: submitted to the page');
    // Give the page time to accept it; if the challenge is still there, fall back to the user.
    await new Promise((res) => setTimeout(res, 15_000));
    if (stillOn()) askUser('The page did not accept the 2Captcha solution.');
  };
  const applyCaptcha = () => {
    if (captchaActive && queue.running && !captchaAlerted) {
      captchaAlerted = true;
      queue.pause('captcha', 'CAPTCHA Detected - Solve to Resume');
      void sendToBackground(MSG.CAPTCHA_ALERT, { active: true }).catch(() => {});
      void autoSolve();
    } else if (!captchaActive && captchaAlerted) {
      captchaAlerted = false;
      solveAttempt++;
      clearAlert('captcha');
      void sendToBackground(MSG.CAPTCHA_ALERT, { active: false }).catch(() => {});
      log('CAPTCHA cleared: resuming');
      if (queue.pauseReason === 'captcha') queue.resume('captcha');
    }
  };
  const stopCaptcha = watchCaptcha(CAPTCHA, (active) => {
    captchaActive = active;
    if (active) lastCaptchaAt = Date.now();
    bus.emit('captcha', active);
    applyCaptcha();
  });
  queue.on('state', (st) => {
    if (st.status === 'running') applyCaptcha();
    else if (st.status !== 'paused' && captchaAlerted) {
      captchaAlerted = false;
      solveAttempt++;
      clearAlert('captcha');
      void sendToBackground(MSG.CAPTCHA_ALERT, { active: false }).catch(() => {});
    }
  });

  // Rate limits: 429 always trips the breaker; 403 only while automation runs (403 is common on normal pages).
  /**
   * Trip the shared circuit breaker (all tabs, 15 minutes) and halt this tab's run.
   * @param {number} status
   * @param {string} host
   * @param {string} [why] log text
   * @returns {Promise<{ until: number, status: number } | null>}
   */
  async function reportRateLimit(status, host, why) {
    const r = await sendToBackground(MSG.CIRCUIT_TRIP, { status, host }).catch(() => null);
    if (!r?.ok) return null;
    queue.tripCircuit(r.data);
    log(`${why ?? `HTTP ${status} from ${host}`}: halted for a 15 minute cooldown`, 'error');
    return r.data;
  }

  const stopNet = listenNetStatus((status, host) => {
    if (status === 403 && !queue.running) return;
    void reportRateLimit(status, host);
  });

  const stopStorage = store.onChange([KEYS.CIRCUIT, KEYS.USAGE, KEYS.LICENSE, KEYS.DAILY_CAP], (c) => {
    if (KEYS.CIRCUIT in c) {
      bus.emit('circuit', c[KEYS.CIRCUIT]);
      if (c[KEYS.CIRCUIT]) queue.tripCircuit(c[KEYS.CIRCUIT]);
    }
    if (KEYS.USAGE in c || KEYS.LICENSE in c || KEYS.DAILY_CAP in c) void refreshUsage();
  });

  async function refreshUsage() {
    const r = await sendToBackground(MSG.USAGE_GET).catch(() => null);
    if (r?.ok) bus.emit('usage', r.data);
    return r?.ok ? r.data : null;
  }

  const runtime = {
    /** Resolves once a run left by a previous page has been recovered. */
    ready: queue.recover().catch(() => null),
    marketplace: config.marketplace,
    bus,
    queue,
    activity,
    log,
    alerts: () => [...alerts.values()],
    setAlert,
    clearAlert,
    captchaActive: () => captchaActive,
    lastCaptchaAt: () => lastCaptchaAt,
    reportRateLimit,
    refreshUsage,
    circuit: () => store.get(KEYS.CIRCUIT),
    pageType: () => config.pageType(location),
    diagnostics: () => health(config.selectors, config.pageType(location)),
    pageHints: () => pageHints(PAGE_HINT_ATTRS),
    riskAcknowledged: async () => Boolean(await store.get(KEYS.RISK_ACK)),
    acknowledgeRisk: () => store.set(KEYS.RISK_ACK, Date.now()),
    destroy: () => {
      stopCaptcha();
      stopNet();
      stopStorage();
      queue.stop();
    },
  };
  return runtime;
}

/** @typedef {ReturnType<typeof createRuntime>} Runtime */
