// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildExtension } from '../../scripts/lib/build.mjs';
import { REQUIRED_FILES, checkLayout, checkManifest } from '../../scripts/lib/audit.mjs';

let dir = '';
/** @type {{ files: string[], version: string }} */
let result;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'cp-build-'));
  result = await buildExtension({ outDir: path.join(dir, 'ext'), zipPath: path.join(dir, 'pkg.zip') });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('build output (ARCH-04, ENG-04)', () => {
  it('matches the spec file layout exactly, plus the MAIN-world rate-limit monitor', () => {
    expect(result.files).toEqual([...REQUIRED_FILES, 'content/net-monitor.js'].sort());
  });

  it('writes a manifest that passes the store audit', () => {
    const manifest = JSON.parse(readFileSync(path.join(dir, 'ext/manifest.json'), 'utf8'));
    expect(checkManifest(manifest)).toEqual([]);
    expect(checkLayout(result.files, manifest)).toEqual([]);
    expect(manifest.version).toBe(result.version);
  });

  it('loads content scripts in spec order: utils, helpers, engine, sidebar', () => {
    const manifest = JSON.parse(readFileSync(path.join(dir, 'ext/manifest.json'), 'utf8'));
    expect(manifest.content_scripts[0].js).toEqual([
      'utils/byok-client.js',
      'utils/license-client.js',
      'content/marketplace-helpers.js',
      'content/poshmark-engine.js',
      'content/sidebar.js',
    ]);
  });

  it('bundles each script as a classic IIFE with no module syntax left', () => {
    for (const f of result.files.filter((x) => x.endsWith('.js'))) {
      const text = readFileSync(path.join(dir, 'ext', f), 'utf8');
      expect(text, f).not.toMatch(/^\s*(import|export)\s/m);
    }
  });

  it('zips exactly the built files', () => {
    const entries = Object.keys(unzipSync(readFileSync(path.join(dir, 'pkg.zip'))));
    expect(entries.sort()).toEqual(result.files);
  });

  it('rejects a Worker origin that is not an exact https origin', async () => {
    await expect(
      buildExtension({ outDir: path.join(dir, 'bad'), workerOrigin: 'https://*.workers.dev' }),
    ).rejects.toThrow(/exact https origin/);
  });

  it('adds a pinned Worker origin to host permissions when given', async () => {
    await buildExtension({ outDir: path.join(dir, 'w'), workerOrigin: 'https://license.example.com' });
    const manifest = JSON.parse(readFileSync(path.join(dir, 'w/manifest.json'), 'utf8'));
    expect(manifest.host_permissions).toContain('https://license.example.com/*');
    expect(checkManifest(manifest, { workerOrigin: 'https://license.example.com' })).toEqual([]);
  });
});
