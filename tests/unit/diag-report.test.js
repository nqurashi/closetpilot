// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { pageHints } from '../../extension/src/selectors/registry.js';
import { PAGE_HINT_ATTRS } from '../../extension/src/selectors/common.js';
import { formatDiagReport } from '../../extension/src/content/lib/diag-report.js';

afterEach(() => {
  document.body.replaceChildren();
});

/** @param {string} html */
function page(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  document.body.append(tpl.content);
}

describe('pageHints', () => {
  it('lists structural attribute values with counts, folds long ids, and skips text-like values', () => {
    page(`
      <div data-testid="tile-6512abcd1234"></div>
      <div data-testid="tile-6512abcd9999"></div>
      <div data-testid="listing-title"></div>
      <div data-testid="Jane's red dress size 8"></div>
      <div data-et-name="share"></div>
      <input name="title" value="My secret draft title">
      <input name="12345">`);
    const hints = pageHints(PAGE_HINT_ATTRS);
    expect(hints.map((x) => x.attr)).toEqual(['data-testid', 'data-et-name', 'name']);
    expect(hints[0].values).toEqual([
      ['listing-title', 1],
      ['tile-*', 2],
    ]);
    expect(hints[1].values).toEqual([['share', 1]]);
    expect(hints[2].values).toEqual([['title', 1]]);
    expect(JSON.stringify(hints)).not.toMatch(/secret|Jane|dress/);
  });

  it('caps distinct values per attribute and flags the rest', () => {
    page(Array.from({ length: 6 }, (_, i) => `<b data-testid="part-${String.fromCharCode(97 + i)}"></b>`).join(''));
    const [h] = pageHints(['data-testid'], document, 4);
    expect(h.values).toHaveLength(4);
    expect(h.more).toBe(true);
  });

  it('does not look inside shadow roots (our sidebar and listing tools)', () => {
    const host = document.createElement('div');
    host.attachShadow({ mode: 'open' }).append(Object.assign(document.createElement('i'), { id: 'x' }));
    /** @type {ShadowRoot} */ (host.shadowRoot).firstElementChild?.setAttribute('data-testid', 'cp-inside');
    document.body.append(host);
    expect(pageHints(['data-testid'])[0].values).toEqual([]);
  });
});

describe('formatDiagReport', () => {
  it('writes a plain-text report with version, page, each result and the hints', () => {
    const text = formatDiagReport({
      version: '1.0.0',
      now: new Date(2026, 11, 17, 9, 5),
      host: 'poshmark.com',
      path: '/closet/someone',
      page: 'closet',
      results: [
        { name: 'poshmark.closet.tile', found: true, via: 'primary', verified: null },
        { name: 'poshmark.tile.share', found: false, via: null, verified: '2026-12-20' },
      ],
      hints: [
        { attr: 'data-testid', values: [['tile-*', 3], ['grid', 1]], more: true },
        { attr: 'name', values: [], more: false },
      ],
    });
    expect(text.split('\n')).toEqual([
      'ClosetPilot diagnostics report',
      'Version: 1.0.0',
      'Time: 2026-12-17 09:05 (local)',
      'Page: poshmark.com/closet/someone',
      'Page type: closet',
      'Elements found: 1 of 2',
      '- poshmark.closet.tile: found (primary), unverified',
      '- poshmark.tile.share: MISSING, verified 2026-12-20',
      '',
      'Page structure hints:',
      'data-testid: tile-* x3, grid, ...',
      'name: (none)',
    ]);
  });

  it('says so when the page type has nothing to check', () => {
    const text = formatDiagReport({ version: '1.0.0', now: new Date(), host: 'h', path: '/', page: 'other', results: [], hints: [] });
    expect(text).toContain('Elements found: nothing to check on this page type');
  });
});
