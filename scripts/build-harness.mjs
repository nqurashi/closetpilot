// pnpm build:harness: test build for the client's local mock marketplaces (http://poshmark.mock).
// Not zipped, never uploaded. Licensing points at a local Worker (`pnpm --filter worker dev`), default port 8787
// clashes with the harness API, so run the Worker with `--port 8788`.
// CP_HARNESS_PACE (0 < x <= 1, default 1) shortens waits for quick manual checks; keep 1 for pacing checks.
import path from 'node:path';
import { buildExtension } from './lib/build.mjs';
import { HARNESS_OUT } from './lib/paths.mjs';

const workerOrigin = process.env.CP_WORKER_ORIGIN || 'http://localhost:8788';
const paceScale = Number(process.env.CP_HARNESS_PACE || 1);
const { files } = await buildExtension({ outDir: HARNESS_OUT, workerOrigin, paceScale, harness: true });
console.log(`Built ${files.length} files into ${path.relative(process.cwd(), HARNESS_OUT)} (harness, pace x${paceScale}, license ${workerOrigin})`);
