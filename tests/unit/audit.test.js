// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkCode, checkEmDash, checkLayout, checkManifest, checkZip } from '../../scripts/lib/audit.mjs';
import { renderManifest } from '../../extension/manifest.config.js';

const EM = String.fromCharCode(0x2014);
const base = () => renderManifest();

describe('checkManifest (MAN-02, MAN-03, MAN-08)', () => {
  it('passes the Phase 1 manifest', () => {
    expect(checkManifest(base())).toEqual([]);
  });

  it.each(['cookies', '<all_urls>', 'webRequest'])('rejects forbidden permission %s', (p) => {
    const m = base();
    m.permissions.push(p);
    expect(checkManifest(m).join()).toMatch(/forbidden permission/);
  });

  it('rejects permissions that are not approved (notifications needs owner approval)', () => {
    const m = base();
    m.permissions.push('notifications');
    expect(checkManifest(m).join()).toMatch(/not approved: notifications/);
  });

  it('rejects tabs in v1 but allows it in v2', () => {
    const m = base();
    m.permissions.push('tabs');
    expect(checkManifest(m).join()).toMatch(/not approved: tabs/);
    m.version = '2.0.0';
    expect(checkManifest(m)).toEqual([]);
  });

  it.each(['https://*.workers.dev/*', '<all_urls>', '*://poshmark.com/*', 'http://poshmark.com/*', 'https://evil.example/*'])(
    'rejects host %s',
    (h) => {
      const m = base();
      m.host_permissions.push(h);
      expect(checkManifest(m).length).toBeGreaterThan(0);
    },
  );

  it('accepts an exact Worker origin only when it is the configured one', () => {
    const m = base();
    m.host_permissions.push('https://license.example.com/*');
    expect(checkManifest(m).join()).toMatch(/not on the allowlist/);
    expect(checkManifest(m, { workerOrigin: 'https://license.example.com' })).toEqual([]);
  });

  it('rejects a loosened CSP and wildcard content script matches', () => {
    const m = /** @type {any} */ (base());
    m.content_security_policy = { extension_pages: "script-src 'self' 'unsafe-eval'" };
    m.content_scripts[0].matches.push('https://*.poshmark.com/*');
    const out = checkManifest(m).join('\n');
    expect(out).toMatch(/content_security_policy/);
    expect(out).toMatch(/wildcard host/);
  });

  it('rejects manifest v2', () => {
    const m = /** @type {any} */ (base());
    m.manifest_version = 2;
    expect(checkManifest(m).join()).toMatch(/manifest_version/);
  });
});

describe('checkCode (ARCH-08)', () => {
  it.each([
    ['eval("1")', 'eval()'],
    ['const f = new Function("a", "return a")', 'new Function()'],
    ['Function("return this")()', 'Function() constructor'],
    ['setTimeout("alert(1)", 10)', 'string timer'],
    ['el.textContent = "<script src=\\"https://cdn.example/x.js\\">"', 'remote <script src>'],
    ['importScripts("x.js")', 'importScripts()'],
    ['import("https://cdn.example/m.js")', 'remote dynamic import'],
    [`const k = "AIza${'A'.repeat(35)}"`, 'Google API key literal'],
    [`const k = "sk-ant-${'a'.repeat(30)}"`, 'OpenAI/Anthropic key literal'],
    ['fetch("https://api.2captcha.com/createTask")', 'CAPTCHA solving service'],
    ['const host = "api.capsolver.com"', 'CAPTCHA solving service'],
  ])('flags %s', (code, name) => {
    expect(checkCode('x.js', code)).toContain(`x.js: ${name}`);
  });

  it('does not flag ordinary code', () => {
    expect(checkCode('x.js', 'retrieval(); obj.evaluate(); isFunction(x); setTimeout(fn, 5)')).toEqual([]);
  });
});

describe('checkEmDash', () => {
  it('reports file and line of each em dash', () => {
    expect(checkEmDash('a.md', `ok\nbad ${EM} line\nok`)).toEqual([`a.md:2: em dash (U+2014) not allowed`]);
  });
  it('ignores en dashes and hyphens', () => {
    expect(checkEmDash('a.md', 'a - b \u2013 c')).toEqual([]);
  });
});

describe('checkLayout and checkZip', () => {
  it('reports missing files, dangling manifest references and source maps', () => {
    const out = checkLayout(['manifest.json', 'background.js', 'background.js.map'], base()).join('\n');
    expect(out).toMatch(/missing required file: content\/sidebar.js/);
    expect(out).toMatch(/manifest references missing file: utils\/byok-client.js/);
    expect(out).toMatch(/source map/);
  });
  it('detects zip drift', () => {
    expect(checkZip(['a', 'b'], ['b', 'a'])).toEqual([]);
    expect(checkZip(['a'], ['a', 'b'])).toHaveLength(1);
  });
});
