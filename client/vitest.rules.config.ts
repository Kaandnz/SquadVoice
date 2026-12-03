import { defineConfig } from 'vitest/config';

/** Security-rules tests: need the Firebase Realtime Database emulator (npm run test:rules). */
export default defineConfig({
  test: {
    include: ['rules-tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
