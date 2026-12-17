// Poshmark queue jobs: self-share / party share (PM-02..05, PM-11) and Offer to Likers (PM-06..09).
// Every click goes through the queue context (pacing, cap, CAPTCHA, circuit breaker, Stop).
import { parsePrice, planPoshmarkOffer } from '../../config/fees.js';
import { resolveOne } from '../../selectors/registry.js';
import { POSHMARK } from '../../selectors/poshmark.js';
import { isVisible } from '../lib/dom.js';
import { CircuitOpenError, JobAbortError, SelectorMissingError, isError } from '../lib/errors.js';
import { findTile } from './closet.js';

/**
 * @typedef {{ id: string, title: string }} ShareItem
 * @typedef {{ discountPct: number, minNet: number, shipping: 'none' | 'free' }} OtlSettings
 * @typedef {{
 *   reportRateLimit: (status: number, host: string, why?: string) => Promise<{ until: number, status: number } | null>,
 *   captchaActive: () => boolean,
 *   lastCaptchaAt: () => number,
 * }} JobRuntime
 */

const COOLDOWN_MS = 15 * 60 * 1000;

/** @param {string} s */
const short = (s) => (s.length > 48 ? `${s.slice(0, 47)}...` : s) || 'listing';

/**
 * Poshmark's "slow down" notice counts as a rate limit: trip the shared breaker and stop (PACE-09).
 * @param {JobRuntime} runtime
 */
async function checkRateLimitNotice(runtime) {
  const hit = resolveOne(POSHMARK.rateLimitModal);
  if (!hit || !isVisible(hit.el)) return;
  const state = await runtime.reportRateLimit(429, location.hostname, 'Poshmark asked to slow down');
  throw new CircuitOpenError(state ?? { until: Date.now() + COOLDOWN_MS, status: 429 });
}

/**
 * Order the closet for sharing. Reverse order shares the bottom item first, so after the run the closet shows
 * the same order as before (each share moves an item to the top) (PM-04).
 * @param {ShareItem[]} topFirst
 * @param {boolean} reverse
 */
export function shareOrder(topFirst, reverse) {
  return reverse ? [...topFirst].reverse() : [...topFirst];
}

/**
 * @param {{ items: ShareItem[], target: 'followers' | 'party', label: string, runtime: JobRuntime }} p
 * @returns {import('../lib/queue.js').Job}
 */
export function shareJob({ items, target, label, runtime }) {
  const choiceDef = target === 'party' ? POSHMARK.shareToParty : POSHMARK.shareToFollowers;
  return {
    type: target === 'party' ? 'poshmark.partyShare' : 'poshmark.selfShare',
    label,
    items,
    async process(item, ctx) {
      let consumed = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        const tile = findTile(item.id);
        if (!tile) return { outcome: 'skipped', text: `Not on the page any more: "${short(item.title)}"` };
        const button = await ctx.find(POSHMARK.tileShareButton, { root: tile, timeoutMs: 4000 });
        if (!consumed) {
          await ctx.consumeShare(1); // the cap is checked before the click, never after (LIC-04)
          consumed = true;
        }
        const clickedAt = Date.now();
        await ctx.click(button);
        const timeoutMs = target === 'party' ? 5000 : 8000;
        // Watch for the share menu and for a "slow down" notice at the same time: the notice may close itself.
        const first = await Promise.race([
          ctx.find(choiceDef, { timeoutMs }).then(
            (el) => ({ el, err: null, notice: false }),
            (err) => ({ el: null, err, notice: false }),
          ),
          ctx.find(POSHMARK.rateLimitModal, { timeoutMs: timeoutMs + 1000 }).then(
            () => ({ el: null, err: null, notice: true }),
            () => new Promise(() => {}),
          ),
        ]);
        if (first.notice) {
          const state = await runtime.reportRateLimit(429, location.hostname, 'Poshmark asked to slow down');
          throw new CircuitOpenError(state ?? { until: Date.now() + COOLDOWN_MS, status: 429 });
        }
        const choice = first.el;
        if (!choice) {
          const e = first.err;
          await checkRateLimitNotice(runtime);
          if (isError(e, 'SelectorMissingError') && (runtime.captchaActive() || runtime.lastCaptchaAt() >= clickedAt)) {
            // A CAPTCHA blocked the share menu (it may already be solved). The queue pauses for it while it is on
            // screen; retry once after it is gone.
            await ctx.wait(0);
            continue;
          }
          if (isError(e, 'SelectorMissingError') && target === 'party') {
            throw new JobAbortError('No live Posh Party in the share menu right now. Start Party Share while a party is live.');
          }
          throw e;
        }
        await ctx.click(choice);
        await ctx.waitGone(choice, 6000);
        await checkRateLimitNotice(runtime);
        return { outcome: 'done', text: `Shared "${short(item.title)}" to ${target === 'party' ? 'the Posh Party' : 'followers'}` };
      }
      throw new Error('The share menu did not open after the CAPTCHA');
    },
  };
}

