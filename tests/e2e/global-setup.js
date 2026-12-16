// Builds the extension before e2e so tests always run against the current source.
import path from 'node:path';
import { buildExtension } from '../../scripts/lib/build.mjs';
import { DIST, EXT_OUT } from '../../scripts/lib/paths.mjs';
import { VERSION } from '../../extension/manifest.config.js';

export default async function globalSetup() {
  await buildExtension({ outDir: EXT_OUT, zipPath: path.join(DIST, `closetpilot-v${VERSION}.zip`) });
}
