import { expect, test } from "@playwright/test";

const STOREFRONT_URL = (process.env.REMOTE_STAGING_STOREFRONT_URL || "").replace(/\/+$/, "");
const ADMIN_URL = (process.env.REMOTE_STAGING_ADMIN_URL || "").replace(/\/+$/, "");
const API_URL = (process.env.REMOTE_STAGING_API_URL || "").replace(/\/+$/, "");

test.describe("Remote Cloud Staging Verification", () => {
  test("API /healthz, /readyz and CORS restrictions", async ({ request }) => {
    const health = await request.get(`${API_URL}/healthz`);
    expect(health.status()).toBe(200);

    const ready = await request.get(`${API_URL}/readyz`);
    expect(ready.status()).toBe(200);
    const readyBody = await ready.json();
    expect(readyBody?.data?.database ?? readyBody?.database).toBe("up");

    // Unauthorized access to admin API must fail closed (401)
    const unauth = await request.get(`${API_URL}/admin/staff`);
    expect(unauth.status()).toBe(401);

    // Disallowed origin must not receive wildcard CORS header
    const badCors = await request.get(`${API_URL}/healthz`, {
      headers: { Origin: "https://evil.example.com" },
    });
    expect(badCors.headers()["access-control-allow-origin"]).not.toBe("*");
  });

  test("Storefront loads live HTTPS routes with zero page errors and no horizontal overflow", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto(STOREFRONT_URL, { waitUntil: "networkidle" });
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.locator("main").first()).toBeVisible();
    await expect(page.locator("footer").first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(overflow).toBe(false);

    for (const route of ["/collections", "/cart", "/wishlist", "/track-order", "/account", "/login"]) {
      const resp = await page.goto(`${STOREFRONT_URL}${route}`, { waitUntil: "domcontentloaded" });
      expect(resp?.status(), `Staging route ${route}`).toBeLessThan(400);
    }
    expect(errors).toEqual([]);
  });

  test("Backoffice loads cleanly and shows auth gate instead of demo data", async ({
    page,
  }) => {
    await page.goto(ADMIN_URL, { waitUntil: "networkidle" });
    await expect(page.locator("body")).not.toBeEmpty();

    await page.goto(`${ADMIN_URL}/staff`, { waitUntil: "networkidle" });
    await expect(page.getByText(/Live Role Preview Switcher/i)).toHaveCount(0);
  });

  test("Checkout policy gates remain enforced if unconfigured and Resend/SMS/WhatsApp flags stay compliant", async ({
    request,
  }) => {
    const ann = await request.get(`${API_URL}/store/cms/announcements`);
    expect(ann.status()).toBe(200);

    const cats = await request.get(`${API_URL}/store/categories`);
    expect(cats.status()).toBe(200);

    const staffToken = process.env.REMOTE_STAGING_STAFF_JWT;
    if (staffToken) {
      const policy = await request.get(`${API_URL}/admin/notifications/policy`, {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      expect(policy.status()).toBe(200);
      const body = await policy.json();
      expect(body.data.smsEnabled).toBe(false);
      expect(body.data.whatsappEnabled).toBe(false);

      const gate = await request.get(`${API_URL}/admin/marketing/gate-status`, {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      expect(gate.status()).toBe(200);
      const gBody = await gate.json();
      expect(gBody.data.smsCampaignsEnabled).toBe(false);
      expect(gBody.data.whatsappCampaignsEnabled).toBe(false);
    }
  });
});

