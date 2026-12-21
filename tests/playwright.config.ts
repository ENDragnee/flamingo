import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// The specs read the root `.env` too (E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
// real environment variables win.
const rootEnv = new URL("../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/**
 * End-to-end tests (ARCH-008). `pnpm test:e2e` builds the app
 * through turbo, then Playwright starts `next start` on its own port and runs
 * every spec at phone, tablet and desktop width (openspec/config.yaml: waiter
 * screens at 375 px, station screens at 768 px).
 *
 * The server reads the same root `.env` as `pnpm dev`. Set
 * PLAYWRIGHT_CHROMIUM_EXECUTABLE to use a system Chromium instead of the one
 * `pnpm --filter @waldo/e2e exec playwright install chromium` downloads.
 */
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${port}`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;
const chrome = { ...devices["Desktop Chrome"], launchOptions: { executablePath } };

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "phone",
      use: {
        ...chrome,
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "tablet",
      use: {
        ...chrome,
        viewport: { width: 768, height: 1024 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "desktop",
      use: { ...chrome, viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: `pnpm --filter @waldo/web start --port ${port}`,
    url: `${baseURL}/api/v1/health`,
    // Better Auth refuses requests from any origin but its own URL, so the
    // test server's URL is this port, not the one `.env` sets for `pnpm dev`.
    env: { BETTER_AUTH_URL: baseURL },
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
