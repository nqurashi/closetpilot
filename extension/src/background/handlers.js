// Service worker message handlers, keyed by message name. Kept free of listener registration so tests can import it.
import { MSG } from '../shared/messages.js';
import { trip } from './circuit.js';
import { setCaptchaBadge } from './badge.js';
import { consume, getUsage } from './usage.js';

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
};
