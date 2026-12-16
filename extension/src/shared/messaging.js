// The only module allowed to call chrome.runtime / chrome.tabs messaging APIs.
import { MSG } from './messages.js';

/**
 * Send a message to the service worker and resolve with its reply.
 * @param {string} type one of MSG
 * @param {Record<string, unknown>} [payload]
 * @returns {Promise<any>}
 */
export function sendToBackground(type, payload = {}) {
  return chrome.runtime.sendMessage({ type, payload });
}

/**
 * Send a message to a content script in a tab.
 * @param {number} tabId
 * @param {string} type
 * @param {Record<string, unknown>} [payload]
 */
export function sendToTab(tabId, type, payload = {}) {
  return chrome.tabs.sendMessage(tabId, { type, payload });
}

/**
 * Register a message handler map. Handlers may be async; their result is the reply.
 * Unknown types get `{ ok: false, error: 'unknown_message' }` so callers never hang.
 * @param {Record<string, (payload: any, sender: chrome.runtime.MessageSender) => unknown>} handlers
 */
export function onMessages(handlers) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const handler = msg && typeof msg.type === 'string' ? handlers[msg.type] : undefined;
    if (!handler) {
      sendResponse({ ok: false, error: 'unknown_message' });
      return false;
    }
    Promise.resolve()
      .then(() => handler(msg.payload ?? {}, sender))
      .then(
        (data) => sendResponse({ ok: true, data }),
        (err) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      );
    return true;
  });
}

/**
 * Listen for one message type without replying to others (safe when several content scripts listen).
 * @param {string} type
 * @param {(payload: any, sender: chrome.runtime.MessageSender) => void} handler
 */
export function onMessageType(type, handler) {
  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (msg && msg.type === type) handler(msg.payload ?? {}, sender);
    return false;
  });
}

export { MSG };
