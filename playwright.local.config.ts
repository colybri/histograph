import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);

// Runs against the local environment with the real data: `make up` and `make seed` go first.
export default defineConfig({
  testDir: 'e2e',
  testMatch: ['map/**/*.spec.ts', 'panel/**/*.spec.ts'],
  forbidOnly: ci,
  retries: 0,
  fullyParallel: true,
  // Without a graphics card, several maps at once slow each other down. In continuous integration
  // the site is already built, which leaves room for one more.
  workers: ci ? 3 : 2,
  // Some machines of the continuous integration are half as fast as others, and a journey with two
  // maps already takes 45 seconds in a fast one.
  timeout: 120_000,
  expect: {
    timeout: 20_000,
    // The edges of letters and borders change a little between machines.
    toHaveScreenshot: { maxDiffPixelRatio: 0.02 },
  },
  snapshotPathTemplate: '{testDir}/map/screenshots/{arg}-{projectName}{ext}',
  // The list says how long each test takes.
  reporter: ci ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: process.env.WEB_URL ?? 'http://localhost:4321', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'mobile', use: devices['Pixel 7'] },
  ],
});
