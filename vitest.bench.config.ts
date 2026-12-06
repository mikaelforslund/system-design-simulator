// Performance checks (tests/**/*.bench.ts) run with `pnpm bench`, not with `pnpm test`.
// Vitest 5 has no bench API, so these are plain timed tests with their own config.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.bench.ts'],
    testTimeout: 120_000,
  },
});
