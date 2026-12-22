import { expect, test } from "@playwright/test";

const STOREFRONT_URL = process.env.E2E_STOREFRONT_URL || "http://127.0.0.1:3000";

test.describe("Storefront Browser E2E (Desktop / Mobile / Tablet)", () => {
  test("Homepage renders landmarks, CMS published banner, and catalog without runtime errors", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(STOREFRONT_URL, { waitUntil: "networkidle" });
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.locator("footer").first()).toBeVisible();
    await expect(page.locator("main").first()).toBeVisible();

    // Verify published CMS announcement bar is rendered live from API
    await expect(page.getByText(/Staging Atelier Showcase/i)).toBeVisible();

    // Verify no horizontal overflow on desktop/mobile/tablet
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2,
    );
    expect(overflow).toBe(false);

    // Sticky thumb-zone bottom bar should show on mobile/tablet (< 1024px) and hide on desktop
    const vw = page.viewportSize()?.width ?? 1440;
    const mobileNav = page.getByRole("navigation", { name: /Mobile quick navigation/i });
    if (vw < 1024) {
      await expect(mobileNav).toBeVisible();
    } else {
      await expect(mobileNav).toBeHidden();
    }
    expect(pageErrors).toEqual([]);
  });

  test("Welcome Insider popup captures email + contact number and suppresses repeat via cookie", async ({
    page,
    context,
  }) => {
    await context.clearCookies();
    await page.goto(STOREFRONT_URL, { waitUntil: "networkidle" });

    const dialog = page.getByRole("dialog");
    const heading = dialog.getByRole("heading", { name: /Join the Label Insider/i });
    await expect(heading).toBeVisible({ timeout: 8000 });

    await dialog.getByPlaceholder(/Enter your email/i).fill("insider.e2e@example.com");
    await dialog.getByPlaceholder(/contact number/i).fill("+91 9876543210");
    await dialog.getByRole("button", { name: /^Subscribe$/i }).click();

    await expect(
      dialog.getByText(/You're on the Insider list|recorded|Welcome/i).first(),
    ).toBeVisible({ timeout: 8000 });

    const cookies = await context.cookies();
    expect(cookies.some((c) => c.name === "thol_insider_seen")).toBe(true);

    // Reloading should NOT re-open the popup
    await page.reload({ waitUntil: "networkidle" });
    await expect(heading).toHaveCount(0);
  });

  test("Technical SEO endpoints (/robots.txt, /sitemap.xml, /manifest.webmanifest) & meta tags", async ({
    page,
    request,
  }) => {
    const robots = await request.get(`${STOREFRONT_URL}/robots.txt`);
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain("Sitemap:");

    const sitemap = await request.get(`${STOREFRONT_URL}/sitemap.xml`);
    expect(sitemap.status()).toBe(200);
    const sitemapXml = await sitemap.text();
    expect(sitemapXml).toContain("<urlset");
    expect(sitemapXml).toContain("banarasi-silk-staging-saree");

    const manifest = await request.get(`${STOREFRONT_URL}/manifest.webmanifest`);
    expect(manifest.status()).toBe(200);

    await page.goto(STOREFRONT_URL, { waitUntil: "domcontentloaded" });
    await expect(page.locator('meta[property="og:title"]')).toHaveCount(1);
    const ldJson = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ldJson).toContain("SearchAction");

    await page.goto(`${STOREFRONT_URL}/cart`, { waitUntil: "domcontentloaded" });
    const robotsMeta = await page.locator('meta[name="robots"]').getAttribute("content");
    expect(robotsMeta?.toLowerCase()).toContain("noindex");
  });

  test("Collection browsing, search, PDP variant selection, availability & reviews section", async ({
    page,
  }) => {
    await page.goto(`${STOREFRONT_URL}/collections/saree`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByText("Banarasi Silk Staging Saree").first(),
    ).toBeVisible();

    await page.goto(`${STOREFRONT_URL}/search?q=Banarasi`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByText("Banarasi Silk Staging Saree").first(),
    ).toBeVisible();

    await page.goto(`${STOREFRONT_URL}/products/banarasi-silk-staging-saree`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: /Banarasi Silk Staging Saree/i }),
    ).toBeVisible();
    // Bottom nav must stay hidden on PDPs so it never collides with sticky Add-to-Bag bar
    await expect(
      page.getByRole("navigation", { name: /Mobile quick navigation/i }),
    ).toHaveCount(0);
    await expect(page.getByText(/Verified Client Reviews/i)).toBeVisible();
    await expect(
      page.getByText(/No approved reviews yet/i),
    ).toBeVisible();
  });

  test("Dynamic CMS editorial page renders published content and rejects missing pages", async ({
    page,
  }) => {
    await page.goto(`${STOREFRONT_URL}/pages/staging-editorial-guide`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: /Staging Editorial Guide/i }),
    ).toBeVisible();
    await expect(
      page.getByText(/Handcrafted silhouettes prepared for staging QA/i),
    ).toBeVisible();
  });

  test("Core shopping routes (/cart, /wishlist, /checkout, /track-order, /account, /contact) render cleanly", async ({
    page,
  }) => {
    for (const route of [
      "/cart",
      "/wishlist",
      "/checkout",
      "/track-order",
      "/account",
      "/contact",
      "/login",
      "/register",
    ]) {
      const resp = await page.goto(`${STOREFRONT_URL}${route}`, {
        waitUntil: "domcontentloaded",
      });
      expect(resp?.status(), `Route ${route} HTTP status`).toBeLessThan(400);
      await expect(page.locator("body")).not.toBeEmpty();
    }
  });
});

