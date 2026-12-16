// Marketplace fee tables: the only place fees live (money guardrail). Unit tests in tests/unit/fees.test.js
// reproduce every QA worked example. Marketplaces change fees: TODO(owner) Q3 confirm before each release.

/**
 * @typedef {object} PoshmarkRegion
 * @property {'US' | 'CA' | 'AU'} id
 * @property {string} currency
 * @property {number} rate commission on the sale (offer) price
 * @property {number} flatFee flat commission below `flatUnder`
 * @property {number} flatUnder sale price below which the flat fee applies
 * @property {number | null} freeShippingDiscount what the seller pays when offering free shipping, null if unknown
 * @property {number} minOffer lowest offer Poshmark accepts
 * @property {string} source where the numbers come from
 */

/** @type {Readonly<Record<'US' | 'CA' | 'AU', PoshmarkRegion>>} */
export const POSHMARK_REGIONS = Object.freeze({
  US: Object.freeze({
    id: 'US',
    currency: 'USD',
    rate: 0.2,
    flatFee: 2.95,
    flatUnder: 15,
    freeShippingDiscount: 7.95,
    minOffer: 3,
    source: 'Technical Spec 4B.2 and QA P1-PM-03 (free shipping = $7.95)',
  }),
  CA: Object.freeze({
    id: 'CA',
    currency: 'CAD',
    rate: 0.2,
    flatFee: 3.95,
    flatUnder: 20,
    freeShippingDiscount: null,
    minOffer: 3,
    source: 'Poshmark Canada public fee page, unverified (TODO(owner) Q3)',
  }),
  AU: Object.freeze({
    id: 'AU',
    currency: 'AUD',
    rate: 0.2,
    flatFee: 3.95,
    flatUnder: 20,
    freeShippingDiscount: null,
    minOffer: 3,
    source: 'Unverified, same structure as Canada (TODO(owner) Q3)',
  }),
});

/**
 * @param {string} hostname
 * @returns {PoshmarkRegion}
 */
export function poshmarkRegion(hostname) {
  const host = hostname.toLowerCase();
  if (host === 'poshmark.ca' || host.endsWith('.poshmark.ca')) return POSHMARK_REGIONS.CA;
  if (host === 'poshmark.com.au' || host.endsWith('.poshmark.com.au')) return POSHMARK_REGIONS.AU;
  return POSHMARK_REGIONS.US;
}

/** @param {number} n */
export const roundCents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Poshmark commission on a sale price.
 * @param {number} salePrice
 * @param {PoshmarkRegion} region
 */
export function poshmarkFee(salePrice, region = POSHMARK_REGIONS.US) {
  return roundCents(salePrice < region.flatUnder ? region.flatFee : salePrice * region.rate);
}

/**
 * Net to the seller for an offer: Offer - ShippingDiscount - Fee(Offer) (PM-07).
 * @param {number} offer
 * @param {number} shippingDiscount
 * @param {PoshmarkRegion} [region]
 */
export function poshmarkNet(offer, shippingDiscount, region = POSHMARK_REGIONS.US) {
  return roundCents(offer - shippingDiscount - poshmarkFee(offer, region));
}

/**
 * Plan an Offer to Likers for one listing. The offer is the discounted price rounded DOWN to whole currency
 * units (Poshmark offers are whole amounts), so the real offer is never above what the user asked for; the net is
 * computed on that real offer. `send` is false when the net is below the floor or the offer is not allowed.
 * @param {{ price: number, discountPct: number, shipping: 'none' | 'free', minNet: number, region?: PoshmarkRegion }} p
 * @returns {{ offer: number, exactOffer: number, fee: number, shippingDiscount: number, net: number, send: boolean, reason: string }}
 */
export function planPoshmarkOffer({ price, discountPct, shipping, minNet, region = POSHMARK_REGIONS.US }) {
  const exactOffer = roundCents(price * (1 - discountPct / 100));
  const offer = Math.floor(exactOffer);
  const shippingDiscount = shipping === 'free' ? (region.freeShippingDiscount ?? NaN) : 0;
  const fee = poshmarkFee(offer, region);
  const net = poshmarkNet(offer, shippingDiscount, region);
  let reason = '';
  if (!Number.isFinite(price) || price <= 0) reason = 'no readable price';
  else if (!Number.isFinite(shippingDiscount)) reason = `free shipping cost for ${region.currency} is not configured`;
  else if (offer < region.minOffer) reason = `offer below the ${region.minOffer} minimum`;
  else if (offer >= price) reason = 'offer is not below the listing price';
  else if (!(net >= minNet)) reason = `net ${net.toFixed(2)} is below your ${minNet.toFixed(2)} floor`;
  return { offer, exactOffer, fee, shippingDiscount, net, send: reason === '', reason };
}

/**
 * Read a price shown on a listing: "$1,234", "CA$50", "A$ 49.99", "AU$12". Returns null if unreadable.
 * @param {string | null | undefined} text
 * @returns {number | null}
 */
export function parsePrice(text) {
  if (!text) return null;
  const m = /(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/.exec(String(text).replace(/\s+/g, ''));
  if (!m) return null;
  const n = Number(`${m[1].replace(/,/g, '')}.${m[2] ?? '0'}`);
  return Number.isFinite(n) ? n : null;
}
