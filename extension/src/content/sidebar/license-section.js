// "Lifetime Deal License" section in the BYOK & Key tab (LIC-06, LIC-08, LIC-09, LIC-11).
// The full key never comes back to the page: the service worker returns it masked.
import { MSG, sendToBackground } from '../../shared/messaging.js';
import * as store from '../../shared/storage.js';
import { KEYS } from '../../shared/storage-keys.js';
import { h, setText } from './h.js';

/** @param {number} ts */
const when = (ts) => (ts ? new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

/**
 * @param {import('../lib/runtime.js').Runtime} runtime
 * @returns {HTMLElement}
 */
export function licenseSection(runtime) {
  const msg = h('p', { class: 'cp-help-text cp-license-msg', attrs: { role: 'status', 'aria-live': 'polite' } });
  /** @param {string} text @param {'ok' | 'error' | ''} kind */
  const say = (text, kind) => {
    setText(msg, text);
    msg.className = `cp-help-text cp-license-msg${kind ? ` cp-msg-${kind}` : ''}`;
  };

  // Free state
  const keyInput = h('input', {
    class: 'cp-input',
    id: 'cp-license-key',
    attrs: { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'LTD_XXXX_XXXX', 'aria-describedby': 'cp-license-help' },
  });
  const activateBtn = h('button', { class: 'cp-btn cp-btn-primary', text: 'Activate Lifetime Pro', attrs: { type: 'button' } });
  const emailInput = h('input', { class: 'cp-input', id: 'cp-license-email', attrs: { type: 'email', autocomplete: 'email', placeholder: 'you@example.com' } });
  const resetBtn = h('button', { class: 'cp-btn cp-btn-outline', text: 'Reset all devices', attrs: { type: 'button' } });
  const resetFreeText = h('p', { text: 'Lost access to an old computer? Enter your license key above and the email you used to buy it to clear every device slot, then activate here.' });
  const resetProText = h('p', {
    class: 'cp-hidden',
    text: 'Lost access to an old computer? Clear every device slot with the email you used to buy the license. This browser is signed out too, so activate it again afterwards.',
  });
  const resetBox = h('div', { class: 'cp-notice cp-hidden', id: 'cp-license-reset', attrs: { role: 'group', 'aria-label': 'Reset all devices' } }, [
    resetFreeText,
    resetProText,
    h('label', { class: 'cp-label', text: 'Purchase email', attrs: { for: 'cp-license-email' } }),
    emailInput,
    resetBtn,
  ]);
  // Always reachable (owner QA Dec 18): a small link in both views opens the reset box.
  const resetLink = () =>
    h('button', { class: 'cp-link-btn cp-reset-link', text: 'Lost a device? Reset device slots', attrs: { type: 'button', 'aria-controls': 'cp-license-reset', 'aria-expanded': 'false' } });
  const freeResetLink = resetLink();
  const proResetLink = resetLink();
  const freeView = h('div', {}, [
    h('p', { class: 'cp-help-text', id: 'cp-license-help', text: 'Have a Lifetime Deal key? Enter it once to unlock Pro on this browser (up to your plan\'s device limit).' }),
    h('label', { class: 'cp-label', text: 'License key', attrs: { for: 'cp-license-key' } }),
    keyInput,
    activateBtn,
    freeResetLink,
  ]);

  // Pro state
  const proKey = h('strong');
  const proDevices = h('span');
  const proChecked = h('span');
  const deactivateBtn = h('button', { class: 'cp-btn cp-btn-outline', text: 'Deactivate This Device', attrs: { type: 'button' } });
  const confirmYes = h('button', { class: 'cp-btn cp-btn-danger', text: 'Deactivate', attrs: { type: 'button' } });
  const confirmNo = h('button', { class: 'cp-btn cp-btn-outline', text: 'Cancel', attrs: { type: 'button' } });
  const confirmBox = h('div', { class: 'cp-notice cp-hidden', attrs: { role: 'group', 'aria-label': 'Confirm deactivation' } }, [
    h('p', { text: 'Deactivate this browser? It goes back to the free plan and frees one device slot for another computer.' }),
    h('div', { class: 'cp-row' }, [confirmYes, confirmNo]),
  ]);
  const proView = h('div', { class: 'cp-hidden' }, [
    h('div', { class: 'cp-stat-box' }, [
      h('div', { class: 'cp-stat-row' }, [h('span', { text: 'Pro Lifetime' }), proKey]),
      h('div', { class: 'cp-stat-row' }, [h('span', { text: 'Devices used' }), proDevices]),
      h('div', { class: 'cp-stat-row' }, [h('span', { text: 'Last checked' }), proChecked]),
    ]),
    deactivateBtn,
    confirmBox,
    proResetLink,
  ]);

  const notConfigured = h('p', { class: 'cp-help-text cp-hidden', text: 'License activation is not available in this build yet.' });
  const section = h('section', { class: 'cp-license', attrs: { 'aria-labelledby': 'cp-license-title' } }, [
    h('h3', { class: 'cp-section-title', id: 'cp-license-title', text: 'Lifetime Deal License' }),
    notConfigured,
    freeView,
    proView,
    resetBox,
    msg,
  ]);

  let isPro = false;
  /** @param {boolean} open */
  function setResetOpen(open) {
    resetBox.classList.toggle('cp-hidden', !open);
    for (const link of [freeResetLink, proResetLink]) link.setAttribute('aria-expanded', String(open));
  }

  /** @param {import('../../shared/messages.js').LicenseView} v */
  function render(v) {
    notConfigured.classList.toggle('cp-hidden', v.configured);
    const pro = v.plan === 'pro';
    if (pro !== isPro) setResetOpen(false);
    isPro = pro;
    resetFreeText.classList.toggle('cp-hidden', pro);
    resetProText.classList.toggle('cp-hidden', !pro);
    if (!v.configured) setResetOpen(false);
    freeView.classList.toggle('cp-hidden', pro || !v.configured);
    proView.classList.toggle('cp-hidden', !pro);
    setText(proKey, v.maskedKey);
    setText(proDevices, `${v.devicesUsed} of ${v.deviceLimit}`);
    setText(proChecked, when(v.checkedAt));
    if (!pro && v.notice) say(v.notice, 'error');
  }

  async function refresh() {
    const r = await sendToBackground(MSG.LICENSE_GET).catch(() => null);
    if (r?.ok) render(r.data);
  }

  /**
   * @param {HTMLButtonElement} btn
   * @param {string} busyText
   * @param {() => Promise<any>} fn
   */
  async function busy(btn, busyText, fn) {
    const label = btn.textContent ?? '';
    btn.disabled = true;
    setText(btn, busyText);
    try {
      const r = await fn();
      if (!r?.ok) {
        say(r?.error ?? 'Something went wrong. Please try again.', 'error');
        return null;
      }
      return r.data;
    } catch {
      say('Something went wrong. Please try again.', 'error');
      return null;
    } finally {
      btn.disabled = false;
      setText(btn, label);
    }
  }

  activateBtn.addEventListener('click', async () => {
    const res = await busy(activateBtn, 'Activating...', () => sendToBackground(MSG.LICENSE_ACTIVATE, { key: keyInput.value }));
    if (!res) return;
    render(res.view);
    say(res.message, res.ok ? 'ok' : 'error');
    setResetOpen(res.reason === 'DEVICE_LIMIT_EXCEEDED');
    if (res.ok) {
      keyInput.value = '';
      runtime.log('Pro Lifetime activated on this browser', 'success');
    }
  });

  resetBtn.addEventListener('click', async () => {
    // Pro view: no key in the page, the service worker uses the active one.
    const key = isPro ? '' : keyInput.value;
    const res = await busy(resetBtn, 'Resetting...', () => sendToBackground(MSG.LICENSE_RESET_DEVICES, { key, email: emailInput.value }));
    if (!res) return;
    say(res.message, res.ok ? 'ok' : 'error');
    if (res.ok) {
      setResetOpen(false);
      emailInput.value = '';
      runtime.log('All license device slots were reset', 'info');
    }
  });

  for (const link of [freeResetLink, proResetLink]) {
    link.addEventListener('click', () => {
      const open = resetBox.classList.contains('cp-hidden');
      setResetOpen(open);
      if (open) emailInput.focus();
    });
  }

  deactivateBtn.addEventListener('click', () => {
    confirmBox.classList.remove('cp-hidden');
    confirmNo.focus();
  });
  confirmNo.addEventListener('click', () => {
    confirmBox.classList.add('cp-hidden');
    deactivateBtn.focus();
  });
  confirmYes.addEventListener('click', async () => {
    const res = await busy(confirmYes, 'Deactivating...', () => sendToBackground(MSG.LICENSE_DEACTIVATE));
    confirmBox.classList.add('cp-hidden');
    if (!res) return;
    render(res.view);
    say(res.message, res.reason ? 'error' : 'ok');
    runtime.log('This browser was deactivated (free plan)', 'info');
  });

  store.onChange([KEYS.LICENSE], () => void refresh());
  void refresh();
  return section;
}
