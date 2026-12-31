import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { e2eDatabaseUrl, PROJECTS, type ProjectName } from "./e2e/support/accounts.ts";

// The root `.env`, as the app reads it; real environment variables win.
const rootEnv = new URL("../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/**
 * End-to-end tests (ARCH-008). `pnpm test:e2e` builds the app
 * through turbo, then Playwright starts the standalone server, as deployed
 * (docs/deploy.md), on its own port and runs
 * every spec at phone, tablet and desktop width (openspec/config.yaml: waiter
 * screens at 375 px, station screens at 768 px).
 *
 * The server reads the same root `.env` as `pnpm dev`, except for its
 * database: `e2e/support/reset-database.ts` first rebuilds `flamingo_e2e` on
 * the TEST_DATABASE_URL server with the accounts in `e2e/support/accounts.ts`,
 * and the server uses that. The developer database is never touched.
 *
 * Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to use a system Chromium instead of the
 * one `pnpm --filter @waldo/e2e exec playwright install chromium` downloads.
 */
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${port}`;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;
const chrome = { ...devices["Desktop Chrome"], launchOptions: { executablePath } };
const testDatabaseServer = process.env.TEST_DATABASE_URL;
if (!testDatabaseServer) throw new Error("Set TEST_DATABASE_URL (see .env.example).");

/**
 * Sign-in allows 10 attempts a minute from one address (ARCH-006 §2), and
 * every project signs in several times, so each project sends from its own
 * address. The app takes the first `x-forwarded-for` entry as the client's.
 */
function clientAddress(project: ProjectName) {
  return { "x-forwarded-for": `198.51.100.${PROJECTS.indexOf(project) + 1}` };
}

/**
 * Specs that run in the desktop project only: those that change venue-wide
 * settings, so projects never race, and the admin screens built for desktop width.
 */
const desktopOnly =
  /(activity-log|feature-flags|public-site|reports|requests|staff-admin|roles|menu-admin|tables-admin|rooms-admin|stock)\.spec\.ts$/;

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
      testIgnore: desktopOnly,
      use: {
        ...chrome,
        extraHTTPHeaders: clientAddress("phone"),
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "tablet",
      testIgnore: desktopOnly,
      use: {
        ...chrome,
        extraHTTPHeaders: clientAddress("tablet"),
        viewport: { width: 768, height: 1024 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "desktop",
      use: {
        ...chrome,
        extraHTTPHeaders: clientAddress("desktop"),
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: {
    command: `node e2e/support/reset-database.ts && pnpm --filter @waldo/web start`,
    url: `${baseURL}/api/v1/health`,
    env: {
      PORT: String(port),
      HOSTNAME: "localhost",
      DATABASE_URL: e2eDatabaseUrl(testDatabaseServer),
      // Better Auth refuses requests from any origin but its own URL, so the
      // test server's URL is this port, not the one `.env` sets for `pnpm dev`.
      BETTER_AUTH_URL: baseURL,
      // Live updates between browsers go through Redis (ARCH-008): the
      // `redis-sse` transport, on the Redis from `docker compose`.
      REALTIME_DRIVER: "redis-sse",
      REDIS_ENABLED: "true",
      REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379",
      REDIS_KEY_PREFIX: "flamingo-e2e",
      // Off in production mode by default; charges need a provider (EPIC-04/D12).
      PAYMENTS_SIMULATED_ENABLED: "true",
    },
    // Never a server already running: it may use another database, and the
    // password-change specs need the accounts as the reset leaves them.
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
