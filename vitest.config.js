import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['extension/**/*.test.js', 'tests/unit/**/*.test.js'],
    environment: 'jsdom',
    restoreMocks: true,
  },
});
