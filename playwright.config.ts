// Browser tests: the built app, served as the site serves it. `pnpm test:e2e`
// (set CHROME to a Chromium/Chrome executable to use your own instead of Playwright's).
import { defineConfig } from '@playwright/test';
import os from 'node:os';

const PORT = 4173;
// `pnpm test:e2e:quiet`: fewer browsers at once, all of them (and the build) at a lower priority
// than what you're doing, so the machine stays usable while it runs. (The processes started from
// here inherit the priority: on Windows from a below-normal parent, elsewhere by niceness.)
const QUIET = !!process.env.QUIET;
if (QUIET) {
  try {
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {}
}

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  workers: QUIET ? Math.max(1, Math.floor(os.cpus().length / 4)) : undefined,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  timeout: 30_000,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1100, height: 800 },
    // the offline tests turn it on; elsewhere a cache would only get in the way
    serviceWorkers: 'block',
    launchOptions: process.env.CHROME ? { executablePath: process.env.CHROME } : {},
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `pnpm build && pnpm preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
