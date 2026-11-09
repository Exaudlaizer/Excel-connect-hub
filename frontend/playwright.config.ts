import { defineConfig, devices } from "@playwright/test";
import { API_ORIGIN, API_URL, DATABASE_URL, SITE_PORT, SITE_URL } from "./e2e/support/env";

/**
 * End-to-end suite: a real browser against the real API, a production build of
 * the site, and a throwaway local Postgres. Run with `npm run e2e`.
 *
 * Retries are off on purpose. A test that passes on the second try is a test
 * that is lying about something; find out what.
 */
export default defineConfig({
  testDir: "./e2e/tests",
  globalSetup: "./e2e/support/global-setup.ts",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  outputDir: "test-results",
  use: {
    baseURL: SITE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // The audience is mostly on phones, so the core student journeys also run at a phone size.
    { name: "mobile", use: { ...devices["Pixel 5"] }, testMatch: /(auth|opportunities)\.spec\.ts/ }
  ],
  webServer: [
    {
      command: "node e2e/support/start-api.mjs",
      url: `${API_ORIGIN}/health/ready`,
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: "pipe",
      env: { E2E_DATABASE_URL: DATABASE_URL }
    },
    {
      // The API address is baked into the site (and its Content-Security-Policy)
      // at build time. CI builds first and sets E2E_SKIP_BUILD.
      command: `sh -c '[ -n "$E2E_SKIP_BUILD" ] || npx next build; npx next start -p ${SITE_PORT}'`,
      url: SITE_URL,
      timeout: 300_000,
      reuseExistingServer: false,
      env: { NEXT_PUBLIC_API_URL: API_URL }
    }
  ]
});
