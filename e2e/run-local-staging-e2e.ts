import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { eq } from "drizzle-orm";
import { createRequire } from "node:module";

const rootDir = path.resolve(__dirname, "..");
const backendRequire = createRequire(path.join(rootDir, "backend", "package.json"));
const {
  startEphemeralPostgres,
  startLocalJwksServer,
} = require(path.join(rootDir, "backend", "test", "helpers", "pg-test-harness.ts"));
const { runSqlMigrations } = require(path.join(rootDir, "backend", "src", "database", "migrate.ts"));
const { seedFoundationDatabase } = require(path.join(rootDir, "backend", "src", "database", "seed.ts"));
const {
  categories,
  customers,
  staffMembers,
  staffRoles,
  taxClasses,
  userProfiles,
} = require(path.join(rootDir, "backend", "src", "database", "schema", "index.ts"));

const API_URL = "http://127.0.0.1:4000/api/v1";
const STORE_URL = "http://127.0.0.1:3000";
const ADMIN_URL = "http://127.0.0.1:3001";
const FIXTURE_PATH = path.join(rootDir, "e2e", ".staging-fixtures.json");

async function waitForHttp(url: string, timeoutMs = 45_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // keep waiting
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function apiJson(
  url: string,
  method: string,
  token: string | null,
  body?: unknown,
  extraHeaders?: Record<string, string>,
) {
  const res = await fetch(`${API_URL}${url}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(extraHeaders ?? {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`API ${method} ${url} failed (${res.status}): ${JSON.stringify(json)}`);
  }
  return json.data ?? json;
}

function startNextServer(cwd: string, port: number, env: Record<string, string>): ChildProcess {
  const nextJsBin = path.join(cwd, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextJsBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd,
    env: { ...process.env, ...env },
    stdio: "pipe",
  });
  child.stderr?.on("data", (d) => process.stderr.write(`[next:${port}] ${d}`));
  return child;
}

async function main() {
  const { drizzle } = backendRequire("drizzle-orm/node-postgres");
  const { Pool } = backendRequire("pg");

  const pgCtx = await startEphemeralPostgres();
  const jwks = await startLocalJwksServer();
  const capturedEmails: Array<{ to: string[]; subject: string }> = [];

  const mockResend = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/emails") {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          capturedEmails.push({ to: parsed.to ?? [], subject: parsed.subject ?? "" });
        } catch {
          // ignore
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: `stage_msg_${randomUUID().slice(0, 8)}` }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((r) => mockResend.listen(0, "127.0.0.1", () => r()));
  const resendUrl = `http://127.0.0.1:${(mockResend.address() as AddressInfo).port}`;

  let apiProc: ChildProcess | null = null;
  let storeProc: ChildProcess | null = null;
  let adminProc: ChildProcess | null = null;

  try {
    await runSqlMigrations(pgCtx.databaseUrl);
    await seedFoundationDatabase(pgCtx.databaseUrl);

    const pool = new Pool({ connectionString: pgCtx.databaseUrl });
    const db = drizzle(pool);

    const superUserId = randomUUID();
    const orderMgrUserId = randomUUID();
    const custUserId = randomUUID();

    const roles = await db.select().from(staffRoles);
    const superRole = roles.find((r: { roleKey: string }) => r.roleKey === "SUPER_ADMIN");
    const orderMgrRole = roles.find((r: { roleKey: string }) => r.roleKey === "ORDER_MANAGER");

    await db.insert(userProfiles).values([
      { id: superUserId, email: "super@thehouseoflabels.shop", fullName: "Staging Super Admin", emailVerified: true },
      { id: orderMgrUserId, email: "orders@thehouseoflabels.shop", fullName: "Staging Order Manager", emailVerified: true },
      { id: custUserId, email: "patron.staging@example.com", fullName: "Rhea Kapoor", marketingEmailOptIn: true, transactionalEmailOptIn: true, emailVerified: true },
    ]);

    await db.insert(staffMembers).values([
      { userId: superUserId, roleId: superRole.id, status: "active", isActive: true, mfaRequired: true },
      { userId: orderMgrUserId, roleId: orderMgrRole.id, status: "active", isActive: true, mfaRequired: false },
    ]);

    const [custRow] = await db.insert(customers).values({ userId: custUserId, status: "active" }).returning();
    const [taxRow] = await db.insert(taxClasses).values({
      code: "STAGING_ONLY_TEST_12",
      name: "Staging Only Test GST (Not CA Confirmed)",
      hsnCode: "6204",
      rateBps: 1200,
      pricingMode: "inclusive",
      isVerifiedByCa: true,
      isActive: true,
    }).returning();
    const [catRow] = await db.select().from(categories).where(eq(categories.slug, "saree")).limit(1);
    await pool.end();

    const superAdminToken = await jwks.signToken({ sub: superUserId, email: "super@thehouseoflabels.shop", aal: "aal2", expiresIn: "1h" });
    const orderManagerToken = await jwks.signToken({ sub: orderMgrUserId, email: "orders@thehouseoflabels.shop", aal: "aal1", expiresIn: "1h" });
    const customerToken = await jwks.signToken({ sub: custUserId, email: "patron.staging@example.com", aal: "aal1", expiresIn: "1h" });

    // Start built NestJS API
    apiProc = spawn("node", [path.join(rootDir, "backend", "dist", "main.api.js")], {
      cwd: path.join(rootDir, "backend"),
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: "4000",
        DATABASE_URL: pgCtx.databaseUrl,
        DIRECT_DATABASE_URL: pgCtx.databaseUrl,
        SUPABASE_URL: jwks.issuer,
        SUPABASE_JWKS_URL: jwks.jwksUrl,
        SUPABASE_JWT_ISSUER: jwks.issuer,
        SUPABASE_JWT_AUDIENCE: "authenticated",
        REDIS_ENABLED: "false",
        MFA_ENFORCEMENT_MODE: "strict",
        RESEND_API_BASE_URL: resendUrl,
        RESEND_SENDING_DOMAIN_VERIFIED: "true",
        RESEND_WEBHOOK_SECRET: "whsec_c3RhZ2luZ3NlY3JldGtleXRlc3QxMjM0NTY=",
        ALLOW_SANDBOX_PAYMENT_GATEWAY: "true",
        CORS_ALLOWED_ORIGINS: `${STORE_URL},${ADMIN_URL},http://localhost:3000,http://localhost:3001`,
        STOREFRONT_PUBLIC_URL: STORE_URL,
        PUBLIC_API_BASE_URL: API_URL,
        STOREFRONT_REVALIDATE_URL: `${STORE_URL}/api/revalidate`,
        STOREFRONT_REVALIDATE_SECRET: "staging-revalidate-secret-0123456789",
      },
      stdio: "pipe",
    });
    apiProc.stderr?.on("data", (d) => process.stderr.write(`[api] ${d}`));

    await waitForHttp(`${API_URL}/readyz`, 30_000);
    console.log("Local staging API ready on :4000");

    // Configure staging-only checkout policy
    await apiJson("/admin/settings", "PATCH", superAdminToken, {
      taxConfigured: true,
      defaultTaxClassId: taxRow.id,
      shippingPolicyConfigured: true,
      shippingFeePaise: 25_000,
      freeShippingThresholdPaise: 1_500_000,
      codEnabled: true,
      codFeePaise: 0,
      codMaxOrderPaise: 5_000_000,
      returnPolicyConfigured: true,
      defaultReturnWindowDays: 7,
      exchangeEnabled: true,
      reverseShippingFeePaise: 25_000,
    });

    // Seed published CMS homepage banner + editorial page
    const cmsPages = await apiJson("/admin/cms/pages", "GET", superAdminToken);
    const homePage = cmsPages.find((p: { slug: string }) => p.slug === "homepage");
    await apiJson(`/admin/cms/pages/${homePage.id}/sections`, "POST", superAdminToken, {
      sectionKey: "staging-announcement",
      sectionType: "announcement_bar",
      title: "Staging Atelier Showcase — Verified End-to-End",
      ctaLabel: "Explore",
      ctaUrl: "/collections/whats-new",
      displayOrder: 0,
      isEnabled: true,
      configJson: {},
      productIds: [],
      collectionIds: [],
    });
    await apiJson(`/admin/cms/pages/${homePage.id}/publish`, "POST", superAdminToken, { note: "Staging QA publish" });

    const guidePage = await apiJson("/admin/cms/pages", "POST", superAdminToken, {
      slug: "staging-editorial-guide",
      title: "Staging Editorial Guide",
      description: "Live CMS editorial page served from PostgreSQL.",
      draftBody: "Handcrafted silhouettes prepared for staging QA acceptance.",
      pageType: "editorial",
    });
    await apiJson(`/admin/cms/pages/${guidePage.id}/publish`, "POST", superAdminToken, { note: "Publish guide" });

    // Seed authentic staging product + verified stock
    const prod = await apiJson("/admin/products", "POST", superAdminToken, {
      skuBase: "THOL-STG-SAR-01",
      slug: "banarasi-silk-staging-saree",
      name: "Banarasi Silk Staging Saree",
      description: "Handwoven crimson silk saree prepared strictly for isolated staging QA.",
      mainCategoryId: catRow.id,
      sellingPricePaise: 1_800_000,
      compareAtPricePaise: 2_200_000,
      costPricePaise: 900_000,
      isNewArrival: true,
      isFeatured: true,
      status: "draft",
      taxClassId: taxRow.id,
    });
    const variant = await apiJson(`/admin/products/${prod.id}/variants`, "POST", superAdminToken, {
      sku: "THOL-STG-SAR-01-M-RED",
      size: "M",
      colourName: "Crimson",
      status: "active",
    });
    await apiJson(`/admin/products/${prod.id}/publish`, "POST", superAdminToken, {});
    await apiJson("/admin/inventory/opening-stock", "POST", superAdminToken, {
      items: [{ sku: variant.sku, quantity: 10, reason: "Isolated staging QA stock" }],
    });
    await apiJson("/admin/inventory/verify", "POST", superAdminToken, {
      items: [{ variantId: variant.id, confirmedOnHandQty: 10 }],
      notes: "Staging QA verified",
    });

    // Customer flow: Address -> Cart -> Quote -> COD Order -> Staff Manual Shipment -> Delivered
    const address = await apiJson("/addresses", "POST", customerToken, {
      label: "Home",
      recipientName: "Rhea Kapoor",
      phone: "9876543210",
      email: "patron.staging@example.com",
      line1: "24 Heritage Lane",
      city: "Amritsar",
      state: "Punjab",
      pincode: "143001",
      country: "India",
      isDefault: true,
    });
    await apiJson("/store/cart/items", "POST", customerToken, {
      productId: prod.id,
      variantId: variant.id,
      quantity: 1,
    });
    const quote = await apiJson("/store/checkout/quote", "POST", customerToken, {
      shippingMethod: "standard",
      paymentMethod: "cod",
    });
    const submit = await apiJson(
      "/store/checkout/submit",
      "POST",
      customerToken,
      {
        quoteId: quote.quoteId,
        addressId: address.id,
        shippingMethod: "standard",
        paymentMethod: "cod",
      },
      { "Idempotency-Key": "staging-e2e-order-1" },
    );
    const order = submit.order;
    const courierCompanyName = "Blue Dart";
    const trackingNumber = "BD-STAGE-7788";
    const trackingUrl = "https://www.bluedart.com/tracking/BD-STAGE-7788";

    await apiJson(`/admin/orders/${order.id}/status`, "PATCH", superAdminToken, {
      orderStatus: "processing",
      fulfilmentStatus: "processing",
      note: "Processing during staging QA",
    });
    await apiJson(`/admin/orders/${order.id}/status`, "PATCH", superAdminToken, {
      fulfilmentStatus: "packed",
      note: "Packed during staging QA",
    });
    const shipment = await apiJson(`/admin/orders/${order.id}/shipments`, "POST", superAdminToken, {
      courierCompanyName,
      trackingNumber,
      trackingUrl,
      dispatchDate: new Date().toISOString(),
      status: "shipped",
      internalNotes: "STAGING_INTERNAL_SECRET_NOTE",
      notifyCustomer: true,
    });
    await apiJson(`/admin/shipments/${shipment.id}/status`, "POST", superAdminToken, {
      status: "delivered",
      notifyCustomer: true,
    });

    fs.writeFileSync(
      FIXTURE_PATH,
      JSON.stringify({
        superAdminToken,
        orderManagerToken,
        customerToken,
        customerId: custRow.id,
        productId: prod.id,
        productSlug: prod.slug,
        variantId: variant.id,
        addressId: address.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        courierCompanyName,
        trackingNumber,
        trackingUrl,
        emailsCapturedCount: capturedEmails.length,
      }, null, 2),
    );

    // Start built Next.js storefront & backoffice
    storeProc = startNextServer(path.join(rootDir, "website"), 3000, {
      NEXT_PUBLIC_API_BASE_URL: API_URL,
      NEXT_PUBLIC_APP_URL: STORE_URL,
      STOREFRONT_REVALIDATE_SECRET: "staging-revalidate-secret-0123456789",
    });
    adminProc = startNextServer(path.join(rootDir, "admin panel"), 3001, {
      NEXT_PUBLIC_API_BASE_URL: API_URL,
      NEXT_PUBLIC_ADMIN_URL: ADMIN_URL,
      NEXT_PUBLIC_STOREFRONT_URL: STORE_URL,
    });

    await Promise.all([
      waitForHttp(STORE_URL, 45_000),
      waitForHttp(ADMIN_URL, 45_000),
    ]);
    console.log("Local staging Storefront (:3000) & Backoffice (:3001) ready. Running Playwright...");

    const pwExit = await new Promise<number>((resolve) => {
      const pw = spawn("pnpm.cmd", ["exec", "playwright", "test"], {
        cwd: rootDir,
        env: {
          ...process.env,
          E2E_STOREFRONT_URL: STORE_URL,
          E2E_ADMIN_URL: ADMIN_URL,
          E2E_API_URL: API_URL,
        },
        shell: true,
        stdio: "inherit",
      });
      pw.on("exit", (code) => resolve(code ?? 1));
    });

    console.log(`Playwright finished with exit code ${pwExit}. Captured mock Resend emails: ${capturedEmails.length}`);
    process.exitCode = pwExit;
  } finally {
    storeProc?.kill();
    adminProc?.kill();
    apiProc?.kill();
    if (fs.existsSync(FIXTURE_PATH)) {
      fs.unlinkSync(FIXTURE_PATH);
    }
    await new Promise<void>((r) => mockResend.close(() => r()));
    await jwks.close();
    await pgCtx.stop();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});

