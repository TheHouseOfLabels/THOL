import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const STOREFRONT_URL = process.env.E2E_STOREFRONT_URL || "http://127.0.0.1:3000";
const ADMIN_URL = process.env.E2E_ADMIN_URL || "http://127.0.0.1:3001";
const API_URL = process.env.E2E_API_URL || "http://127.0.0.1:4000/api/v1";

test("Critical End-to-End Business Journey + Live Performance Measurements", async ({
  page,
  request,
}) => {
  const fx = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), "e2e/.staging-fixtures.json"),
      "utf8",
    ),
  ) as {
    superAdminToken: string;
    customerToken: string;
    orderId: string;
    orderNumber: string;
    trackingUrl: string;
    courierCompanyName: string;
    trackingNumber: string;
    variantId: string;
    productId: string;
    addressId: string;
  };

  // 1. Verify customer sees real placed order tracking & exact HTTPS courier CTA on /track-order
  await page.goto(`${STOREFRONT_URL}/track-order?ref=${encodeURIComponent(fx.orderNumber)}`, {
    waitUntil: "networkidle",
  });
  const emailInput = page.locator('input[type="email"]').first();
  if (await emailInput.isVisible()) {
    await emailInput.fill("patron.staging@example.com");
  }
  await page.getByRole("button", { name: /Track/i }).first().click();

  await expect(page.getByText(fx.courierCompanyName).first()).toBeVisible();
  await expect(page.getByText(fx.trackingNumber).first()).toBeVisible();
  const trackLink = page.getByRole("link", { name: /TRACK YOUR ORDER/i }).first();
  await expect(trackLink).toHaveAttribute("href", fx.trackingUrl);
  await expect(trackLink).toHaveAttribute("target", "_blank");

  // 2. Verify staff sees exact same order live inside Backoffice Order Detail view
  await page.addInitScript(
    ({ token }) => {
      window.sessionStorage.setItem("thol_backoffice_jwt_v1", token);
    },
    { token: fx.superAdminToken },
  );
  await page.goto(`${ADMIN_URL}/orders/${fx.orderId}`, {
    waitUntil: "networkidle",
  });
  await expect(page.getByText(fx.orderNumber).first()).toBeVisible();
  await expect(page.getByText(fx.trackingNumber).first()).toBeVisible();

  // 3. Measure real HTTP response timings across core storefront & backend endpoints
  const measure = async (
    label: string,
    url: string,
    headers?: Record<string, string>,
  ) => {
    const start = Date.now();
    const res = await request.get(url, { headers });
    const ms = Date.now() - start;
    expect(res.status(), `${label} status`).toBeLessThan(400);
    return { label, url, status: res.status(), durationMs: ms };
  };

  const authHeaders = { Authorization: `Bearer ${fx.superAdminToken}` };
  const measurements = [
    await measure("API healthz", `${API_URL}/healthz`),
    await measure("API readyz", `${API_URL}/readyz`),
    await measure("Storefront Homepage", `${STOREFRONT_URL}/`),
    await measure("Storefront Collection", `${STOREFRONT_URL}/collections/saree`),
    await measure("Storefront PDP", `${STOREFRONT_URL}/products/banarasi-silk-staging-saree`),
    await measure("Storefront Search", `${STOREFRONT_URL}/search?q=Banarasi`),
    await measure("Backoffice Dashboard API", `${API_URL}/admin/analytics/dashboard`, authHeaders),
    await measure("Backoffice Inventory API", `${API_URL}/admin/inventory`, authHeaders),
    await measure("Backoffice Orders API", `${API_URL}/admin/orders`, authHeaders),
    await measure("Store CMS Homepage API", `${API_URL}/store/cms/homepage`),
  ];

  fs.writeFileSync(
    path.resolve(process.cwd(), "e2e/perf-results.json"),
    JSON.stringify({ measuredAt: new Date().toISOString(), measurements }, null, 2),
  );
});

