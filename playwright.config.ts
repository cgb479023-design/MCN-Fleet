import { defineConfig, devices } from 'playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3001';
const runStrictReal = process.env.E2E_STRICT_REAL === '1' || process.env.E2E_STRICT_REAL === 'true';

export default defineConfig({
  testDir: './tests/e2e',
  testIgnore: runStrictReal ? undefined : ['**/strict-real/**'],
  timeout: 120_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: '.runtime/playwright/html-report' }]
  ],
  outputDir: '.runtime/playwright/artifacts',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 960 }
  },
  projects: [
    {
      name: 'msedge',
      use: {
        ...devices['Desktop Edge'],
        // Use system-installed Edge on Windows
        channel: 'msedge',
      },
    },
  ],
});
