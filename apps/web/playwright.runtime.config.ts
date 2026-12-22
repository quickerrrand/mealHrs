import { defineConfig, devices } from "@playwright/test";

const config = defineConfig({
  testDir: "./e2e",
  // e2e/fullstack needs the real API and a seeded Postgres: playwright.fullstack.config.ts.
  testIgnore: "fullstack/**",
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    channel: "chrome",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
  ],
});

export default config;
