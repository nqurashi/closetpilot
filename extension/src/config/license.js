// Licensing Worker location. Set at build time with CP_WORKER_ORIGIN (exact https origin, pinned in the manifest).
// TODO(owner): the production Worker host, after Cloudflare access (Q9).

/** @type {string} */
export const WORKER_ORIGIN = typeof __CP_WORKER_ORIGIN__ === 'string' ? __CP_WORKER_ORIGIN__ : '';

export const LICENSE_PATHS = Object.freeze({
  activate: '/api/v1/license/activate',
  deactivate: '/api/v1/license/deactivate',
  resetDevices: '/api/v1/license/reset-devices',
});

/** Silent re-check interval (LIC-09). */
export const REVERIFY_MINUTES = 24 * 60;
export const REQUEST_TIMEOUT_MS = 15_000;
