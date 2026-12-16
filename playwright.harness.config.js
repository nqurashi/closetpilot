// Opt-in suite against the client's local mock marketplace harness (not part of `pnpm e2e` or CI: the harness is
// private test tooling that is not in this repo). Run: CP_HARNESS_DIR=/path/to/closetpilot-mock-harness pnpm harness:e2e
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/harness',
  globalSetup: './tests/harness/global-setup.js',
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  reporter: 'list',
  use: { trace: 'retain-on-failure' },
});
