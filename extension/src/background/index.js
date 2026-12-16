// MV3 service worker entry (dist: background.js). M1 adds the router, alarms and provider clients.
import { MSG, onMessages, sendToTab } from '../shared/messaging.js';

onMessages({
  [MSG.PING]: () => ({ pong: true, version: chrome.runtime.getManifest().version }),
});

chrome.action.onClicked.addListener((tab) => {
  if (tab.id !== undefined) {
    sendToTab(tab.id, MSG.TOGGLE_SIDEBAR).catch(() => {
      // No content script on this tab (not a supported marketplace page): nothing to toggle.
    });
  }
});
