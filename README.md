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
| `pnpm build:harness` | Test build for the client's local mock marketplaces (`dist/harness-extension`, never shipped) |
| `pnpm harness:e2e` | Our build against the mock harness: `CP_HARNESS_DIR=/path/to/mock-harness pnpm harness:e2e` |
| `pnpm --filter worker test` | Worker tests only |
| `pnpm --filter worker dev` | Run the licensing Worker locally (`seed:local` loads QA keys) |
| `pnpm --filter worker deploy` | Deploy the Worker (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)) |

CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit, build, `audit:cws` and e2e on every push and PR. Pushing a `v*` tag runs `.github/workflows/release.yml`, which attaches the store zip to a GitHub Release (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

Before every commit: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`. Before every PR also `pnpm e2e && pnpm audit:cws`.

`pnpm build` needs `CP_WORKER_ORIGIN=https://<exact worker host>` (also pass it to `audit:cws`): it refuses to make a store zip without the licensing host. Wildcard hosts are rejected. Until the Worker is deployed, use a test host for local builds, for example `CP_WORKER_ORIGIN=https://license.closetpilot.test pnpm build`.

## Load unpacked
1. `CP_WORKER_ORIGIN=https://<worker host> pnpm build`
2. Open `chrome://extensions` (or `edge://extensions`), turn on Developer mode.
3. Load unpacked, select `dist/closetpilot-extension`.
4. Open a Poshmark closet page: the ClosetPilot sidebar appears on the right. The toolbar icon toggles it; on any other site it opens Poshmark in a new tab.

The product name shown to users lives in one place, `extension/src/config/brand.js` (`APP_NAME`): the manifest, toolbar title, sidebar, messages, Diagnostics report and the Worker's thank-you page all read it.

Microsoft Edge uses the same package: load it unpacked from `edge://extensions` (Developer mode) and run the same steps.

## AI optimizer and sold comps (bring your own key)
1. Sidebar, tab **BYOK & Key**: pick Google Gemini (free key, no card), OpenAI or Anthropic, paste your key, press **Save & Verify**. The key is checked with a 1-token request and shows "Verified & Ready".
2. Open a Poshmark listing or its Edit listing page. Press **Optimize with AI** (on the page or in the **AI** tab). Edit the suggested title (max 80 characters) and description if you like.
3. On the Edit listing page press **Apply to Listing Form**, check the form, then press Poshmark's own Save. ClosetPilot never saves for you. On a listing page use **Copy Title** / **Copy Description**.
4. **Check eBay Sold Comps** opens eBay sold listings for the title in a new tab.
5. CAPTCHAs are never solved automatically: when one appears during a run, the run pauses with a chime, you solve it on the page, and it resumes by itself.

Keys stay in `chrome.storage.local` and go only to their own provider from the service worker. See [docs/PRIVACY.md](docs/PRIVACY.md).

## Try it on the mock marketplaces (no real account)
1. In the client's mock harness folder: `node server.js` (Poshmark mock on `http://poshmark.mock:8080`).
2. Here: `pnpm build:harness` (add `CP_HARNESS_PACE=0.1` for 10x faster waits during a quick look; keep 1 to check real pacing).
3. Start Chrome with the harness launcher and this build: `./scripts/launch-chrome.sh /absolute/path/to/dist/harness-extension` (it maps `*.mock` to 127.0.0.1).
4. Open `http://poshmark.mock:8080/closet/mockcloset`, accept the safety notice, use the Automate tab. The MOCK panel (bottom left) injects CAPTCHAs, rate limits and broken selectors.
5. AI: the harness build sends provider calls to the harness mock API (`http://api.mock:8787`) instead of the real providers. Any key of 10 or more characters works; a key containing `bad` is rejected, one containing `zero` reports no credit. Try it on `http://poshmark.mock:8080/listing/pm-001/edit`.

## Layout
```
extension/
  manifest.config.js   manifest source (rendered into dist/manifest.json)
  src/
    background/        service worker entry (dist: background.js)
    content/           content entries: marketplace-helpers, poshmark-engine, sidebar (+ sidebar.css), net-monitor (MAIN world)
      lib/             runtime, queue runner, pacing, waits, CAPTCHA watcher, CSV, action helpers
      poshmark/        closet reading (lazy load, scrape), queue jobs (share, party, Offer to Likers, AI apply), listing scraper, in-page listing buttons
      sidebar/         Shadow DOM sidebar UI, Poshmark tools, Visual Closet Sorter, sharing settings
    utils/             content entries: byok-client (AI settings, AI tab, CAPTCHA key), license-client
    shared/            messages.js, storage-keys.js, messaging.js, logger.js
    selectors/         marketplace selectors (the only place selectors live)
    config/            fees and provider config
    icons/             toolbar icons (placeholders until final artwork)
worker/                Cloudflare licensing Worker
scripts/               build, audit, icon generator
tests/                 unit tests, e2e specs, fixture pages
docs/                  architecture, rules, selectors, tasks, deployment, privacy, store listing
```

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/RULES.md](docs/RULES.md), [docs/SELECTORS.md](docs/SELECTORS.md), [docs/TASKS.md](docs/TASKS.md), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/PRIVACY.md](docs/PRIVACY.md), [docs/STORE.md](docs/STORE.md).
