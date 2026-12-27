import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);

// Runs against the local environment with the real data: `make up` and `make seed` go first.
export default defineConfig({
  testDir: 'e2e/map',
  forbidOnly: ci,
  retries: 0,
  // Without a graphics card, several maps at once slow each other down.
  workers: 2,
  timeout: 60_000,
  expect: {
    timeout: 20_000,
    // The edges of letters and borders change a little between machines.
    // With the usual colour threshold, a map that lost its relief would pass.
    toHaveScreenshot: { maxDiffPixelRatio: 0.02, threshold: 0.03 },
  },
  snapshotPathTemplate: '{testDir}/screenshots/{arg}-{projectName}{ext}',
  reporter: ci ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: process.env.WEB_URL ?? 'http://localhost:4321', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'mobile', use: devices['Pixel 7'] },
  ],
});
