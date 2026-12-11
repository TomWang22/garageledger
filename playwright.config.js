import {defineConfig} from '@playwright/test';

const baseURL = process.env.GL_APP_URL || 'http://127.0.0.1:5173';
const externalServer = process.env.GL_E2E_EXTERNAL_SERVER === '1';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: externalServer ? undefined : {
    command: 'npm run dev',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [{
    name: 'chromium',
    use: {
      browserName: 'chromium',
      // Prefer system Chrome when Playwright's bundled headless shell is absent (local HCI).
      channel: process.env.GL_PLAYWRIGHT_CHANNEL || (process.env.CI ? undefined : 'chrome'),
    },
  }],
});
