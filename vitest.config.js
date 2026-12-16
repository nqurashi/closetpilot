import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Build-time constant normally injected by esbuild; tests use a fixed fake Worker origin.
  define: { __CP_WORKER_ORIGIN__: JSON.stringify('https://license.closetpilot.test') },
  test: {
    include: ['extension/**/*.test.js', 'tests/unit/**/*.test.js'],
    environment: 'jsdom',
    restoreMocks: true,
  },
});