/**
 * Close an open tile menu: Escape and a click on empty background first, then the menu button again (it toggles
 * on most sites). Each step is checked; a menu that will not close is logged, not fatal (the next tile's menu
 * click replaces it on the sites seen so far).
 * @param {import('../lib/queue.js').QueueContext} ctx
 * @param {Element} menuButton
 */
async function closeTileMenu(ctx, menuButton) {
  const open = () => {
    const el = resolveOne(POSHMARK.offerToLikers)?.el;
    return Boolean(el && isVisible(el));
  };
  const closedWithin = async (/** @type {number} */ ms) => {
    for (let t = 0; t < ms; t += 100) {
      if (!open()) return true;
      await ctx.wait(100);
    }
    return !open();
  };
  await ctx.dismiss();
  if (await closedWithin(800)) return;
  if (menuButton.isConnected) await ctx.click(menuButton);
  if (await closedWithin(800)) return;
  ctx.log('The listing menu did not close by itself: continuing', 'warn');
}

/**
 * @param {{
 *   rows: import('./closet.js').ListingRow[], settings: OtlSettings,
 *   region: import('../../config/fees.js').PoshmarkRegion, runtime: JobRuntime,
 * }} p
 * @returns {import('../lib/queue.js').Job}
 */
export function otlJob({ rows, settings, region, runtime }) {
  const cur = region.currency;
  return {
    type: 'poshmark.offerToLikers',
    label: 'Offer to Likers',
    items: rows,
    async process(row, ctx) {
      const plan = planPoshmarkOffer({ price: row.price ?? Number.NaN, ...settings, region });
      // Money guardrail (PM-08): decided before any click; nothing is touched for a skipped item.
      if (!plan.send) return { outcome: 'skipped', text: `Skipped "${short(row.title)}" (${row.price ?? '?'} ${cur}): ${plan.reason}` };
      const tile = findTile(row.id);
      if (!tile) return { outcome: 'skipped', text: `Not on the page any more: "${short(row.title)}"` };

      const menu = await ctx.find(POSHMARK.tileMenu, { root: tile, timeoutMs: 4000 });
      await ctx.click(menu);
      const otl = await ctx.find(POSHMARK.offerToLikers, { timeoutMs: 5000 });
      if (otl instanceof HTMLButtonElement ? otl.disabled : otl.getAttribute('aria-disabled') === 'true') {
        // Close the menu we opened, or it can sit over the next tile and block its menu button.
        await closeTileMenu(ctx, menu);
        return { outcome: 'skipped', text: `Skipped "${short(row.title)}": no likers` };
      }
      await ctx.click(otl);
      const modal = await ctx.find(POSHMARK.otlModal, { timeoutMs: 8000 });
      const input = /** @type {HTMLInputElement} */ (await ctx.find(POSHMARK.otlPrice, { root: modal, timeoutMs: 4000 }));
      await ctx.setValue(input, String(plan.offer));
      // Read back what the page now holds and check the floor again on that exact value.
      const shown = parsePrice(input.value);
      const recheck = planPoshmarkOffer({ price: row.price ?? Number.NaN, ...settings, region });
      if (shown !== plan.offer || !recheck.send) {
        throw new JobAbortError(`Offer field shows "${input.value}" instead of ${plan.offer}: stopped without sending.`);
      }
      const ship = resolveOne(POSHMARK.otlFreeShipping, modal)?.el;
      const wantFree = settings.shipping === 'free';
      if (ship instanceof HTMLInputElement && ship.checked !== wantFree) await ctx.click(ship);
      else if (!ship && wantFree) throw new SelectorMissingError(POSHMARK.otlFreeShipping.name);

      const send = await ctx.find(POSHMARK.otlSend, { root: modal, timeoutMs: 4000 });
      await ctx.click(send);
      const closed = await ctx.waitGone(modal, 8000);
      await checkRateLimitNotice(runtime);
      if (!closed) {
        const err = resolveOne(POSHMARK.otlError)?.el?.textContent?.trim();
        throw new Error(`Poshmark did not accept the offer on "${short(row.title)}"${err ? `: ${err}` : ''}`);
      }
      return {
        outcome: 'done',
        text: `Offer ${plan.offer} ${cur} sent on "${short(row.title)}" (net ${plan.net.toFixed(2)}, floor ${settings.minNet.toFixed(2)})`,
      };
    },
  };
}
