// "Sharing Settings" in the BYOK & Key tab: Pro daily share cap (PACE-04) and scheduled sharing (PACE-13).
import { clampCap } from '../../shared/entitlements.js';
import * as store from '../../shared/storage.js';
import { FREE_DAILY_LIMIT, KEYS, PRO_DEFAULT_CAP, PRO_MAX_CAP, SCHEDULE_MAX_TIMES } from '../../shared/storage-keys.js';
import { h, setText } from './h.js';
import { APP_NAME } from '../../config/brand.js';

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * @param {import('../lib/runtime.js').Runtime} runtime
 * @returns {HTMLElement}
 */
export function sharingSettingsSection(runtime) {
  /** @type {'free' | 'pro'} */
  let plan = 'free';
  const msg = h('p', { class: 'cp-help-text', attrs: { role: 'status', 'aria-live': 'polite' } });
  /** @param {string} text @param {'ok' | 'error' | ''} [kind] */
  const say = (text, kind = '') => {
    setText(msg, text);
    msg.className = `cp-help-text${kind ? ` cp-msg-${kind}` : ''}`;
  };

  const cap = h('input', {
    class: 'cp-input',
    id: 'cp-daily-cap',
    attrs: { type: 'number', min: 1, max: PRO_MAX_CAP, step: 1, inputmode: 'numeric', 'aria-describedby': 'cp-cap-help' },
  });
  const capHelp = h('p', { class: 'cp-help-text', id: 'cp-cap-help' });
  const saveCap = h('button', { class: 'cp-btn cp-btn-outline', text: 'Save daily cap', attrs: { type: 'button' } });

  const enabled = h('input', { id: 'cp-schedule-on', attrs: { type: 'checkbox' } });
  const times = Array.from({ length: SCHEDULE_MAX_TIMES }, (_, i) =>
    h('input', { class: 'cp-input', id: `cp-schedule-time-${i}`, attrs: { type: 'time', 'aria-label': `Start time ${i + 1}` } }),
  );
  const closetInfo = h('p', { class: 'cp-help-text' });
  const saveSched = h('button', { class: 'cp-btn cp-btn-outline', id: 'cp-schedule-save', text: 'Save schedule', attrs: { type: 'button' } });
  const proHint = h('p', { class: 'cp-notice', text: 'A custom daily cap and scheduled sharing are part of Lifetime Pro.' });

  const root = h('section', { class: 'cp-section', attrs: { 'aria-label': 'Sharing settings' } }, [
    h('h3', { class: 'cp-section-title', text: 'Sharing Settings' }),
    proHint,
    h('label', { class: 'cp-label', text: 'Daily share cap', attrs: { for: 'cp-daily-cap' } }),
    cap,
    capHelp,
    saveCap,
    h('label', { class: 'cp-checkbox', attrs: { for: 'cp-schedule-on' } }, [enabled, h('span', { text: 'Scheduled sharing (every day)' })]),
    h('div', { class: 'cp-grid-2' }, times),
    closetInfo,
    saveSched,
    msg,
  ]);

  /** @type {any} */
  let sched = null;
  function paint() {
    const pro = plan === 'pro';
    proHint.classList.toggle('cp-hidden', pro);
    for (const el of [cap, saveCap, enabled, saveSched, ...times]) el.disabled = !pro;
    setText(
      capHelp,
      pro
        ? `Between 1 and ${PRO_MAX_CAP.toLocaleString()} shares a day (default ${PRO_DEFAULT_CAP.toLocaleString()}). Lower is safer for your account.`
        : `Free plan: ${FREE_DAILY_LIMIT} shares a day.`,
    );
    setText(
      closetInfo,
      sched?.closetUrl
        ? `Shares this closet: ${sched.closetUrl}. Save on another closet page to change it. Chrome must be open at the set times.`
        : 'Open your closet page, then save: scheduled runs share that closet. Chrome must be open at the set times.',
    );
  }

  async function load() {
    const v = await store.getMany([KEYS.DAILY_CAP, KEYS.SCHEDULE]);
    cap.value = String(clampCap(v[KEYS.DAILY_CAP]));
    sched = v[KEYS.SCHEDULE];
    enabled.checked = Boolean(sched?.enabled);
    times.forEach((t, i) => {
      t.value = sched?.times?.[i] ?? '';
    });
    paint();
  }

  saveCap.addEventListener('click', async () => {
    const n = Number(cap.value);
    if (!Number.isInteger(n) || n < 1 || n > PRO_MAX_CAP) {
      say(`Enter a whole number from 1 to ${PRO_MAX_CAP}.`, 'error');
      cap.focus();
      return;
    }
    await store.set(KEYS.DAILY_CAP, n);
    say(`Daily cap saved: ${n} shares.`, 'ok');
    void runtime.refreshUsage();
  });

  saveSched.addEventListener('click', async () => {
    const list = [...new Set(times.map((t) => t.value).filter((v) => TIME_RE.test(v)))].sort();
    if (enabled.checked && !list.length) {
      say('Add at least one start time.', 'error');
      times[0].focus();
      return;
    }
    const onCloset = runtime.pageType() === 'closet';
    const closetUrl = onCloset ? `${location.origin}${location.pathname.replace(/\/$/, '')}` : (sched?.closetUrl ?? '');
    if (enabled.checked && !closetUrl) {
      say(`Open your closet page and save there, so ${APP_NAME} knows which closet to share.`, 'error');
      return;
    }
    sched = { enabled: enabled.checked, times: list, closetUrl, reverse: true, pendingAt: 0 };
    await store.set(KEYS.SCHEDULE, sched);
    paint();
    say(enabled.checked ? `Scheduled daily at ${list.join(', ')}.` : 'Scheduled sharing is off.', 'ok');
    runtime.log(enabled.checked ? `Scheduled sharing set: ${list.join(', ')}` : 'Scheduled sharing turned off', 'info');
  });

  runtime.bus.on('usage', (u) => {
    plan = u.plan;
    paint();
  });
  void load().then(() => runtime.refreshUsage());
  paint();
  return root;
}
