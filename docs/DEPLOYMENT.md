# Deployment

## Licensing Worker (Cloudflare Workers + KV)

The Worker is the only ClosetPilot server. It stores one KV record per license key and answers these routes:

| Route | Method | Caller | Purpose |
|---|---|---|---|
| `/api/v1/license/activate` | POST | extension | Bind a device to a key (device limit enforced) |
| `/api/v1/license/deactivate` | POST | extension | Free this device's slot |
| `/api/v1/license/reset-devices` | POST | extension | Clear all devices on a key (the device-limit screen and the "Lost a device? Reset device slots" link in the Free and Pro views; from Pro the service worker sends the active key) |
| `/api/v1/webhook/provision` | POST | Stripe | Stripe webhook endpoint. Every call must carry a valid `Stripe-Signature` (HMAC-SHA256 with `STRIPE_WEBHOOK_SECRET`, 5 minute tolerance); anything else gets 401 |
| `/thanks?session_id=...` | GET | buyer's browser | Stripe success page: shows the buyer their license key once the webhook has created it |
| `/health` | GET | anyone | Liveness check |

The extension sends only `{ license_key, device_id }`. It never sends BYOK keys, email or browsing data. CORS headers are sent only to browser-extension origins. Each isolate rate-limits license calls to 30 per minute per IP, and request bodies are capped at 4 KB (64 KB for Stripe events).

Status codes: success is 200 with `authenticated: true`. Every refusal is a 4xx with `authenticated: false` and a `reason` (400 `MISSING_PARAMETERS`, 403 `INVALID_KEY`, `LICENSE_SUSPENDED`, `DEVICE_LIMIT_EXCEEDED`, `EMAIL_MISMATCH`, 429 `RATE_LIMITED`). Re-activating a device that is already bound is an idempotent heartbeat (200), even when every slot is used, so the daily re-check never fails on a full license. The extension also refuses a 200 whose body says `authenticated: false`.

### First deploy (owner's Cloudflare account)
1. `cd worker && npx wrangler login`
2. `npx wrangler kv namespace create LICENSE_KV`, then paste the returned id into `worker/wrangler.toml` (replace the placeholder id).
3. Deploy once (step 4) to learn the Worker origin, then set up Stripe (next section) and store its signing secret: `npx wrangler secret put STRIPE_WEBHOOK_SECRET` (the `whsec_...` value).
4. `pnpm --filter worker deploy:dry` (bundle check), then `pnpm --filter worker deploy`.
5. Note the exact Worker origin, for example `https://closetpilot-license.<account>.workers.dev` or a custom domain.
6. Build the extension against it: `CP_WORKER_ORIGIN=https://<exact host> pnpm build && CP_WORKER_ORIGIN=https://<exact host> pnpm audit:cws`. The host is pinned in `host_permissions`; wildcard hosts are rejected, and `pnpm build` refuses to make the store zip at all without `CP_WORKER_ORIGIN`.

### QA keys
`pnpm --filter worker seed` writes `worker/seed/qa-keys.json` (git-ignored) with the QA plan keys `LTD_VALID_3DEV`, `LTD_FULL_3DEV` (3 of 3 devices used) and `LTD_REFUNDED` (suspended).
- Local: `pnpm --filter worker seed:local`, then `pnpm --filter worker dev`.
- Staging only: `npx wrangler kv bulk put --binding LICENSE_KV seed/qa-keys.json --remote`. Never load QA keys into production KV.

### Stripe
1. Stripe Dashboard > Payment Links (or Checkout): one link per plan. Under **Metadata** add `plan_id` = `tier_1` (3 devices), `tier_2` (10) or `tier_3` (25). Without it the plan is `tier_1`.
2. After payment, redirect to `https://<worker host>/thanks?session_id={CHECKOUT_SESSION_ID}` (Payment Link: "Don't show confirmation page", custom URL). The buyer sees their key there and can reopen the link later.
3. Developers > Webhooks > Add endpoint: `https://<worker host>/api/v1/webhook/provision`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
4. Test with the Stripe CLI: `stripe listen --forward-to localhost:8787/api/v1/webhook/provision` (uses its own `whsec_` secret) and `stripe trigger checkout.session.completed`.

What the Worker does:
- `checkout.session.completed` (paid) or `checkout.session.async_payment_succeeded`: creates the key for `customer_details.email` with the plan's device limit. The key is derived from the Checkout Session id with the secret, so Stripe retries and duplicate deliveries always land on the same key and never reset its devices. It also stores `stripe_pi:<payment_intent>` so refunds can find the key.
- `charge.refunded` with the charge fully refunded: status `refunded`. `charge.dispute.created`: status `revoked`. Partial refunds keep the license. The extension drops to Free at its next daily re-check.
- Every other event type gets 200 `{ received: true, ignored: true }` so Stripe does not retry it.

Manual keys (support, giveaways): put a record straight into KV with `npx wrangler kv key put --binding LICENSE_KV LTD_<KEY> '<json>' --remote`, using the record shape in `worker/src/license.js` (`LicenseRecord`).

TODO(owner): Stripe account, the Payment Link URL for `PURCHASE_URL` in `extension/src/config/product.js`, and a support email for the thank-you page.

## Extension
1. `CP_WORKER_ORIGIN=https://<exact host> pnpm build`
2. `CP_WORKER_ORIGIN=https://<exact host> pnpm audit:cws`
3. Upload `dist/closetpilot-v<version>.zip` to the Chrome Web Store dashboard (owner's developer account). Listing text, permission justifications and data disclosures: [STORE.md](STORE.md). Privacy policy: [PRIVACY.md](PRIVACY.md) (host it at a public URL).
4. Tag the release: `git tag v<version> && git push origin v<version>`. The **Release** workflow (`.github/workflows/release.yml`) then runs every check (lint, typecheck, unit, build, `audit:cws`, e2e), confirms the tag matches the manifest version and attaches `closetpilot-v<version>.zip` to a GitHub Release. Set the repository variable `CP_WORKER_ORIGIN` (Settings > Secrets and variables > Actions > Variables) to the exact Worker origin first; without it the workflow fails, so a store zip can never be built without the licensing host. CI uses the same variable, or a reserved test host while it is unset (the CI zip is a check artifact, never a store upload). To rebuild an existing tag, run the workflow by hand (Actions > Release > Run workflow) with the tag; `dry_run` (on by default) builds and uploads the zip as a workflow artifact without creating a release.

The release build always calls the real provider hosts (`__CP_API_BASE__` is empty). Only `pnpm build:harness` points them at the harness mock API, and a release zip with the harness flag is refused.
