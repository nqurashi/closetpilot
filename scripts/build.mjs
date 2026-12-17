// pnpm build: writes dist/closetpilot-extension/ and dist/closetpilot-v<version>.zip
// Needs CP_WORKER_ORIGIN (exact https origin of the licensing Worker): a store build without it is refused.
import path from 'node:path';
import { buildExtension } from './lib/build.mjs';
import { DIST, EXT_OUT } from './lib/paths.mjs';
import { VERSION } from '../extension/manifest.config.js';

const zipPath = path.join(DIST, `closetpilot-v${VERSION}.zip`);
const { files } = await buildExtension({
  outDir: EXT_OUT,
  zipPath,
  workerOrigin: process.env.CP_WORKER_ORIGIN || undefined,
});
console.log(`Built ${files.length} files into ${path.relative(process.cwd(), EXT_OUT)}`);
console.log(`Zip: ${path.relative(process.cwd(), zipPath)}`);
