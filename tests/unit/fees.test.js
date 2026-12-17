import { describe, expect, it } from 'vitest';
import {
  POSHMARK_REGIONS,
  parsePrice,
  planPoshmarkOffer,
  poshmarkFee,
  poshmarkNet,
  poshmarkRegion,
} from '../../extension/src/config/fees.js';

describe('Poshmark fees (PM-07, QA P1-PM-03)', () => {
  it('reproduces the QA worked examples exactly', () => {
    // Item A: $50, 20% off, free shipping: $40 - $7.95 - $8 = $24.05
    expect(poshmarkFee(40)).toBe(8);
    expect(poshmarkNet(40, 7.95)).toBe(24.05);
    // Item B: $12, 20% off, free shipping: $9.60 - $7.95 - $2.95 = -$1.30
    expect(poshmarkFee(9.6)).toBe(2.95);
    expect(poshmarkNet(9.6, 7.95)).toBe(-1.3);
  });

  it('plans the QA run: A is sent, B is skipped with the reason', () => {
    const a = planPoshmarkOffer({ price: 50, discountPct: 20, shipping: 'free', minNet: 15 });
    expect(a).toMatchObject({ offer: 40, fee: 8, shippingDiscount: 7.95, net: 24.05, send: true });
    const b = planPoshmarkOffer({ price: 12, discountPct: 20, shipping: 'free', minNet: 15 });
    expect(b.send).toBe(false);
    expect(b.net).toBeLessThan(15);
    expect(b.reason).toContain('below your 15.00 floor');
  });

  it('flat fee below $15, 20% from $15', () => {
    expect(poshmarkFee(14.99)).toBe(2.95);
    expect(poshmarkFee(15)).toBe(3);
    expect(poshmarkFee(100)).toBe(20);
  });

  it('rounds the offer down to whole dollars so the real offer is never above the request', () => {
    const p = planPoshmarkOffer({ price: 33, discountPct: 15, shipping: 'none', minNet: 0 });
    expect(p.exactOffer).toBe(28.05);
    expect(p.offer).toBe(28);
    expect(p.net).toBe(roundTo(28 - 5.6));
  });

  it('never sends below the floor, at the minimum offer, or at/above the price', () => {
    expect(planPoshmarkOffer({ price: 50, discountPct: 20, shipping: 'none', minNet: 32.01 }).send).toBe(false);
    expect(planPoshmarkOffer({ price: 50, discountPct: 20, shipping: 'none', minNet: 32 }).send).toBe(true);
    expect(planPoshmarkOffer({ price: 3, discountPct: 10, shipping: 'none', minNet: -100 }).reason).toContain('minimum');
    expect(planPoshmarkOffer({ price: 0, discountPct: 10, shipping: 'none', minNet: 0 }).send).toBe(false);
    expect(planPoshmarkOffer({ price: Number.NaN, discountPct: 10, shipping: 'none', minNet: 0 }).send).toBe(false);
  });
});

describe('regions (PM-16)', () => {
  it('picks the fee table by host', () => {
    expect(poshmarkRegion('poshmark.com').id).toBe('US');
    expect(poshmarkRegion('poshmark.ca').id).toBe('CA');
    expect(Object.keys(POSHMARK_REGIONS)).toEqual(['US', 'CA']);
    expect(poshmarkRegion('poshmark.mock').id).toBe('US');
  });

  it('Canada uses its own flat fee and never sends free shipping until its cost is configured', () => {
    expect(poshmarkFee(19.99, POSHMARK_REGIONS.CA)).toBe(3.95);
    expect(poshmarkFee(20, POSHMARK_REGIONS.CA)).toBe(4);
    const p = planPoshmarkOffer({ price: 50, discountPct: 20, shipping: 'free', minNet: 0, region: POSHMARK_REGIONS.CA });
    expect(p.send).toBe(false);
    expect(p.reason).toContain('CAD');
  });
});

describe('parsePrice', () => {
  it.each([
    ['$50', 50],
    ['$1,234', 1234],
    ['CA$49.99', 49.99],
    ['A$ 12', 12],
    ['AU$1,050.5', 1050.5],
    ['Size 8', 8],
  ])('%s -> %s', (text, n) => expect(parsePrice(text)).toBe(n));

  it('returns null for empty or unreadable text', () => {
    expect(parsePrice('')).toBeNull();
    expect(parsePrice(null)).toBeNull();
    expect(parsePrice('Sold')).toBeNull();
  });
});

/** @param {number} n */
function roundTo(n) {
  return Math.round(n * 100) / 100;
}
