import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a real server (MongoDB + Redis required).
 *
 *   docker compose up -d && npm run build && npm run test:e2e
 *
 * Set E2E_BASE_URL to test an already-running deployment instead of
 * starting one.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run start",
        url: `${baseURL}/readyz`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
