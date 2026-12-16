// Copy text from the sidebar: the async clipboard API where the page allows it, else a selection copy
// from the field that shows the same text.

/**
 * @param {string} text
 * @param {HTMLInputElement | HTMLTextAreaElement} field box holding the same text (selection fallback)
 * @returns {Promise<boolean>}
 */
export async function copyText(text, field) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection copy
  }
  field.focus();
  field.select();
  // Deprecated but still the only option on insecure pages (local test harness).
  const ok = document.execCommand('copy');
  field.setSelectionRange(field.value.length, field.value.length);
  return ok;
}
