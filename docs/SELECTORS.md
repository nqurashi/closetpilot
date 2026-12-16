# Selectors

Marketplace pages change. Every CSS selector ClosetPilot uses lives in one file per marketplace under `extension/src/selectors/`, so a fix is a one-line data change.

## Format
```js
closetTile: {
  name: 'poshmark.closet.tile',            // unique, shown in alerts and Diagnostics
  primary: 'div.tile[data-et-name="listing"]',
  fallbacks: ['div.tile'],                 // tried in order if primary finds nothing
  pages: ['closet', 'party'],              // page types where it should exist (pageType() in the same file)
  verified: null,                          // 'YYYY-MM-DD' when last checked on the live site, null if never
  note: 'optional',
},
```

## When a selector breaks
1. The running action pauses and the sidebar shows "Page element not found" with the selector name. Nothing crashes and nothing else is clicked.
2. Open the sidebar, tab **BYOK & Key**, **Diagnostics > Check page elements** on the affected page. Missing elements are listed by name. **Copy report** puts a plain-text version on the clipboard for a support message: the results plus the page's `data-testid`, `data-et-name` and `name` attribute values (long ids folded to `*`), which is usually enough to write the new selector without seeing the page. It never contains page text, field values or keys.
3. In Chrome DevTools, find the element and write a stable selector (prefer `data-*` attributes over generated class names).
4. Put the new selector in `primary` (keep the old one as a fallback if it may come back), set `verified` to today's date.
5. `pnpm test && pnpm build`, reload the extension, run Diagnostics again, then press **Resume**.

## Status
All Poshmark selectors are **unverified** until checked read-only on a live closet. Fallbacks are only added once seen on real markup.

| Source | Selectors |
|---|---|
| Supplied Technical Spec / Starter Codebase | closet tile, share button, share to followers, title, price, cover link, size, brand, CAPTCHA |
| Client's mock harness (Dec 2026), marked "mock" | share to party, tile menu, Offer to Likers entry, offer modal, offer price, free shipping, send offer, offer error, "slow down" notice, listing page fields (title, price, brand, size, condition, description, images), Edit listing form fields (form, title, description, brand, size, price, condition) |
| reCAPTCHA standard markup (`selectors/common.js`) | CAPTCHA sitekey (`[data-sitekey]`, iframe `k=`), CAPTCHA response field (`g-recaptcha-response`) |
| No source (guess, optional) | original price (`.td--lt`): the CSV cell stays empty if it is not found |

Optional selectors (size, brand, original price, listing condition and the edit form's brand, size, price, condition) never pause a run: a missing one leaves the CSV cell or the AI prompt field empty. The AI apply job needs the edit form, title and description: if one is missing it stops with the selector name and writes nothing.
