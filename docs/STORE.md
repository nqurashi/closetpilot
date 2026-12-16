# Chrome Web Store listing (v1.x, Phase 1)

Text for the Chrome Web Store dashboard. Owner items are marked `TODO(owner)`.

## Name
ClosetPilot - Reseller Automation & AI Suite (TODO(owner): final product name)

## Short description (manifest, max 132 characters)
Automated closet sharing, bulk offers, visual sorting, local backups, and BYOK AI optimization for resellers.

## Category
Productivity (Workflow & Planning)

## Detailed description
ClosetPilot helps Poshmark sellers run their closet from a sidebar on the Poshmark page.

- Closet sharing: share your whole closet, oldest to newest or reversed, with human-like pacing, breaks and a daily limit you set.
- Party sharing: share to the current Posh Party.
- Bulk Offer to Likers with a profit floor: set a discount and your minimum net profit; ClosetPilot works out Poshmark's fee first and never sends an offer below your floor.
- Visual Closet Sorter: drag and drop (or use the keyboard) to plan your closet order.
- CSV backup: download your listings to a CSV file on your computer.
- Scheduled sharing (Pro): share at the times you choose while Chrome is open.
- AI Listing Optimizer (bring your own key): rewrite titles and descriptions with Google Gemini (free key available), OpenAI or Anthropic Claude. Review the result, then save it yourself.
- eBay Sold Comps: one click opens eBay sold listings for the item.
- Optional 2Captcha key to solve CAPTCHAs during a run.

Safety first: every action is paced with random waits and breaks, stops on CAPTCHA, and cools down for 15 minutes if the site reports too many requests. You accept a safety notice before any automation starts.

Privacy: no account, no analytics, no tracking. Settings and keys stay in your browser. Your AI key is sent only to the AI provider you choose.

Free: 50 shares and 1 CSV backup per day. Lifetime Deal (Pro): your own daily cap up to 6000 and scheduled sharing.

ClosetPilot is not affiliated with Poshmark, eBay, Google, OpenAI, Anthropic or 2Captcha.

## Single purpose
Help resellers manage and automate their own marketplace listings (sharing, offers, sorting, backup and listing text) from a sidebar on the marketplace page.

## Permission justifications
| Permission | Why it is needed |
|---|---|
| `storage` | Saves the user's settings, run progress, daily counter, license state and their own API keys on this computer. |
| `alarms` | Resets the daily share counter at midnight, ends the 15 minute rate-limit cooldown, re-checks the license once a day and starts scheduled sharing at the user's set times. |
| `activeTab` | Lets the toolbar button show or hide the sidebar on the current marketplace tab. |
| Host `https://poshmark.com/*`, `https://poshmark.ca/*`, `https://poshmark.com.au/*` | Shows the sidebar and runs the actions the user starts on their own Poshmark pages. |
| Host `https://generativelanguage.googleapis.com/*` | Sends the listing text to Google Gemini with the user's own key when they press Optimize with AI. |
| Host `https://api.openai.com/*` | Same, for users who choose OpenAI. |
| Host `https://api.anthropic.com/*` | Same, for users who choose Anthropic Claude. |
| Host `https://api.2captcha.com/*` | Optional: solves a CAPTCHA with the user's own 2Captcha key. |
| Host of the licensing server (TODO(owner): exact Worker host, Q9) | Activates and checks the Lifetime Deal license key. |

## Remote code
No. All JavaScript is in the package. No `eval`, no `new Function`, no remote scripts. Checked by `pnpm audit:cws`.

## Data use disclosures (dashboard checkboxes)
- Authentication information: yes (the user's own API keys and license key, stored locally, sent only to the matching service).
- Website content: yes (listing text on the user's marketplace pages, used locally; sent to the chosen AI provider only when the user presses Optimize).
- Personally identifiable information, health, financial and payment, personal communications, location, web history, user activity: no.
- Certify: data is not sold, not used for unrelated purposes, not used for creditworthiness or lending.

## Privacy policy URL
TODO(owner): public URL hosting [PRIVACY.md](PRIVACY.md).

## Assets
TODO(owner): final 128 px icon, at least one 1280x800 screenshot, optional 440x280 promo tile. The icons in the package are placeholders from `scripts/make-placeholder-icons.mjs`.
