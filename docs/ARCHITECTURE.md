# Architecture

## Runtime pieces
- **Service worker** (`background.js`, source `extension/src/background/`): one message router on one contract (`shared/messages.js`). Owns the daily share counter (`usage.js`, serialised with a lock so tabs cannot race past the cap, reset at local midnight by alarm and on the first read of a new day), the rate-limit circuit breaker (`circuit.js`, 15 minute cooldown, alarm to clear) and the toolbar badge (`badge.js`). Later: BYOK provider clients, license calls. Every listener is registered at top level so Chrome can wake the worker for it.
- **Content scripts, isolated world** (classic IIFE bundles, in this order): `utils/byok-client.js`, `utils/license-client.js`, `content/marketplace-helpers.js`, `content/poshmark-engine.js`, `content/sidebar.js`, plus `content/sidebar.css` for injected `cp-` elements.
  - `marketplace-helpers.js` creates the per-tab **runtime** (`content/lib/runtime.js`) and puts it on `globalThis.ClosetPilot.runtime` (isolated world only: page scripts cannot see it). The engine and sidebar bundles use that one instance.
  - The **queue runner** (`content/lib/queue.js`) runs every bulk marketplace action. Engines pass a job (`items` + `process(item, ctx)`); the runner applies the 2.5 to 6.5 s bell-shaped jitter, the 45 to 90 s break every 100 actions with a countdown, the daily cap (via the service worker), CAPTCHA pause and auto resume, the circuit breaker, missing-selector pause with a named alert, and Stop. Engines can only click or type through `ctx.click` / `ctx.setValue`; lint forbids importing the action helpers anywhere else. Run state is saved after every item; a run cut off by a reload shows as interrupted.
  - **Selectors** live in `extension/src/selectors/` (see [SELECTORS.md](SELECTORS.md)). Waits use a MutationObserver (`content/lib/dom.js`).
  - The **sidebar** (`content/sidebar/`) renders in an open Shadow DOM on a `<cp-sidebar id="cp-sidebar-root">` host appended to `<html>`, with the host's position set inline with `!important`. It re-attaches itself if a SPA removes it, so there is never a duplicate. Feature sections from engines register in `globalThis.ClosetPilot.features` (`{ tab, order, render(runtime) }`).
- **Content script, MAIN world** (`content/net-monitor.js`, `document_start`): wraps `fetch` and `XMLHttpRequest` and posts only the status code and host of same-origin 429/403 responses. A 429 always trips the breaker; a 403 only while automation runs.
- **Licensing Worker** (`worker/`): activate, deactivate, reset devices, webhook provisioning on Cloudflare KV (M2).

## State
All persistent state is in `chrome.storage.local` under the keys in `shared/storage-keys.js` (cp_ prefix, defaults, schema version). Notable keys: `cp_usage` (local date + shares), `cp_queue` (current or last run), `cp_activity` (last 200 feed entries), `cp_circuit` (cooldown end), `cp_risk_ack` (safety notice accepted), `cp_ui` (tab, minimized). Alarms: `cp_midnight_reset`, `cp_circuit_end` (`shared/alarms.js`).

## Build
`scripts/lib/build.mjs` bundles each entry with esbuild (target Chrome 120, IIFE, no source maps, not minified so store review can read it), copies static files, renders `manifest.json` from `extension/manifest.config.js` and zips the result. Shared modules are bundled into each entry, so there is no runtime module loading and no remote code.

## Testing
- **Unit** (Vitest, jsdom): pacing statistics, queue runner safety stops (cap, Stop, CAPTCHA, breaker, missing selector, errors, other-tab lock, recovery), usage counter and midnight reset, circuit breaker, message contract, storage schema, selectors, CSV, sidebar rendering, runtime integration against the real service worker handlers, build output, audit checks, lint rules.
- **e2e** (Playwright): Chromium with the unpacked build. Marketplace hosts are routed to `tests/fixtures/<marketplace>/*.html`; `/__status/<code>` answers with that HTTP status; every other request is aborted, so tests never reach live sites. Covers injection, style isolation on a hostile page, SPA navigation, toggle, axe accessibility, safety notice, rate-limit banner across tabs, diagnostics, service worker wake after stop, network allowlist. Fixtures marked SYNTHETIC are replaced with captured real markup once test accounts are available.
- **Store audit** (`pnpm audit:cws`): permission and host allowlist, no remote or dynamic code, no key literals, required file layout, zip matches build, no em dash in any committed text file.

## Milestones
See [TASKS.md](TASKS.md).
