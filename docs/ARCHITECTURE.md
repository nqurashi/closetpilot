# Architecture

## Runtime pieces
- **Service worker** (`background.js`): message router on one contract (`shared/messages.js`), BYOK provider clients (Gemini, OpenAI, Anthropic, 2Captcha), license calls, alarms (midnight reset, 24 h re-verify, scheduled sharing, cooldown end), toolbar toggle. Provider keys never leave it except to their own provider host.
- **Content scripts** (isolated world, classic IIFE bundles, loaded in this order): `utils/byok-client.js`, `utils/license-client.js`, `content/marketplace-helpers.js`, `content/poshmark-engine.js`, `content/sidebar.js`, plus `content/sidebar.css` for injected `cp-` elements on the page.
- **Sidebar**: Shadow DOM under `#cp-sidebar-root`, so marketplace CSS cannot reach it and its CSS cannot leak out.
- **Licensing Worker** (`worker/`): activate, deactivate, reset devices, webhook provisioning on Cloudflare KV.

## Build
`scripts/lib/build.mjs` bundles each entry with esbuild (target Chrome 120, IIFE, no source maps, not minified so store review can read it), copies static files, renders `manifest.json` from `extension/manifest.config.js` and zips the result. Shared modules are bundled into each entry, so there is no runtime module loading and no remote code.

## Testing
- **Unit** (Vitest, jsdom): logic, helpers, fees, build output, audit checks, lint rules.
- **e2e** (Playwright): launches Chromium with the unpacked build. Marketplace hosts are routed to `tests/fixtures/<marketplace>/*.html`; every other request is aborted, so tests never reach live sites. Fixtures marked SYNTHETIC are replaced with captured real markup once test accounts are available.
- **Store audit** (`pnpm audit:cws`): permission and host allowlist, no remote or dynamic code, no key literals, required file layout, zip matches build, no em dash in any committed text file.

## Milestones
See [TASKS.md](TASKS.md).
