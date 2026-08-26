import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  workers: 1, // Babylon + bloom pages are heavy; parallel contexts starve each other
  retries: 1, // absorb software-GL load flakiness in the co-op journey
  timeout: 90_000, // multi-session machine load: generous, not tight
  expect: {
    timeout: 12_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.04 },
  },
  use: {
    baseURL: 'http://localhost:5199',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
  },
  webServer: [
    {
      command: 'PORT=5199 VITE_SERVER_URL=ws://localhost:2599 npm run dev',
      port: 5199,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'PORT=2599 RED_HOLLOW_DATA=/tmp/red-hollow-e2e-data npm --prefix .. run dev --workspace @red-hollow/server',
      port: 2599,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
