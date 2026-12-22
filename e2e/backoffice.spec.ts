import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const ADMIN_URL = process.env.E2E_ADMIN_URL || "http://127.0.0.1:3001";
const API_URL = process.env.E2E_API_URL || "http://127.0.0.1:4000/api/v1";

function loadFixtureState(): {
  superAdminToken: string;
  orderManagerToken: string;
  customerToken: string;
  orderId: string;
  orderNumber: string;
  productId: string;
  productSlug: string;
  customerId: string;
} {
  const file = path.resolve(process.cwd(), "e2e/.staging-fixtures.json");
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

test.describe("Backoffice Browser E2E (Live PostgreSQL + RBAC)", () => {
  test("Unauthenticated visitor sees full-screen Staff Login gate (no dashboard flash)", async ({
    page,
  }) => {
    await page.goto(ADMIN_URL, { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: /Backoffice|Sign In/i }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(/Gross Order Value \(excl\. cancelled\)/i),
    ).toHaveCount(0);
  });

  test("Live Overview Dashboard shows real DB metrics (no static experienceSeed revenue)", async ({
    page,
  }) => {
    const fx = loadFixtureState();
    await page.addInitScript(
      ({ token }) => {
        window.sessionStorage.setItem("thol_backoffice_jwt_v1", token);
      },
      { token: fx.superAdminToken },
    );

    await page.goto(ADMIN_URL, { waitUntil: "networkidle" });
    await expect(
      page.getByText(/Gross Order Value \(excl\. cancelled\)/i),
    ).toBeVisible();
    await expect(page.getByText(/Captured Revenue/i).first()).toBeVisible();
    await expect(page.getByText(fx.orderNumber).first()).toBeVisible();
  });

  test("Staff Permissions renders live RBAC matrix & audit trail without demo role switcher", async ({
    page,
  }) => {
    const fx = loadFixtureState();
    await page.addInitScript(
      ({ token }) => {
        window.sessionStorage.setItem("thol_backoffice_jwt_v1", token);
      },
      { token: fx.superAdminToken },
    );

    await page.goto(`${ADMIN_URL}/staff`, { waitUntil: "networkidle" });
    await expect(
      page.getByText(/Database Role Permission Matrix/i),
    ).toBeVisible();
    await expect(
      page.getByText(/Live Role Preview Switcher/i),
    ).toHaveCount(0);
    await expect(page.getByText(/super@thehouseoflabels\.shop/i).first()).toBeVisible();
  });

  test("All operational backoffice modules render cleanly with live session", async ({
    page,
  }) => {
    const fx = loadFixtureState();
    await page.addInitScript(
      ({ token }) => {
        window.sessionStorage.setItem("thol_backoffice_jwt_v1", token);
      },
      { token: fx.superAdminToken },
    );

    const routes = [
      "/products",
      "/inventory",
      "/orders",
      `/orders/${fx.orderId}`,
      "/payments",
      "/shipping",
      "/customers",
      `/customers/${fx.customerId}`,
      "/support",
      "/returns",
      "/reviews",
      "/cms",
      "/marketing",
      "/analytics",
      "/settings",
    ];

    for (const route of routes) {
      const resp = await page.goto(`${ADMIN_URL}${route}`, {
        waitUntil: "domcontentloaded",
      });
      expect(resp?.status(), `Admin route ${route}`).toBeLessThan(400);
      await expect(page.locator("body")).not.toBeEmpty();
    }
  });

  test("Restricted role (ORDER_MANAGER) is denied staff administration & self-escalation via API", async ({
    request,
  }) => {
    const fx = loadFixtureState();
    const staffResp = await request.get(`${API_URL}/admin/staff`, {
      headers: { Authorization: `Bearer ${fx.orderManagerToken}` },
    });
    expect(staffResp.status()).toBe(403);

    const inviteResp = await request.post(`${API_URL}/admin/staff/invite`, {
      headers: { Authorization: `Bearer ${fx.orderManagerToken}` },
      data: {
        fullName: "Rogue Admin",
        email: "rogue@example.com",
        roleKey: "SUPER_ADMIN",
        requireMfa: true,
      },
    });
    expect(inviteResp.status()).toBe(403);

    // Customer token strictly denied from admin dashboard analytics
    const custResp = await request.get(`${API_URL}/admin/analytics/dashboard`, {
      headers: { Authorization: `Bearer ${fx.customerToken}` },
    });
    expect(custResp.status()).toBe(403);
  });

  test("Marketing Insider Leads & Inventory Back-in-Stock Alerts tabs render live", async ({
    page,
    request,
  }) => {
    const fx = loadFixtureState();
    // Seed one lead and verify it renders in the Backoffice Insider Leads tab
    const subResp = await request.post(`${API_URL}/store/marketing/newsletter/subscribe`, {
      data: {
        email: "lead.admin.e2e@example.com",
        phone: "9811122233",
        consentPromotionalEmail: true,
        source: "welcome_popup",
      },
    });
    expect(subResp.status()).toBeLessThan(300);

    await page.addInitScript(
      ({ token }) => {
        window.sessionStorage.setItem("thol_backoffice_jwt_v1", token);
      },
      { token: fx.superAdminToken },
    );

    await page.goto(`${ADMIN_URL}/marketing`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Insider Leads/i }).click();
    await expect(page.getByText("lead.admin.e2e@example.com")).toBeVisible();
    await expect(page.getByText("9811122233")).toBeVisible();

    await page.goto(`${ADMIN_URL}/inventory`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Back-in-Stock Alerts/i }).click();
    await expect(page.getByText(/Active Waitlist/i)).toBeVisible();
    await expect(page.getByText(/Ready to Notify/i)).toBeVisible();
  });

  test("CMS image upload endpoint accepts real image and stores WebP asset", async ({
    page,
    request,
  }) => {
    const fx = loadFixtureState();
    // 1x1 valid PNG binary
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const pngBuffer = Buffer.from(pngBase64, "base64");

    const sessionResp = await request.post(`${API_URL}/admin/cms/assets/upload-url`, {
      headers: { Authorization: `Bearer ${fx.superAdminToken}` },
      data: {
        filename: "hero-test.png",
        mimeType: "image/png",
        sizeBytes: pngBuffer.length,
        altText: "Staging hero test banner",
      },
    });
    expect(sessionResp.status()).toBeLessThan(300);
    const session = (await sessionResp.json()).data;
    const putUrl = session.uploadUrl.startsWith("/api/")
      ? `${new URL(API_URL).origin}${session.uploadUrl}`
      : session.uploadUrl;

    const putResp = await request.put(putUrl, {
      headers: session.requiredHeaders,
      data: pngBuffer,
    });
    expect(putResp.status()).toBeLessThan(300);

    const completeResp = await request.post(`${API_URL}/admin/cms/assets/complete`, {
      headers: { Authorization: `Bearer ${fx.superAdminToken}` },
      data: {
        uploadToken: session.uploadToken,
        altText: "Staging hero test banner",
      },
    });
    expect(completeResp.status()).toBeLessThan(300);
    const asset = (await completeResp.json()).data;
    expect(asset.mimeType).toBe("image/webp");
    expect(asset.publicUrl).toContain("/cms/");

    await page.addInitScript(
      ({ token }) => {
        window.sessionStorage.setItem("thol_backoffice_jwt_v1", token);
      },
      { token: fx.superAdminToken },
    );
    await page.goto(`${ADMIN_URL}/cms`, { waitUntil: "networkidle" });
    await expect(page.getByText(/Upload Image/i).first()).toBeVisible();
  });
});

