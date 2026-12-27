import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);

// Runs against the built site and panel: `pnpm build` goes first.
export default defineConfig({
  testDir: 'e2e',
  testIgnore: ['map/**', 'panel/**'],
  forbidOnly: ci,
  retries: 0,
  reporter: ci ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'mobile', use: devices['Pixel 7'] },
  ],
  webServer: [
    {
      command: 'pnpm --filter @histograph/api run start',
      url: 'http://127.0.0.1:3000/healthz',
      // No journey needs the database yet, and the API connects on the first query.
      env: {
        DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none',
        AUTH_SECRET: 'only-for-the-tests-0123456789abcdef',
        PANEL_URL: 'http://127.0.0.1:5173',
        APP_VERSION: 'e2e',
      },
    },
    {
      // Without it, Astro moves the server to the background when an AI agent runs the tests.
      command: 'pnpm --filter @histograph/web run preview --ignore-lock --host 127.0.0.1',
      url: 'http://127.0.0.1:4321',
    },
    {
      command: 'pnpm --filter @histograph/admin run preview --host 127.0.0.1',
      url: 'http://127.0.0.1:5173',
    },
  ],
});
