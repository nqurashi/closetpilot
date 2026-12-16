// eBay sold comps lookup (AI-09): sold and completed listings for a title.

export const COMPS_BASE = 'https://www.ebay.com/sch/i.html';

/**
 * @param {string} title listing title
 * @returns {string} the search URL, or '' when there is nothing to search for
 */
export function soldCompsUrl(title) {
  const q = String(title ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
  if (!q) return '';
  const params = new URLSearchParams({ _nkw: q, LH_Sold: '1', LH_Complete: '1' });
  return `${COMPS_BASE}?${params.toString()}`;
}
