// Bundles the extension into the spec file layout (ARCH-04) and zips it.
import { build as esbuild } from 'esbuild';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import { SRC } from './paths.mjs';
import { HARNESS_API_BASE, renderManifest, VERSION } from '../../extension/manifest.config.js';

/** Entry source (relative to extension/src) to output file (relative to the package root). */
export const ENTRIES = {
  'background/index.js': 'background.js',
  'content/marketplace-helpers.js': 'content/marketplace-helpers.js',
  'content/poshmark-engine.js': 'content/poshmark-engine.js',
  'content/sidebar.js': 'content/sidebar.js',
  'content/net-monitor.js': 'content/net-monitor.js',
  'utils/byok-client.js': 'utils/byok-client.js',
  'utils/license-client.js': 'utils/license-client.js',
};

export const STATIC_FILES = ['content/sidebar.css', 'icons/icon16.png', 'icons/icon48.png', 'icons/icon128.png'];

/**
 * @param {string} dir
 * @param {string} [base]
 * @returns {string[]} posix paths relative to base
 */
export function listFiles(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory()
      ? listFiles(full, base)
      : [path.relative(base, full).split(path.sep).join('/')];
  });
}

/**
 * @param {{
 *   outDir: string, zipPath?: string, workerOrigin?: string,
 *   paceScale?: number, harness?: boolean,
 * }} opts paceScale and harness are for test builds only: a build that writes the store zip must use neither,
 *   and it must have the licensing Worker origin (otherwise activation could never work and the host is missing).
 */
export async function buildExtension({ outDir, zipPath, workerOrigin, paceScale = 1, harness = false }) {
  if (zipPath && (paceScale !== 1 || harness)) throw new Error('A release build (zip) must use real pacing and the production manifest');
  if (zipPath && !workerOrigin) {
    throw new Error('A release build (zip) needs CP_WORKER_ORIGIN, the exact https origin of the licensing Worker, for example CP_WORKER_ORIGIN=https://license.example.com pnpm build');
  }
  if (!(paceScale > 0 && paceScale <= 1)) throw new Error(`paceScale must be in (0, 1], got ${paceScale}`);
  const originOk = harness ? /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/[a-z0-9.-]+$/ : /^https:\/\/[a-z0-9.-]+$/;
  if (workerOrigin && !originOk.test(workerOrigin)) {
    throw new Error(`CP_WORKER_ORIGIN must be an exact https origin, got "${workerOrigin}"`);
  }
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  await Promise.all(
    Object.entries(ENTRIES).map(([src, out]) =>
      esbuild({
        entryPoints: [path.join(SRC, src)],
        outfile: path.join(outDir, out),
        bundle: true,
        format: 'iife',
        target: 'chrome120',
        platform: 'browser',
        charset: 'utf8',
        legalComments: 'none',
        minify: false,
        sourcemap: false,
        logLevel: 'silent',
        define: {
          __CP_WORKER_ORIGIN__: JSON.stringify(workerOrigin ?? ''),
          __CP_PACE_SCALE__: String(paceScale),
          __CP_API_BASE__: JSON.stringify(harness ? HARNESS_API_BASE : ''),
        },
      }),
    ),
  );

  for (const f of STATIC_FILES) cpSync(path.join(SRC, f), path.join(outDir, f));
  writeFileSync(path.join(outDir, 'manifest.json'), `${JSON.stringify(renderManifest({ workerOrigin, harness }), null, 2)}\n`);

  const files = listFiles(outDir).sort();
  if (zipPath) {
    /** @type {Record<string, Uint8Array>} */
    const entries = {};
    for (const f of files) entries[f] = readFileSync(path.join(outDir, f));
    writeFileSync(zipPath, zipSync(entries, { level: 9, mtime: new Date('2026-01-01T00:00:00Z') }));
  }
  return { files, version: VERSION };
}
