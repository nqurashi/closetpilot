// Builds the harness test build and starts the client's mock server (node server.js) from CP_HARNESS_DIR.
// The mock binds to 127.0.0.1 only. Its pages are served to Chromium through --host-resolver-rules.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { buildExtension } from '../../scripts/lib/build.mjs';
import { DIST } from '../../scripts/lib/paths.mjs';

export const HARNESS_E2E_OUT = path.join(DIST, 'harness-e2e-extension');
export const HARNESS_PACE = 0.05;

/** @param {string} url */
async function waitUp(url) {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Mock harness did not start (${url})`);
}

export default async function globalSetup() {
  const dir = process.env.CP_HARNESS_DIR;
  if (!dir) return undefined; // specs skip themselves
  if (!existsSync(path.join(dir, 'server.js'))) throw new Error(`CP_HARNESS_DIR has no server.js: ${dir}`);
  await buildExtension({ outDir: HARNESS_E2E_OUT, harness: true, paceScale: HARNESS_PACE, workerOrigin: 'http://localhost:8788' });
  const server = spawn(process.execPath, [path.join(dir, 'server.js')], { cwd: dir, stdio: 'ignore', env: { ...process.env, HOST: '127.0.0.1' } });
  await waitUp('http://127.0.0.1:8787/api/v1/health');
  return async () => {
    server.kill();
  };
}
