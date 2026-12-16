// Builds the extension for e2e into dist/e2e-extension with a test licensing Worker origin.
import { buildExtension } from '../../scripts/lib/build.mjs';
import { E2E_OUT, E2E_PACE_SCALE, E2E_WORKER_ORIGIN } from '../../scripts/lib/paths.mjs';

export default async function globalSetup() {
  await buildExtension({ outDir: E2E_OUT, workerOrigin: E2E_WORKER_ORIGIN, paceScale: E2E_PACE_SCALE });
}
