# Deployment

## Licensing Worker (Cloudflare Workers + KV)

The Worker is the only ClosetPilot server. It stores one KV record per license key and answers four routes:

| Route | Method | Caller | Purpose |
|---|---|---|---|
| `/api/v1/license/activate` | POST | extension | Bind a device to a key (device limit enforced) |
| `/api/v1/license/deactivate` | POST | extension | Free this device's slot |
| `/api/v1/license/reset-devices` | POST | extension | Clear all devices on a key (used from the device-limit screen) |
| `/api/v1/webhook/provision` | POST | checkout provider | Create a key after purchase, or refund/revoke one. Needs `Authorization: Bearer <WEBHOOK_SECRET_TOKEN>` |
| `/health` | GET | anyone | Liveness check |

The extension sends only `{ license_key, device_id }`. It never sends BYOK keys, email or browsing data. CORS headers are sent only to browser-extension origins. Each isolate rate-limits license calls to 30 per minute per IP, and request bodies are capped at 4 KB.

### First deploy (owner's Cloudflare account)
1. `cd worker && npx wrangler login`
2. `npx wrangler kv namespace create LICENSE_KV`, then paste the returned id into `worker/wrangler.toml` (replace the placeholder id).
3. `npx wrangler secret put WEBHOOK_SECRET_TOKEN` (a long random value; give the same value to the checkout provider's webhook settings).
4. `pnpm --filter worker deploy:dry` (bundle check), then `pnpm --filter worker deploy`.
5. Note the exact Worker origin, for example `https://closetpilot-license.<account>.workers.dev` or a custom domain.
6. Build the extension against it: `CP_WORKER_ORIGIN=https://<exact host> pnpm build && CP_WORKER_ORIGIN=https://<exact host> pnpm audit:cws`. The host is pinned in `host_permissions`; wildcard hosts are rejected by the build.

### QA keys
`pnpm --filter worker seed` writes `worker/seed/qa-keys.json` (git-ignored) with the QA plan keys `LTD_VALID_3DEV`, `LTD_FULL_3DEV` (3 of 3 devices used) and `LTD_REFUNDED` (suspended).
- Local: `pnpm --filter worker seed:local`, then `pnpm --filter worker dev`.
- Staging only: `npx wrangler kv bulk put --binding LICENSE_KV seed/qa-keys.json --remote`. Never load QA keys into production KV.

### Webhook payloads
- Purchase: `{ "action": "activate", "email": "buyer@example.com", "plan_id": "tier_1" }` (optional `license_key` in `LTD_...` format). Plans: `tier_1` 3 devices, `tier_2` 10, `tier_3` 25. A repeat for an existing key is a no-op, so provider retries are safe.
- Refund or chargeback: `{ "action": "refund", "license_key": "LTD_..." }` or `"action": "revoke"`. The extension drops to Free at its next daily re-check.

TODO(owner): the checkout provider (and its signature format, if it does not support a bearer token) and the purchase URL in `extension/src/config/product.js`.

## Extension
1. `CP_WORKER_ORIGIN=https://<exact host> pnpm build`
2. `CP_WORKER_ORIGIN=https://<exact host> pnpm audit:cws`
3. Upload `dist/closetpilot-v<version>.zip` to the Chrome Web Store dashboard (owner's developer account). Listing text, permission justifications and data disclosures: [STORE.md](STORE.md). Privacy policy: [PRIVACY.md](PRIVACY.md) (host it at a public URL).
4. Tag the release: `git tag v<version> && git push origin v<version>`. The **Release** workflow (`.github/workflows/release.yml`) then runs every check (lint, typecheck, unit, build, `audit:cws`, e2e), confirms the tag matches the manifest version and attaches `closetpilot-v<version>.zip` to a GitHub Release. Set the repository variable `CP_WORKER_ORIGIN` (Settings > Secrets and variables > Actions > Variables) to the exact Worker origin first; without it the release is marked as a pre-release because license activation cannot work. To rebuild an existing tag, run the workflow by hand (Actions > Release > Run workflow) with the tag; `dry_run` (on by default) builds and uploads the zip as a workflow artifact without creating a release.

The release build always calls the real provider hosts (`__CP_API_BASE__` is empty). Only `pnpm build:harness` points them at the harness mock API, and a release zip with the harness flag is refused.
