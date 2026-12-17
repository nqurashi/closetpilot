// Source of truth for manifest.json. scripts/build.mjs renders it into dist.
// Permissions and hosts are checked by scripts/audit-cws.mjs (see docs/RULES.md).
import { APP_NAME, STORE_NAME } from './src/config/brand.js';

export const NAME = STORE_NAME;
export const VERSION = '1.0.2';

/** Poshmark Australia closed, so only the US and Canada sites. */
export const POSHMARK_ORIGINS = ['https://poshmark.com', 'https://poshmark.ca'];

export const PROVIDER_ORIGINS = [
  'https://generativelanguage.googleapis.com',
  'https://api.openai.com',
  'https://api.anthropic.com',
];

/**
 * Local mock marketplaces from the client's test harness (`*.mock` mapped to 127.0.0.1). Used only by
 * `pnpm build:harness`; the release build refuses the harness flag, so these never reach the store.
 */
export const HARNESS_ORIGINS = ['http://poshmark.mock'];

/** The harness mock API (AI provider mocks). Harness builds call it instead of the real providers. */
export const HARNESS_API_BASE = 'http://api.mock:8787';

/**
 * Render the Phase 1 manifest.
 * @param {{ workerOrigin?: string, harness?: boolean }} [opts] workerOrigin: exact https origin of the licensing
 *   Worker. Unset until the Worker is deployed (TODO(owner): Cloudflare access, Q9); never a wildcard host.
 *   harness: test build against the local mock marketplaces instead of the real sites.
 */
export function renderManifest(opts = {}) {
  const sites = opts.harness ? HARNESS_ORIGINS : POSHMARK_ORIGINS;
  const hosts = opts.harness ? [...sites, HARNESS_API_BASE.replace(/:\d+$/, '')] : [...sites, ...PROVIDER_ORIGINS];
  if (opts.workerOrigin) hosts.push(opts.harness ? opts.workerOrigin.replace(/:\d+$/, '') : opts.workerOrigin);
  return {
    manifest_version: 3,
    name: opts.harness ? `${NAME} (HARNESS TEST BUILD)` : NAME,
    version: VERSION,
    description:
      'Automated closet sharing, bulk offers, visual sorting, local backups, and BYOK AI optimization for resellers.',
    permissions: ['storage', 'alarms', 'activeTab'],
    host_permissions: hosts.map((o) => `${o}/*`),
    background: { service_worker: 'background.js' },
    content_scripts: [
      {
        matches: sites.map((o) => `${o}/*`),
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
        matches: sites.map((o) => `${o}/*`),
        js: ['content/net-monitor.js'],
        run_at: 'document_start',
        world: 'MAIN',
      },
    ],
    action: {
      default_title: `Toggle ${APP_NAME} Sidebar`,
      default_icon: { 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' },
    },
    icons: { 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' },
  };
}
