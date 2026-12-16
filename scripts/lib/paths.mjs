import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SRC = path.join(ROOT, 'extension/src');
export const DIST = path.join(ROOT, 'dist');
export const EXT_OUT = path.join(DIST, 'closetpilot-extension');
/** Separate build for e2e (test Worker origin), so it never overwrites the release build. */
export const E2E_OUT = path.join(DIST, 'e2e-extension');
export const E2E_WORKER_ORIGIN = 'https://license.closetpilot.test';
/** e2e pacing scale: same code path, waits 100x shorter. Release builds always use 1. */
export const E2E_PACE_SCALE = 0.01;
/** Build for the client's local mock harness (`pnpm build:harness`). Never zipped, never shipped. */
export const HARNESS_OUT = path.join(DIST, 'harness-extension');
