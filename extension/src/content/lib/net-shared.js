// Shared between the MAIN-world net monitor and the isolated-world listener.

export const NET_EVENT_TAG = 'cp-net-status';

/** @param {number} status */
export function isWatchedStatus(status) {
  return status === 429 || status === 403;
}

/**
 * Listen for reports from the MAIN-world monitor. Only same-window, same-origin, well-formed messages count.
 * @param {(status: number, host: string) => void} fn
 * @returns {() => void}
 */
export function listenNetStatus(fn) {
  /** @param {MessageEvent} e */
  const onMsg = (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.tag !== NET_EVENT_TAG || typeof d.status !== 'number' || !isWatchedStatus(d.status)) return;
    fn(d.status, typeof d.host === 'string' ? d.host : '');
  };
  window.addEventListener('message', onMsg);
  return () => window.removeEventListener('message', onMsg);
}
