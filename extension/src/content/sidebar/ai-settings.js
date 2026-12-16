// "AI & CAPTCHA keys (BYOK)" section in the BYOK & Key tab (AI-01, AI-02, AI-04, AI-05, AI-11).
// A key leaves this panel once, in the Save message, and the field is cleared at once. Nothing key-related ever
// comes back: the service worker answers with status only.
import * as byok from '../lib/byok.js';
import { h, setText } from './h.js';

/** @param {number} ts */
const when = (ts) => (ts ? new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');

/**
 * @param {import('../lib/runtime.js').Runtime} runtime
 * @returns {HTMLElement}
 */
export function aiSettingsSection(runtime) {
  /** @type {import('../lib/byok.js').AiView | null} */
  let view = null;
  let busy = false;

  // ---------- provider choice ----------
  const radios = h('div', { class: 'cp-provider-list', attrs: { role: 'radiogroup', 'aria-labelledby': 'cp-ai-provider-label' } });
  /** @type {Record<string, { input: HTMLInputElement, state: HTMLElement }>} */
  const rows = {};

  const keyLabel = h('label', { class: 'cp-label', attrs: { for: 'cp-ai-key' } });
  const keyInput = h('input', {
    class: 'cp-input',
    id: 'cp-ai-key',
    attrs: { type: 'password', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'cp-ai-key-help' },
  });
  const keyLink = h('a', { class: 'cp-link', attrs: { target: '_blank', rel: 'noopener noreferrer' } });
  const saveBtn = h('button', { class: 'cp-btn cp-btn-primary', text: 'Save & Verify', attrs: { type: 'button' } });
  const removeBtn = h('button', { class: 'cp-btn cp-btn-outline cp-hidden', text: 'Remove key', attrs: { type: 'button' } });
  const aiBadge = h('span', { class: 'cp-hidden' });
  const aiMsg = h('p', { class: 'cp-help-text', attrs: { role: 'status', 'aria-live': 'polite' } });

  // ---------- 2Captcha ----------
  const capInput = h('input', {
    class: 'cp-input',
    id: 'cp-captcha-key',
    attrs: { type: 'password', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'cp-captcha-help' },
  });
  const capSave = h('button', { class: 'cp-btn cp-btn-primary', text: 'Save & Check Balance', attrs: { type: 'button' } });
  const capRemove = h('button', { class: 'cp-btn cp-btn-outline cp-hidden', text: 'Remove key', attrs: { type: 'button' } });
  const capBadge = h('span', { class: 'cp-hidden' });
  const capMsg = h('p', { class: 'cp-help-text', attrs: { role: 'status', 'aria-live': 'polite' } });
  const capLink = h('a', { class: 'cp-link', text: 'Get a 2Captcha key', attrs: { href: 'https://2captcha.com/enterpage', target: '_blank', rel: 'noopener noreferrer' } });

  const section = h('section', { class: 'cp-ai-settings', attrs: { 'aria-labelledby': 'cp-ai-settings-title' } }, [
    h('h3', { class: 'cp-section-title', id: 'cp-ai-settings-title', text: 'AI & CAPTCHA Keys (BYOK)' }),
    h('p', {
      class: 'cp-help-text',
      text: 'Use your own key. It is stored only in this browser and sent only to the provider you choose, never to ClosetPilot.',
    }),
    h('p', { class: 'cp-label', id: 'cp-ai-provider-label', text: 'AI provider' }),
    radios,
    h('div', { class: 'cp-key-box' }, [
      keyLink,
      keyLabel,
      keyInput,
      h('p', { class: 'cp-help-text', id: 'cp-ai-key-help', text: 'Paste the key, then Save & Verify. ClosetPilot sends one tiny test request.' }),
      h('div', { class: 'cp-row' }, [saveBtn, removeBtn]),
      aiBadge,
      aiMsg,
    ]),
    h('h4', { class: 'cp-subsection-title', text: '2Captcha (optional)' }),
    h('p', {
      class: 'cp-help-text',
      id: 'cp-captcha-help',
      text: 'Solves CAPTCHAs during automation so a run can continue by itself. Without a key, automation pauses for you to solve them.',
    }),
    capLink,
    h('label', { class: 'cp-label', text: '2Captcha API key', attrs: { for: 'cp-captcha-key' } }),
    capInput,
    h('div', { class: 'cp-row' }, [capSave, capRemove]),
    capBadge,
    capMsg,
  ]);

  /** @param {HTMLElement} el @param {string} text @param {'ok' | 'error' | ''} kind */
  function say(el, text, kind) {
    setText(el, text);
    el.className = `cp-help-text${kind ? ` cp-msg-${kind}` : ''}`;
  }

  /** @param {HTMLElement} badge @param {boolean} saved @param {boolean} verified */
  function setBadge(badge, saved, verified) {
    badge.className = saved ? `cp-pill ${verified ? 'cp-pill-ok' : 'cp-pill-warn'}` : 'cp-hidden';
    setText(badge, verified ? 'Verified & Ready' : 'Not verified');
  }

  function selected() {
    return view?.providers.find((p) => p.id === view?.provider) ?? view?.providers[0] ?? null;
  }

  /** @param {import('../lib/byok.js').AiView} v */
  function render(v) {
    view = v;
    if (radios.childElementCount === 0) {
      for (const p of v.providers) {
        const input = h('input', { id: `cp-ai-provider-${p.id}`, attrs: { type: 'radio', name: 'cp-ai-provider', value: p.id } });
        input.addEventListener('change', () => void choose(p.id));
        const state = h('span', { class: 'cp-provider-state' });
        rows[p.id] = { input, state };
        radios.append(
          h('label', { class: `cp-provider${p.recommended ? ' cp-provider-recommended' : ''}`, attrs: { for: `cp-ai-provider-${p.id}` } }, [
            input,
            h('span', { class: 'cp-provider-body' }, [
              h('span', { class: 'cp-provider-name' }, [h('strong', { text: p.label }), ' ', h('span', { class: 'cp-muted', text: p.model })]),
              p.recommended ? h('span', { class: 'cp-recommended', text: p.recommended }) : null,
              state,
            ]),
          ]),
        );
      }
    }
    for (const p of v.providers) {
      const r = rows[p.id];
      if (!r) continue;
      r.input.checked = p.id === v.provider;
      setText(r.state, p.verified ? 'Verified & Ready' : p.saved ? 'Key saved, not verified' : 'No key yet');
      r.state.className = `cp-provider-state ${p.verified ? 'cp-ok' : p.saved ? 'cp-bad' : 'cp-muted'}`;
    }
    const sel = selected();
    if (sel) {
      setText(keyLabel, `${sel.label} API key`);
      setText(keyLink, sel.recommended ? `Get a free ${sel.label} API key` : `Get your ${sel.label} API key`);
      keyLink.setAttribute('href', sel.keyUrl);
      keyInput.placeholder = sel.saved ? 'Key saved. Paste a new key to replace it.' : sel.keyHint;
      removeBtn.classList.toggle('cp-hidden', !sel.saved);
      setBadge(aiBadge, sel.saved, sel.verified);
      if (sel.saved && !sel.verified && sel.error && !busy) say(aiMsg, sel.error, 'error');
      else if (!busy && !aiMsg.textContent) say(aiMsg, '', '');
    }
    const c = v.captcha;
    capInput.placeholder = c.saved ? 'Key saved. Paste a new key to replace it.' : '32 letters and digits';
    capRemove.classList.toggle('cp-hidden', !c.saved);
    setBadge(capBadge, c.saved, c.verified);
    if (c.saved && c.verified && c.balance !== null && !capMsg.textContent) say(capMsg, `Balance: $${c.balance.toFixed(2)} (checked ${when(c.checkedAt)}).`, 'ok');
    if (c.saved && c.error && !capMsg.textContent) say(capMsg, c.error, 'error');
  }

  /** @param {HTMLButtonElement[]} btns @param {boolean} on */
  function lock(btns, on) {
    busy = on;
    for (const b of btns) b.disabled = on;
  }

  /** @param {string} id */
  async function choose(id) {
    say(aiMsg, '', '');
    try {
      const r = await byok.setProvider(id);
      render(r.view);
    } catch (e) {
      say(aiMsg, e instanceof Error ? e.message : String(e), 'error');
    }
  }

  async function saveAi() {
    const sel = selected();
    const key = keyInput.value.trim();
    if (!sel) return;
    if (!key) {
      say(aiMsg, `Paste your ${sel.label} key first.`, 'error');
      keyInput.focus();
      return;
    }
    keyInput.value = '';
    lock([saveBtn, removeBtn], true);
    say(aiMsg, `Checking the key with ${sel.label}...`, '');
    try {
      const r = await byok.saveAiKey(sel.id, key);
      busy = false;
      say(aiMsg, r.message, r.ok ? 'ok' : 'error');
      render(r.view);
      runtime.log(r.ok ? `${sel.label} key verified` : `${sel.label} key check failed`, r.ok ? 'success' : 'warn');
    } catch (e) {
      say(aiMsg, e instanceof Error ? e.message : String(e), 'error');
    } finally {
      lock([saveBtn, removeBtn], false);
    }
  }
  saveBtn.addEventListener('click', () => void saveAi());
  keyInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !busy) void saveAi();
  });

  removeBtn.addEventListener('click', async () => {
    const sel = selected();
    if (!sel) return;
    lock([saveBtn, removeBtn], true);
    try {
      const r = await byok.removeAiKey(sel.id);
      busy = false;
      say(aiMsg, r.message, 'ok');
      render(r.view);
    } catch (e) {
      say(aiMsg, e instanceof Error ? e.message : String(e), 'error');
    } finally {
      lock([saveBtn, removeBtn], false);
    }
  });

  async function saveCaptcha() {
    const key = capInput.value.trim();
    if (!key) {
      say(capMsg, 'Paste your 2Captcha key first.', 'error');
      capInput.focus();
      return;
    }
    capInput.value = '';
    lock([capSave, capRemove], true);
    say(capMsg, 'Checking the key with 2Captcha...', '');
    try {
      const r = await byok.saveCaptchaKey(key);
      busy = false;
      say(capMsg, r.message, r.ok ? 'ok' : 'error');
      render(r.view);
    } catch (e) {
      say(capMsg, e instanceof Error ? e.message : String(e), 'error');
    } finally {
      lock([capSave, capRemove], false);
    }
  }
  capSave.addEventListener('click', () => void saveCaptcha());
  capInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !busy) void saveCaptcha();
  });

  capRemove.addEventListener('click', async () => {
    lock([capSave, capRemove], true);
    try {
      const r = await byok.removeCaptchaKey();
      busy = false;
      say(capMsg, r.message, 'ok');
      render(r.view);
    } catch (e) {
      say(capMsg, e instanceof Error ? e.message : String(e), 'error');
    } finally {
      lock([capSave, capRemove], false);
    }
  });

  byok
    .getAiView()
    .then(render)
    .catch((e) => say(aiMsg, e instanceof Error ? e.message : String(e), 'error'));

  return section;
}
