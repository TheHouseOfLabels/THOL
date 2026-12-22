import { defineConfig, devices } from "@playwright/test";

const FORBIDDEN_PROD_HOSTS = [
  "thehouseoflabels.shop",
  "www.thehouseoflabels.shop",
  "admin.thehouseoflabels.shop",
  "api.thehouseoflabels.shop",
];

function assertNotProduction(rawUrl: string | undefined, label: string): string {
  if (!rawUrl) {
    throw new Error(`${label} must be explicitly set for remote staging Playwright runs.`);
  }
  const parsed = new URL(rawUrl);
  if (FORBIDDEN_PROD_HOSTS.includes(parsed.hostname.toLowerCase())) {
    throw new Error(`REFUSED: ${label} points to production host '${parsed.hostname}'!`);
  }
  return rawUrl.replace(/\/+$/, "");
}

assertNotProduction(process.env.REMOTE_STAGING_STOREFRONT_URL, "REMOTE_STAGING_STOREFRONT_URL");
assertNotProduction(process.env.REMOTE_STAGING_ADMIN_URL, "REMOTE_STAGING_ADMIN_URL");
assertNotProduction(process.env.REMOTE_STAGING_API_URL, "REMOTE_STAGING_API_URL");

export default defineConfig({
  testDir: "./e2e",
  testMatch: /remote-staging\.spec\.ts/,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 1,
  reporter: [["list"], ["json", { outputFile: "e2e/remote-playwright-results.json" }]],
  use: {
    baseURL: process.env.REMOTE_STAGING_STOREFRONT_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    channel: "chrome",
    headless: true,
  },
  projects: [
    {
      name: "remote-desktop-chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "remote-mobile-chromium",
      use: {
        ...devices["Pixel 7"],
        channel: "chrome",
        viewport: { width: 390, height: 844 },
      },
    },
    {
      name: "remote-tablet-chromium",
      use: {
        browserName: "chromium",
        channel: "chrome",
        viewport: { width: 768, height: 1024 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});

