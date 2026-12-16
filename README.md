# ClosetPilot

Chrome MV3 extension for resellers: closet sharing, bulk offers with a net-profit floor, visual closet sorter, local CSV backup, BYOK AI listing optimizer and eBay sold comps on Poshmark (v1.0.0), then Mercari, eBay Seller Hub and cross-listing (v2.0.0). All automation runs in the user's browser. The only server piece is a Cloudflare Worker + KV that activates Lifetime Deal license keys and enforces device limits.

## Requirements
- Node 22 or newer, pnpm 12 (`corepack enable`)
- Chromium for e2e: `pnpm exec playwright install chromium`

## Commands (repo root)
| Command | What it does |
|---|---|
| `pnpm i --frozen-lockfile` | Install |
| `pnpm lint` | ESLint, including the project rules in [docs/RULES.md](docs/RULES.md) |
| `pnpm typecheck` | `tsc --checkJs` on extension, scripts, tests and Worker |
| `pnpm test` | Vitest unit tests (extension + Worker) |
| `pnpm build` | Bundles to `dist/closetpilot-extension/` and writes `dist/closetpilot-v<version>.zip` |
| `pnpm e2e` | Playwright: loads the unpacked build in Chromium against local fixture pages (no live sites) |
| `pnpm audit:cws` | Chrome Web Store and project checks on the build and repo |
| `pnpm --filter worker test` | Worker tests only |
| `pnpm --filter worker dev` | Run the licensing Worker locally (`seed:local` loads QA keys) |
| `pnpm --filter worker deploy` | Deploy the Worker (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)) |

Before every commit: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`. Before every PR also `pnpm e2e && pnpm audit:cws`.

Set `CP_WORKER_ORIGIN=https://<exact worker host>` for `build` and `audit:cws` once the licensing Worker is deployed. Wildcard hosts are rejected.

## Load unpacked
1. `pnpm build`
2. Open `chrome://extensions` (or `edge://extensions`), turn on Developer mode.
3. Load unpacked, select `dist/closetpilot-extension`.
4. Open a Poshmark closet page: the ClosetPilot sidebar appears on the right. The toolbar icon toggles it.

## Layout
```
extension/
  manifest.config.js   manifest source (rendered into dist/manifest.json)
  src/
    background/        service worker entry (dist: background.js)
    content/           content entries: marketplace-helpers, poshmark-engine, sidebar (+ sidebar.css), net-monitor (MAIN world)
      lib/             runtime, queue runner, pacing, waits, CAPTCHA watcher, CSV, action helpers
      sidebar/         Shadow DOM sidebar UI
    utils/             content entries: byok-client, license-client
    shared/            messages.js, storage-keys.js, messaging.js, logger.js
    selectors/         marketplace selectors (the only place selectors live)
    config/            fees and provider config
    icons/             toolbar icons (placeholders until final artwork)
worker/                Cloudflare licensing Worker
scripts/               build, audit, icon generator
tests/                 unit tests, e2e specs, fixture pages
docs/                  architecture, rules, selectors, tasks, deployment
```

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/RULES.md](docs/RULES.md), [docs/SELECTORS.md](docs/SELECTORS.md), [docs/TASKS.md](docs/TASKS.md), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
