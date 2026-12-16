// Toolbar badge: the permission-free stand-in for desktop notifications (SOURCE_REVIEW S19, owner Q10).

/**
 * @param {string} text
 * @param {string} color
 */
export async function setGlobalBadge(text, color) {
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
}

/**
 * @param {number | undefined} tabId
 * @param {boolean} active
 */
export async function setCaptchaBadge(tabId, active) {
  if (tabId === undefined) return;
  await chrome.action.setBadgeBackgroundColor({ tabId, color: '#f59e0b' });
  await chrome.action.setBadgeText({ tabId, text: active ? '!' : '' });
}
