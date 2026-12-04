import { defineConfig, devices } from '@playwright/test';

/**
 * Checks a site that is already deployed. Nothing is built or started here.
 *
 *   LIVE_URL=https://uzbit.vercel.app npm run test:live
 *
 * Set PW_CHROMIUM_PATH to use a specific Chromium; otherwise Playwright's own browser is used.
 */
const url = process.env.LIVE_URL;
if (!url) throw new Error('Set LIVE_URL to the address to check, for example LIVE_URL=https://uzbit.vercel.app npm run test:live');

export default defineConfig({
  testDir: 'tests/live',
  timeout: 120_000,
  retries: 1, // a live network is allowed one hiccup
  reporter: [['list']],
  use: {
    baseURL: url.replace(/\/$/, ''),
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.PW_CHROMIUM_PATH || undefined,
      args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  projects: [{ name: 'live', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
});
