// Post-purchase page (Stripe success_url). Shows the buyer their license key once the webhook has created it.
// Static HTML: no script, no external resources, strict CSP, never cached or indexed, no referrer (the URL holds
// the Checkout Session id).
import { APP_NAME } from '../../extension/src/config/brand.js';

/** @param {string} s */
const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * @param {{ state: 'ready' | 'pending' | 'suspended' | 'invalid' | 'busy', key?: string }} view
 * @param {number} status
 * @returns {Response}
 */
export function thanksPage(view, status) {
  const name = esc(APP_NAME);
  /** @type {Record<typeof view.state, string>} */
  const bodies = {
    ready: `<h1>Thank you for buying ${name} Lifetime Pro</h1>
<p>Your license key:</p>
<p class="key">${esc(view.key ?? '')}</p>
<p>Copy it now and keep it somewhere safe (for example in a note or your email). To activate: open ${name} on a
Poshmark page, go to the <b>BYOK &amp; Key</b> tab, paste the key and click <b>Activate Lifetime Pro</b>.</p>
<p class="small">You can open this page again from the same link. If you lose the key, contact support with your purchase email.</p>`,
    pending: `<h1>Payment received</h1>
<p>Your license key is being created. This page refreshes by itself in a few seconds.</p>`,
    suspended: `<h1>This license is not active</h1>
<p>The purchase for this link was refunded or disputed, so its key no longer works. Contact support if this is a mistake.</p>`,
    invalid: `<h1>Link not recognised</h1>
<p>This page needs the link you were sent to after checkout. Contact support with your purchase email if you need your key.</p>`,
    busy: `<h1>Please wait a moment</h1>
<p>Too many requests. Refresh this page in a minute.</p>`,
  };
  const refresh = view.state === 'pending' ? '<meta http-equiv="refresh" content="5">' : '';
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
${refresh}
<title>${name} Lifetime Pro</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem;color:#1f2937;line-height:1.5}
h1{font-size:1.5rem}
.key{font:600 1.25rem ui-monospace,Menlo,Consolas,monospace;background:#f3f4f6;border:1px solid #d1d5db;border-radius:6px;padding:.75rem 1rem;user-select:all;word-break:break-all}
.small{font-size:.875rem;color:#4b5563}
</style>
</head>
<body>
<main>
${bodies[view.state]}
</main>
</body>
</html>
`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
}
