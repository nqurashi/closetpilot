// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { VERSION, renderManifest } from '../../extension/manifest.config.js';

const m = renderManifest();

describe('Phase 1 manifest (MAN-01..05)', () => {
  it('MAN-01: MV3, spec name, version and description', () => {
    expect(m.manifest_version).toBe(3);
    expect(m.name).toBe('ClosetPilot - Reseller Automation & AI Suite');
    expect(m.version).toBe(VERSION);
    expect(m.description).toBe('Automated closet sharing, bulk offers, visual sorting, local backups, and BYOK AI optimization for resellers.');
  });

  it('MAN-02: permissions are exactly storage, alarms, activeTab', () => {
    expect(m.permissions).toEqual(['storage', 'alarms', 'activeTab']);
  });

  it('MAN-03: hosts are the 3 Poshmark sites and the 4 provider APIs, no wildcards', () => {
    expect(m.host_permissions).toEqual([
      'https://poshmark.com/*',
      'https://poshmark.ca/*',
      'https://poshmark.com.au/*',
      'https://generativelanguage.googleapis.com/*',
      'https://api.openai.com/*',
      'https://api.anthropic.com/*',
      'https://api.2captcha.com/*',
    ]);
    expect(renderManifest({ workerOrigin: 'https://license.example.com' }).host_permissions.at(-1)).toBe('https://license.example.com/*');
  });

  it('MAN-04: content scripts on the 3 Poshmark sites, helpers before engine before sidebar, idle', () => {
    const [main, net] = m.content_scripts;
    expect(main.matches).toEqual(['https://poshmark.com/*', 'https://poshmark.ca/*', 'https://poshmark.com.au/*']);
    const js = main.js;
    expect(js.indexOf('content/marketplace-helpers.js')).toBeLessThan(js.indexOf('content/poshmark-engine.js'));
    expect(js.indexOf('content/poshmark-engine.js')).toBeLessThan(js.indexOf('content/sidebar.js'));
    expect(main.css).toEqual(['content/sidebar.css']);
    expect(main.run_at).toBe('document_idle');
    expect(net).toEqual({ matches: main.matches, js: ['content/net-monitor.js'], run_at: 'document_start', world: 'MAIN' });
  });

  it('MAN-05: toolbar title and 16/48/128 icons', () => {
    expect(m.action.default_title).toBe('Toggle ClosetPilot Sidebar');
    expect(m.icons).toEqual({ 16: 'icons/icon16.png', 48: 'icons/icon48.png', 128: 'icons/icon128.png' });
  });
});
