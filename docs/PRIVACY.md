# ClosetPilot Privacy Policy

Last updated: 2026-12-17

TODO(owner): final product name, publisher name, contact email and the public URL of this page (the Chrome Web Store needs a privacy policy URL).

## Summary
ClosetPilot runs inside your browser. It has no account system, no analytics, no telemetry and no tracking. Your closet data, settings and API keys stay on your computer.

## What is stored, and where
Everything is kept in your browser's extension storage (`chrome.storage.local`) on this computer only:
- Settings: sharing options, daily cap, schedule times, offer discount, floor and shipping values, closet sort order, sidebar state.
- Run state: the current or last run, daily share counter, the last 200 activity feed lines.
- License state: plan, a masked copy of your license key, device count, last check time, and a random device id created by the extension.
- Your own AI API keys (Gemini, OpenAI, Anthropic), if you add them.

Removing the extension deletes all of it. Each key can also be removed in the sidebar (tab **BYOK & Key**).

CSV backups are files you download yourself. They are created in the page and saved by your browser. ClosetPilot never uploads them.

## What leaves your computer
ClosetPilot only talks to these services, and only for the reason shown:

| Service | When | What is sent |
|---|---|---|
| ClosetPilot licensing server (Cloudflare Worker) | Activating, deactivating, resetting devices, and a daily license check | Your license key and the random device id. Nothing else. |
| Google Gemini, OpenAI or Anthropic (the one you choose) | When you press **Save & Verify** or **Optimize with AI** | Your own API key (to that provider only) and the listing text you asked to optimize: title, brand, category, size, condition, description. |
| eBay | When you press **Check eBay Sold Comps** | Nothing is sent by ClosetPilot: it opens an eBay search page in a new tab with the listing title as the search text. |

Your API keys are sent only to the provider they belong to, from the extension's background service worker. They are never sent to the licensing server, never written to logs and never shown again in the page after saving. Those providers handle your data under their own privacy policies and bill you directly.

## Buying a license
Payment is handled by Stripe. When a purchase completes, Stripe tells the licensing server the purchase email, the plan and the payment id. The licensing server keeps the email (to let you reset your devices) with your license key. ClosetPilot never sees your card details.

## What ClosetPilot does not do
- No analytics, telemetry, crash reporting, advertising or tracking.
- No selling or sharing of data with anyone.
- No reading of pages other than the supported marketplace pages.
- No remote code: every script ships inside the extension package.
- No automatic CAPTCHA solving. When a CAPTCHA appears during a run, the run pauses and you solve it yourself.

## Marketplace pages
On supported marketplace pages ClosetPilot reads the listings shown to you (titles, prices, sizes, brands, links) to run the actions you start, such as sharing, offers, sorting and CSV backup. That data stays in your browser.

## Children
ClosetPilot is a tool for adult sellers and is not directed at children.

## Changes
Changes to this policy are published with the extension update that needs them, with a new date above.

## Contact
TODO(owner): support email.
