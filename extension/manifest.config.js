// Source of truth for manifest.json. scripts/build.mjs renders it into dist.
// Permissions and hosts are checked by scripts/audit-cws.mjs (see docs/RULES.md).

export const NAME = 'ClosetPilot - Reseller Automation & AI Suite';
export const VERSION = '1.0.0';

export const POSHMARK_ORIGINS = ['https://poshmark.com', 'https://poshmark.ca', 'https://poshmark.com.au'];

export const PROVIDER_ORIGINS = [
  'https://generativelanguage.googleapis.com',
  'https://api.openai.com',
  'https://api.anthropic.com',
  'https://api.2captcha.com',
];

/**
 * Render the Phase 1 manifest.
 * @param {{ workerOrigin?: string }} [opts] workerOrigin: exact https origin of the licensing Worker.
 *   Unset until the Worker is deployed (TODO(owner): Cloudflare access, Q9); never a wildcard host.
 */
export function renderManifest(opts = {}) {
  const hosts = [...POSHMARK_ORIGINS, ...PROVIDER_ORIGINS];
  if (opts.workerOrigin) hosts.push(opts.workerOrigin);
  return {
    manifest_version: 3,
    name: NAME,
    version: VERSION,
    description:
      'Automated closet sharing, bulk offers, visual sorting, local backups, and BYOK AI optimization for resellers.',
    permissions: ['storage', 'alarms', 'activeTab'],
    host_permissions: hosts.map((o) => `${o}/*`),
    background: { service_worker: 'background.js' },
    content_scripts: [
      {
        matches: POSHMARK_ORIGINS.map((o) => `${o}/*`),
        js: [
          'utils/byok-client.js',
          'utils/license-client.js',
          'content/marketplace-helpers.js',
          'content/poshmark-engine.js',
          'content/sidebar.js',
        ],
        css: ['content/sidebar.css'],
        run_at: 'document_idle',
      },
      {
        // Reports only 429/403 status codes of the marketplace's own requests to the circuit breaker (PACE-09).
        matches: POSHMARK_ORIGINS.map((o) => `${o}/*`),
        js: ['content/net-monitor.js'],
        run_at: 'document_start',
        world: 'MAIN',
      },
    ],
    action: {
      default_title: 'Toggle ClosetPilot Sidebar',
      default_icon: { 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' },
    },
    icons: { 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' },
  };
}
