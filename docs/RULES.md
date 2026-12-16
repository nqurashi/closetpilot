# Project rules

Each rule below is enforced by a check. If you need to break one, the check must change in the same PR with a reason.

| Rule | Enforced by |
|---|---|
| 100% client side. No analytics, telemetry, remote code, `eval`, `new Function`, string timers, remote `<script>`, `importScripts` | ESLint (`no-eval`, `no-implied-eval`, `no-new-func`), `audit:cws` code scan |
| Permissions only `storage`, `alarms`, `activeTab` (v1) plus `tabs` (v2). Anything else needs owner approval first | `audit:cws` permission allowlist |
| Host permissions are exact https origins on an allowlist; the licensing Worker host is pinned (never `*.workers.dev`); no `<all_urls>`, no `cookies` | `audit:cws` host allowlist, build rejects a wildcard `CP_WORKER_ORIGIN` |
| BYOK keys stay in `chrome.storage.local`, go only to their own provider from the service worker, are never logged and never rendered into the page | `no-console` outside `shared/logger.js`; key-literal scan; unit test that license calls send only `license_key` and `device_id` (M2); provider client tests (`ai.test.js`, `byok.test.js`: the sidebar view never holds a key, each key goes only to its own host); e2e network check |
| Never set `innerHTML` / `outerHTML` / `insertAdjacentHTML`; use `textContent` and DOM nodes | ESLint `no-restricted-properties` |
| Storage access only through `shared/storage.js`, keys only from `shared/storage-keys.js` | ESLint: `chrome.storage` allowed only in `shared/storage.js` |
| Messaging only through `shared/messaging.js`, names only from `shared/messages.js` | ESLint: `sendMessage` / `onMessage` allowed only in `shared/messaging.js`; unit test that every background message has exactly one handler |
| Scheduled and timed work in the service worker uses `chrome.alarms`, never long timers | Code review; unit tests on alarm handlers |
| Users accept a safety notice before any automation starts | Queue runner refuses to start without `cp_risk_ack`; e2e |
| Marketplace selectors live only in `extension/src/selectors/*.js` (primary + fallback + last verified date). A missing selector pauses the queue and shows a sidebar alert | ESLint: literal selectors in `querySelector*` / `closest` / `matches` allowed only in `selectors/` and the sidebar's own Shadow DOM code |
| Every automated marketplace action goes through the pacing engine (2.5 to 6.5 s jitter, 45 to 90 s break every 100 actions, daily cap, CAPTCHA stop, 429/403 circuit breaker with 15 min cooldown) | ESLint: `.click()` and `dispatchEvent` allowed only in `content/lib/actions.js` (and `download.js` for our own file link); `actions.js` may be imported only by `content/lib/queue.js`; queue and pacing unit tests |
| Money guardrail: no offer, promote or relist price with net below the user's floor is ever sent. Fee tables live only in `config/fees.js` | Unit tests that reproduce every QA worked example (`fees.test.js`); Offer to Likers decides before any click and re-checks the value read back from the offer field (e2e P1-PM-03) |
| Release builds use real pacing and the production manifest | `buildExtension` throws if a zip is requested with `paceScale` other than 1 or `harness`; unit test |
| Destructive actions (end listing, deactivate, delete, relist) need a dry-run preview and a confirm step with the count | e2e (M5, M6) |
| All injected DOM uses `cp-` ids and classes; the sidebar renders in a Shadow DOM under `#cp-sidebar-root` | e2e |
| No em dash (U+2014) anywhere: UI text, docs, comments, commits | `audit:cws` scans every committed text file |
| Package layout matches the spec file structure | build output unit test, `audit:cws` layout check |
