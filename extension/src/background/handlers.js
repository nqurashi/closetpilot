// Service worker message handlers, keyed by message name. Kept free of listener registration so tests can import it.
import { MSG } from '../shared/messages.js';
import { trip } from './circuit.js';
import { setCaptchaBadge } from './badge.js';
import { consume, getUsage } from './usage.js';
import { activate, deactivate, getView, resetDevices } from './license.js';
import { consumeCsv } from './csv-quota.js';
import {
  getAiView,
  openComps,
  optimize,
  removeAiKey,
  removeCaptchaKey,
  saveAiKey,
  saveCaptchaKey,
  setProvider,
  solveCaptcha,
} from './byok.js';

/** @type {Record<string, (payload: any, sender: chrome.runtime.MessageSender) => unknown>} */
export const handlers = {
  [MSG.PING]: () => ({ pong: true, version: chrome.runtime.getManifest().version }),
  [MSG.USAGE_GET]: () => getUsage(),
  [MSG.USAGE_CONSUME]: (p) => consume(typeof p.count === 'number' ? p.count : 1),
  [MSG.CIRCUIT_TRIP]: (p) => trip(p),
  [MSG.CAPTCHA_ALERT]: async (p, sender) => {
    await setCaptchaBadge(sender.tab?.id, Boolean(p.active));
    return { ok: true };
  },
  [MSG.LICENSE_GET]: () => getView(),
  [MSG.LICENSE_ACTIVATE]: (p) => activate(String(p.key ?? '')),
  [MSG.LICENSE_DEACTIVATE]: () => deactivate(),
  [MSG.LICENSE_RESET_DEVICES]: (p) => resetDevices(String(p.key ?? ''), String(p.email ?? '')),
  [MSG.CSV_CONSUME]: () => consumeCsv(),
  [MSG.AI_SETTINGS_GET]: () => getAiView(),
  [MSG.AI_PROVIDER_SET]: (p) => setProvider(p.provider),
  [MSG.AI_KEY_SAVE]: (p) => saveAiKey(p.provider, p.key),
  [MSG.AI_KEY_REMOVE]: (p) => removeAiKey(p.provider),
  [MSG.AI_OPTIMIZE]: (p) => optimize(p),
  [MSG.CAPTCHA_KEY_SAVE]: (p) => saveCaptchaKey(p.key),
  [MSG.CAPTCHA_KEY_REMOVE]: () => removeCaptchaKey(),
  [MSG.CAPTCHA_SOLVE]: (p, sender) => solveCaptcha(p, sender),
  [MSG.COMPS_OPEN]: (p, sender) => openComps(p, sender),
};
