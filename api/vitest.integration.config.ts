import { defineConfig } from 'vitest/config';

// Runs against a real PostgreSQL (DATABASE_URL). In Docker:
//   docker compose --profile test run --rm api-test
export default defineConfig({
  test: {
    include: ['test/**/*.int.test.ts'],
    env: { NODE_ENV: 'test' },
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
