import { describe, expect, it, vi } from 'vitest';
import { humanClick, setNativeInputValue } from '../../extension/src/content/lib/actions.js';
import { csvCell, csvFileName, toCsv } from '../../extension/src/content/lib/csv.js';

describe('humanClick (PACE-12)', () => {
  it('scrolls into view, then fires mousedown, mouseup, click in order', () => {
    const btn = document.createElement('button');
    document.body.append(btn);
    const seen = [];
    btn.scrollIntoView = vi.fn(() => seen.push('scroll'));
    ['mousedown', 'mouseup', 'click'].forEach((t) => btn.addEventListener(t, () => seen.push(t)));
    humanClick(btn);
    expect(seen).toEqual(['scroll', 'mousedown', 'mouseup', 'click']);
    btn.remove();
  });
});

describe('setNativeInputValue (P2-RT-02)', () => {
  it('bypasses a framework instance setter and fires input, change, blur', () => {
    const input = document.createElement('input');
    let frameworkValue = 'old';
    // React-style: instance-level value property that tracks its own copy.
    Object.defineProperty(input, 'value', {
      configurable: true,
      get: () => frameworkValue,
      set: (v) => {
        frameworkValue = `tracked:${v}`;
      },
    });
    const events = [];
    ['input', 'change', 'blur'].forEach((t) => input.addEventListener(t, () => events.push(t)));
    setNativeInputValue(input, '42.00');
    const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.get?.call(input);
    expect(native).toBe('42.00');
    expect(frameworkValue).toBe('old');
    expect(events).toEqual(['input', 'change', 'blur']);
  });
});

describe('CSV (ENG-05)', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(12.5)).toBe('12.5');
  });

  it('neutralises spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });

  it('builds a BOM-prefixed CRLF file with headers in order', () => {
    const out = toCsv(['Title', 'Price'], [{ Title: 'Jacket, denim', Price: '$40' }]);
    expect(out.charCodeAt(0)).toBe(0xfeff);
    expect(out.slice(1)).toBe('Title,Price\r\n"Jacket, denim",$40\r\n');
  });

  it('names files with the local date', () => {
    expect(csvFileName('closet-backup', new Date(2026, 0, 2, 23, 30))).toBe('closet-backup-2026-01-02.csv');
  });
});
