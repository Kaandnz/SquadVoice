import { defineConfig } from '@playwright/test';

declare const process: { env: Record<string, string | undefined> };

const isCI = Boolean(process.env.CI);

/**
 * UI tests against the Firebase emulators (never the real project):
 *   npm run test:e2e:emulator
 * which starts the auth + database emulators and runs these specs.
 */
export default defineConfig({
  testDir: './e2e-emulator',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: isCI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: 'http://localhost:1431',
    channel: isCI ? undefined : 'chrome',
    permissions: ['microphone'],
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
  },
  webServer: {
    command: 'npx vite --mode emulator --port 1431 --strictPort',
    url: 'http://localhost:1431',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
