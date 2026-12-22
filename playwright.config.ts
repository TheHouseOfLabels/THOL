import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "e2e/playwright-results.json" }]],
  use: {
    baseURL: process.env.E2E_STOREFRONT_URL || "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    channel: "chrome",
    headless: true,
  },
  projects: [
    {
      name: "desktop-chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1440, height: 900 },
      },
      testMatch: /.*\.spec\.ts/,
      testIgnore: /remote-staging\.spec\.ts/,
    },
    {
      name: "mobile-chromium",
      use: {
        ...devices["Pixel 7"],
        channel: "chrome",
        viewport: { width: 390, height: 844 },
      },
      testMatch: /storefront\.spec\.ts/,
    },
    {
      name: "tablet-chromium",
      use: {
        browserName: "chromium",
        channel: "chrome",
        viewport: { width: 768, height: 1024 },
        isMobile: true,
        hasTouch: true,
      },
      testMatch: /storefront\.spec\.ts/,
    },
  ],
});

