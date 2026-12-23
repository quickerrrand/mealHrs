import { defineConfig, devices } from "@playwright/test";

/**
 * Q-1: the money flow against a production web build (`next start -p 3100`, PAYMENT_SIMULATOR_UI=1) and the real
 * API (PAYMENTS_MODE=simulator, AUTH_DEV_CODES=1) on a freshly seeded Postgres. Starts nothing:
 * see the e2e-fullstack job in .github/workflows/ci.yml for how the servers are started.
 */
export default defineConfig({
  testDir: "./e2e/fullstack",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  timeout: 180_000,
  use: {
    baseURL: process.env.WEB_URL ?? "http://127.0.0.1:3100",
    channel: "chrome",
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
  projects: [{ name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } }],
});
