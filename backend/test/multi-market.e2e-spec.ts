import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { formatMoneyMinor } from "@thol/contracts";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import request from "supertest";
import type { BackendEnv } from "../src/config/env.schema";
import { DatabaseService } from "../src/database/database.service";
import { runSqlMigrations } from "../src/database/migrate";
import { rollbackLatestMigration } from "../src/database/rollback";
import {
  categories,
  customers,
  inventoryBalances,
  products,
  productVariants,
  staffMembers,
  staffRoles,
  storeSettings,
  taxClasses,
  userProfiles,
} from "../src/database/schema";
import { seedFoundationDatabase } from "../src/database/seed";
import {
  type EphemeralPostgresContext,
  type LocalJwksServer,
  startEphemeralPostgres,
  startLocalJwksServer,
} from "./helpers/pg-test-harness";

const IDS = {
  superAdmin: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  customer: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
};

describe("Multi-Market, Multi-Currency & International Shipping E2E", () => {
  let pgCtx: EphemeralPostgresContext;
  let jwksServer: LocalJwksServer;
  let app: INestApplication;
  let dbService: DatabaseService;
  let rawPool: Pool;
  let originalEnv: NodeJS.ProcessEnv;

  let adminAal2Token: string;
  let customerToken: string;
  let categoryId: string;
  let taxClassId: string;
  let productAId: string;
  let productASlug: string;
  let variantAMId: string;
  let productBId: string;
  let productBSlug: string;
  let variantBMId: string;

  beforeAll(async () => {
    originalEnv = { ...process.env };
    pgCtx = await startEphemeralPostgres();
    jwksServer = await startLocalJwksServer();

    process.env.NODE_ENV = "test";
    process.env.PORT = "4019";
    process.env.API_PREFIX = "api/v1";
    process.env.LOG_LEVEL = "silent";
    process.env.DATABASE_URL = pgCtx.databaseUrl;
    process.env.DIRECT_DATABASE_URL = pgCtx.databaseUrl;
    process.env.REDIS_ENABLED = "false";
    process.env.SUPABASE_URL = jwksServer.issuer.replace(/\/auth\/v1$/, "");
    process.env.SUPABASE_JWKS_URL = jwksServer.jwksUrl;
    process.env.SUPABASE_JWT_ISSUER = jwksServer.issuer;
    process.env.SUPABASE_JWT_AUDIENCE = jwksServer.audience;
    process.env.MFA_ENFORCEMENT_MODE = "strict";
    process.env.ALLOW_SANDBOX_PAYMENT_GATEWAY = "true";
    process.env.CORS_ALLOWED_ORIGINS =
      "http://localhost:3000,http://localhost:3001";

    const migRes = await runSqlMigrations(pgCtx.databaseUrl);
    expect(migRes.applied).toContain("0015_multi_market_currency_pricing.sql");
    expect(migRes.applied).toContain(
      "0016_audit_hardening_constraints_and_indexes.sql",
    );
    expect(migRes.applied).toContain(
      "0017_round4_lifecycle_and_constraints.sql",
    );

    // Verify clean rollback & re-apply of migrations 0017, 0016, and 0015
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0017_round4_lifecycle_and_constraints.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0016_audit_hardening_constraints_and_indexes.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0015_multi_market_currency_pricing.sql",
    );
    const reapplied = await runSqlMigrations(pgCtx.databaseUrl);
    expect(reapplied.applied).toEqual([
      "0015_multi_market_currency_pricing.sql",
      "0016_audit_hardening_constraints_and_indexes.sql",
      "0017_round4_lifecycle_and_constraints.sql",
    ]);

    await seedFoundationDatabase(pgCtx.databaseUrl);

    const [{ AppModule }, { configureAppSecurityAndDocs }] = await Promise.all([
      import("../src/app.module"),
      import("../src/main.api"),
    ]);

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ rawBody: true });
    const configService = app.get<ConfigService<BackendEnv, true>>(ConfigService);
    configureAppSecurityAndDocs(app, configService);
    await app.init();

    dbService = app.get(DatabaseService);
    rawPool = new Pool({ connectionString: pgCtx.databaseUrl });

    await dbService.db
      .update(storeSettings)
      .set({ allowPartialRefunds: true })
      .where(eq(storeSettings.singletonKey, "default"));

    const roles = await dbService.db.select().from(staffRoles);
    const roleMap = new Map(roles.map((r) => [r.roleKey, r.id]));

    await dbService.db.insert(userProfiles).values([
      {
        id: IDS.superAdmin,
        email: "owner@thol.local",
        fullName: "Rimple Owner",
        phone: "9876543210",
        emailVerified: true,
      },
      {
        id: IDS.customer,
        email: "globalbuyer@thol.local",
        fullName: "Maya Global",
        phone: "+14155550199",
        emailVerified: true,
      },
    ]);

    await dbService.db.insert(staffMembers).values([
      {
        userId: IDS.superAdmin,
        roleId: roleMap.get("SUPER_ADMIN")!,
        status: "active",
        isActive: true,
        mfaRequired: true,
      },
    ]);

    await dbService.db.insert(customers).values([
      { userId: IDS.customer, status: "active" },
    ]);

    adminAal2Token = await jwksServer.signToken({
      sub: IDS.superAdmin,
      email: "owner@thol.local",
      aal: "aal2",
    });
    customerToken = await jwksServer.signToken({
      sub: IDS.customer,
      email: "globalbuyer@thol.local",
    });

    const catRows = await dbService.db.select().from(categories);
    categoryId = catRows[0]!.id;

    const [tx] = await dbService.db
      .insert(taxClasses)
      .values({
        code: "CA_VERIFIED_MM_12_INC",
        name: "CA Verified Silk 12% Inc",
        hsnCode: "6204",
        rateBps: 1200,
        pricingMode: "inclusive",
        isVerifiedByCa: true,
        isActive: true,
      })
      .returning();
    taxClassId = tx!.id;

    // Product A — ₹10,000, variant M has INR override ₹12,000 (must NEVER leak to USD/CAD/AUD!)
    const [pA] = await dbService.db
      .insert(products)
      .values({
        slug: "mm-royal-zari-saree",
        skuBase: "THOL-MM-SAREE",
        name: "MM Royal Zari Saree",
        description: "Test silk saree for multi-market verification.",
        mainCategoryId: categoryId,
        taxClassId,
        status: "active",
        sellingPricePaise: 1_000_000,
        costPricePaise: 400_000,
        returnEligible: true,
        codEligible: true,
      })
      .returning();
    productAId = pA!.id;
    productASlug = pA!.slug;

    const [vAM] = await dbService.db
      .insert(productVariants)
      .values({
        productId: productAId,
        sku: "THOL-MM-SAREE-M",
        size: "M",
        colourName: "Gold",
        colourHex: "#D4AF37",
        priceOverridePaise: 1_200_000, // ₹12,000 INR override!
        status: "active",
      })
      .returning();
    variantAMId = vAM!.id;

    // Product B — ₹8,000, stays India-only (hidden in US)
    const [pB] = await dbService.db
      .insert(products)
      .values({
        slug: "mm-india-only-anarkali",
        skuBase: "THOL-MM-ANARKALI",
        name: "MM India Only Anarkali",
        description: "India-only test anarkali.",
        mainCategoryId: categoryId,
        taxClassId,
        status: "active",
        sellingPricePaise: 800_000,
        costPricePaise: 300_000,
        returnEligible: true,
        codEligible: true,
      })
      .returning();
    productBId = pB!.id;
    productBSlug = pB!.slug;

    const [vBM] = await dbService.db
      .insert(productVariants)
      .values({
        productId: productBId,
        sku: "THOL-MM-ANARKALI-M",
        size: "M",
        colourName: "Ivory",
        colourHex: "#F5F1E8",
        status: "active",
      })
      .returning();
    variantBMId = vBM!.id;

    await dbService.db.insert(inventoryBalances).values([
      {
        variantId: variantAMId,
        productId: productAId,
        onHandQty: 10,
        reservedQty: 0,
        verificationStatus: "verified",
      },
      {
        variantId: variantBMId,
        productId: productBId,
        onHandQty: 10,
        reservedQty: 0,
        verificationStatus: "verified",
      },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await rawPool?.end();
    await jwksServer?.close();
    await pgCtx?.stop();
    process.env = originalEnv;
  });

  it("seeds IN active default and keeps US/CA/AU strictly inactive & unconfigured", async () => {
    const publicRes = await request(app.getHttpServer())
      .get("/api/v1/store/markets")
      .expect(200);
    expect(publicRes.body.data.map((m: { countryCode: string }) => m.countryCode)).toEqual(["IN"]);

    const adminRes = await request(app.getHttpServer())
      .get("/api/v1/admin/markets")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .expect(200);
    const byCode = new Map<string, { isActive: boolean; taxRegime: string; dutiesMode: string; activationBlockers: string[] }>(
      adminRes.body.data.map((m: { countryCode: string; isActive: boolean; taxRegime: string; dutiesMode: string; activationBlockers: string[] }) => [m.countryCode, m]),
    );
    expect(byCode.get("IN")?.isActive).toBe(true);
    for (const code of ["US", "CA", "AU"]) {
      expect(byCode.get(code)?.isActive).toBe(false);
      expect(byCode.get(code)?.taxRegime).toBe("unconfigured");
      expect(byCode.get(code)?.dutiesMode).toBe("unconfigured");
      expect((byCode.get(code)?.activationBlockers ?? []).length).toBeGreaterThan(0);
    }
  });

  it("blocks activating US with missing tax/duties/shipping/return policies, then activates cleanly once configured", async () => {
    const blocked = await request(app.getHttpServer())
      .patch("/api/v1/admin/markets/US")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({ isActive: true })
      .expect(422);
    expect(blocked.body.error.code).toBe("MARKET_CONFIGURATION_INCOMPLETE");

    // Add US shipping rate ($25 standard flat)
    await request(app.getHttpServer())
      .put("/api/v1/admin/markets/US/shipping-rates")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        method: "standard",
        label: "US Insured Express",
        feeMinor: 2500,
        freeShippingThresholdMinor: 35000,
        estimatedTransitLabel: "7–10 business days",
        isActive: true,
      })
      .expect(200);

    // Configure tax, duties, shipping, and strict 0-day final sale return policy for US
    const activated = await request(app.getHttpServer())
      .patch("/api/v1/admin/markets/US")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        taxRegime: "export_zero_rated",
        dutiesMode: "ddu",
        dutiesNoticeText: "US import duties and local taxes are payable upon delivery.",
        shippingPolicyConfigured: true,
        returnPolicyConfigured: true,
        returnWindowDays: 0,
        exchangeEnabled: false,
        codEnabled: false,
        manualFxToInr: 85,
        isActive: true,
      })
      .expect(200);
    expect(activated.body.data.isActive).toBe(true);
    expect(activated.body.data.activationBlockers).toEqual([]);
  });

  it("supports zero-migration dynamic country additions (GB/GBP, JP/JPY 0-dec, KW/KWD 3-dec)", async () => {
    const gb = await request(app.getHttpServer())
      .post("/api/v1/admin/markets")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        countryCode: "GB",
        countryName: "United Kingdom",
        currencyCode: "GBP",
        currencyMinorUnit: 2,
        locale: "en-GB",
        postalCodeLabel: "Postcode",
      })
      .expect(201);
    expect(gb.body.data.isActive).toBe(false);
    expect(gb.body.data.currencyCode).toBe("GBP");

    const jp = await request(app.getHttpServer())
      .post("/api/v1/admin/markets")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        countryCode: "JP",
        countryName: "Japan",
        currencyCode: "JPY",
        currencyMinorUnit: 0,
        locale: "ja-JP",
      })
      .expect(201);
    expect(jp.body.data.currencyMinorUnit).toBe(0);

    const kw = await request(app.getHttpServer())
      .post("/api/v1/admin/markets")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        countryCode: "KW",
        countryName: "Kuwait",
        currencyCode: "KWD",
        currencyMinorUnit: 3,
        locale: "en-KW",
      })
      .expect(201);
    expect(kw.body.data.currencyMinorUnit).toBe(3);

    expect(formatMoneyMinor(15000, "JPY", "ja-JP", 0)).toMatch(/15,000/);
    expect(formatMoneyMinor(45250, "KWD", "en-KW", 3)).toMatch(/45\.250/);
    expect(formatMoneyMinor(19900, "USD", "en-US", 2, { trimZeroDecimals: true })).toBe("$199");
    expect(formatMoneyMinor(26900, "CAD", "en-CA", 2, { trimZeroDecimals: true })).toMatch(/269/);
    expect(formatMoneyMinor(29900, "AUD", "en-AU", 2, { trimZeroDecimals: true })).toMatch(/299/);
  });

  it("enforces DB check constraint rejecting visible product without price", async () => {
    await expect(
      rawPool.query(
        `INSERT INTO product_market_prices (product_id, country_code, is_visible, selling_price_minor)
         VALUES ($1, 'US', true, NULL)`,
        [productBId],
      ),
    ).rejects.toThrow();

    await request(app.getHttpServer())
      .put(`/api/v1/admin/products/${productBId}/market-prices`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        entries: [{ countryCode: "US", isVisible: true, sellingPriceMinor: null }],
      })
      .expect(400);
  });

  it("isolates catalog visibility, pricing, INR variant overrides, and cache keys between IN and US", async () => {
    // Enable Product A in US at $199.00 + $15.00 shipping surcharge
    await request(app.getHttpServer())
      .put(`/api/v1/admin/products/${productAId}/market-prices`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        entries: [
          {
            countryCode: "US",
            isVisible: true,
            sellingPriceMinor: 19900,
            compareAtPriceMinor: 24900,
            shippingSurchargeMinor: 1500,
            customTailoringSurchargeMinor: 2500,
          },
        ],
      })
      .expect(200);

    // Concurrent IN and US requests — verify zero cache pollution
    const [inList, usList] = await Promise.all([
      request(app.getHttpServer()).get("/api/v1/store/products?country=IN").expect(200),
      request(app.getHttpServer()).get("/api/v1/store/products?country=US").expect(200),
    ]);

    expect(inList.body.data.length).toBe(2);
    expect(usList.body.data.length).toBe(1);

    const usProdA = usList.body.data[0];
    expect(usProdA.slug).toBe(productASlug);
    expect(usProdA.currencyCode).toBe("USD");
    expect(usProdA.sellingPricePaise).toBe(19900);
    expect(usProdA.shippingSurchargeMinor).toBe(1500);
    expect(usProdA.standardShippingFeeMinor).toBe(2500);
    // CRITICAL: INR variant priceOverridePaise (1200000) MUST NOT leak into USD response!
    expect(usProdA.variants[0].priceOverridePaise).toBeNull();

    // USD price range SQL filter works in USD minor units
    const usFiltered = await request(app.getHttpServer())
      .get("/api/v1/store/products?country=US&minPricePaise=15000&maxPricePaise=25000")
      .expect(200);
    expect(usFiltered.body.data.length).toBe(1);

    // Hidden product B PDP returns availableInMarket: false cleanly
    const usPdpB = await request(app.getHttpServer())
      .get(`/api/v1/store/products/${productBSlug}?country=US`)
      .expect(200);
    expect(usPdpB.body.data.product.availableInMarket).toBe(false);
    expect(usPdpB.body.data.product.purchasable).toBe(false);

    // IN product A keeps its INR ₹12,000 variant override intact
    const inPdpA = await request(app.getHttpServer())
      .get(`/api/v1/store/products/${productASlug}?country=IN`)
      .expect(200);
    expect(inPdpA.body.data.product.currencyCode).toBe("INR");
    expect(inPdpA.body.data.product.variants[0].priceOverridePaise).toBe(1_200_000);
  });

  it("validates postal codes per country, blocks VPN/bypass checkout, enforces coupon currency scope, completes USD order/refund/return-gate, and isolates analytics", async () => {
    // Reject bad US ZIP
    await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        label: "Home",
        recipientName: "Maya Global",
        phone: "+14155550199",
        line1: "350 Fifth Avenue",
        city: "New York",
        state: "NY",
        pincode: "999",
        countryCode: "US",
        country: "United States",
      })
      .expect(400);

    // Accept valid US ZIP, CA postal, and AU postcode
    const usAddr = await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        label: "Home",
        recipientName: "Maya Global",
        phone: "+14155550199",
        line1: "350 Fifth Avenue",
        city: "New York",
        state: "NY",
        pincode: "10001",
        countryCode: "US",
        country: "United States",
        isDefault: true,
      });
    if (usAddr.status !== 201) {
      throw new Error(`Expected 201 creating US address, got ${usAddr.status}: ${JSON.stringify(usAddr.body)}`);
    }
    const usAddrId = usAddr.body.data.id as string;

    await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        label: "Work",
        recipientName: "Maya Global",
        phone: "+14165550123",
        line1: "100 King St W",
        city: "Toronto",
        state: "ON",
        pincode: "M5V 3L9",
        countryCode: "CA",
        country: "Canada",
      })
      .expect(201);

    await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        label: "Other",
        recipientName: "Maya Global",
        phone: "+6125550199",
        line1: "1 George St",
        city: "Sydney",
        state: "NSW",
        pincode: "2000",
        countryCode: "AU",
        country: "Australia",
      })
      .expect(201);

    // Create coupons: 1 INR-only fixed coupon, 1 global 10% coupon
    await request(app.getHttpServer())
      .post("/api/v1/admin/coupons")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        code: "INR1500",
        name: "India Fixed ₹1500",
        discountType: "fixed",
        discountValue: 150000,
        marketScope: "selected",
        allowedCountryCodes: ["IN"],
        currencyCode: "INR",
        isActive: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post("/api/v1/admin/coupons")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        code: "GLOBAL10",
        name: "Global 10% Welcome",
        discountType: "percentage",
        discountValue: 10,
        marketScope: "all",
        isActive: true,
      })
      .expect(201);

    // Add both Product A and India-only Product B to cart (mutation returns USD immediately when ?country=US!)
    const addARes = await request(app.getHttpServer())
      .post("/api/v1/store/cart/items?country=US")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ productId: productAId, variantId: variantAMId, quantity: 1 })
      .expect(201);
    expect(addARes.body.data.currencyCode).toBe("USD");
    expect(addARes.body.data.items[0].unitPricePaise).toBe(19900);

    const cartWithB = await request(app.getHttpServer())
      .post("/api/v1/store/cart/items?country=US")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ productId: productBId, variantId: variantBMId, quantity: 1 })
      .expect(201);
    expect(cartWithB.body.data.currencyCode).toBe("USD");
    const itemBId = cartWithB.body.data.items.find(
      (i: { productId: string }) => i.productId === productBId,
    ).id as string;

    // Wishlist respects ?country=US pricing & availability
    await request(app.getHttpServer())
      .post("/api/v1/store/wishlist/items?country=US")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ productId: productAId })
      .expect(201);
    const wishUs = await request(app.getHttpServer())
      .post("/api/v1/store/wishlist/items?country=US")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ productId: productBId })
      .expect(201);
    const wishA = wishUs.body.data.items.find((i: { productId: string }) => i.productId === productAId);
    const wishB = wishUs.body.data.items.find((i: { productId: string }) => i.productId === productBId);
    expect(wishA.currencyCode).toBe("USD");
    expect(wishA.sellingPricePaise).toBe(19900);
    expect(wishA.availableInMarket).toBe(true);
    expect(wishB.availableInMarket).toBe(false);
    expect(wishB.purchasable).toBe(false);

    // Cart coupon validation endpoint rejects INR fixed coupon when browsing US
    const bagCouponCheck = await request(app.getHttpServer())
      .post("/api/v1/store/coupons/validate?country=US")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ code: "INR1500" })
      .expect(201);
    expect(bagCouponCheck.body.data.valid).toBe(false);

    // Cart hydrated for US clearly flags Product B as unavailable
    const usCart = await request(app.getHttpServer())
      .get("/api/v1/store/cart?country=US")
      .set("Authorization", `Bearer ${customerToken}`)
      .expect(200);
    expect(usCart.body.data.currencyCode).toBe("USD");
    expect(usCart.body.data.hasUnavailableItems).toBe(true);

    // VPN/URL bypass checkout quote to US with India-only Product B MUST fail!
    const blockedQuote = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/quote")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        addressId: usAddrId,
        browsingCountryCode: "IN",
        shippingMethod: "standard",
        paymentMethod: "card",
      })
      .expect(422);
    expect(blockedQuote.body.error.code).toBe("ITEMS_NOT_AVAILABLE_IN_MARKET");

    // Remove India-only Product B
    await request(app.getHttpServer())
      .delete(`/api/v1/store/cart/items/${itemBId}`)
      .set("Authorization", `Bearer ${customerToken}`)
      .expect(200);

    // INR fixed coupon on US quote is loudly rejected with 422 COUPON_INVALID
    const inrCouponOnUs = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/quote")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        addressId: usAddrId,
        browsingCountryCode: "IN",
        shippingMethod: "standard",
        paymentMethod: "card",
        couponCode: "INR1500",
      })
      .expect(422);
    expect(inrCouponOnUs.body.error.code).toBe("COUPON_INVALID");

    // Global 10% coupon applies cleanly in USD: $199 - $19.90 + ($25 flat + $15 surcharge) = $219.10 (21910 cents)
    const usQuote = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/quote")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        addressId: usAddrId,
        browsingCountryCode: "IN",
        shippingMethod: "standard",
        paymentMethod: "card",
        couponCode: "GLOBAL10",
      })
      .expect(201);
    expect(usQuote.body.data.marketChanged).toBe(true);
    expect(usQuote.body.data.currencyCode).toBe("USD");
    expect(usQuote.body.data.codEligibility.eligible).toBe(false);
    expect(usQuote.body.data.subtotalPaise).toBe(19900);
    expect(usQuote.body.data.discountPaise).toBe(1990);
    expect(usQuote.body.data.shippingPaise).toBe(4000);
    expect(usQuote.body.data.taxPaise).toBe(0);
    expect(usQuote.body.data.totalPayablePaise).toBe(21910);

    // Submit order to US
    const submitRes = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerToken}`)
      .set("Idempotency-Key", "mm-us-order-key-0001")
      .send({
        quoteId: usQuote.body.data.quoteId,
        addressId: usAddrId,
        shippingMethod: "standard",
        paymentMethod: "card",
        couponCode: "GLOBAL10",
      })
      .expect(201);
    const usOrder = submitRes.body.data.order;
    expect(usOrder.currencyCode).toBe("USD");
    expect(usOrder.marketCode).toBe("US");
    expect(usOrder.totalPayablePaise).toBe(21910);
    expect(usOrder.returnWindowDaysSnapshot).toBe(0);

    // Simulate payment capture in USD
    await request(app.getHttpServer())
      .post("/api/v1/store/payments/sandbox/simulate")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderNumber: usOrder.orderNumber,
        paymentTransactionRef: submitRes.body.data.paymentTransactionRef,
        outcome: "capture",
        maskedInstrument: "Sandbox Visa •••• 4242",
      })
      .expect(201);

    // Verify payments list records USD capture before delivery
    const paymentsRes = await request(app.getHttpServer())
      .get("/api/v1/admin/payments")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .expect(200);
    const payList = Array.isArray(paymentsRes.body.data)
      ? paymentsRes.body.data
      : paymentsRes.body.data.data;
    const usPayment = payList.find(
      (p: { orderId: string }) => p.orderId === usOrder.id,
    );
    expect(usPayment.currencyCode).toBe("USD");
    expect(usPayment.amountPaise).toBe(21910);

    // Fulfil & deliver order, then verify 0-day return window snapshot blocks customer return request
    await dbService.db
      .update(products)
      .set({ returnEligible: true })
      .where(eq(products.id, productAId));
    const currentOrderRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/orders/${usOrder.id}`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .expect(200);
    if (currentOrderRes.body.data.orderStatus === "pending") {
      await request(app.getHttpServer())
        .patch(`/api/v1/admin/orders/${usOrder.id}/status`)
        .set("Authorization", `Bearer ${adminAal2Token}`)
        .send({ orderStatus: "confirmed" })
        .expect(200);
    }
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${usOrder.id}/status`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({ orderStatus: "processing", fulfilmentStatus: "processing" })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${usOrder.id}/status`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({ fulfilmentStatus: "packed", shippingStatus: "ready_for_pickup" })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${usOrder.id}/status`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({ shippingStatus: "in_transit" })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${usOrder.id}/status`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({ shippingStatus: "out_for_delivery" })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${usOrder.id}/status`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({ orderStatus: "completed", fulfilmentStatus: "fulfilled", shippingStatus: "delivered" })
      .expect(200);
    await request(app.getHttpServer())
      .post("/api/v1/store/returns")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        orderRef: usOrder.orderNumber,
        orderItemId: usOrder.items[0].id,
        requestType: "return",
        quantity: 1,
        reason: "Changed mind",
        customerDescription: "Requesting return on a final-sale international order.",
      })
      .expect(422);

    // Execute partial goodwill refund in USD after delivery
    const refundRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/payments/${usPayment.id}/refunds`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .set("Idempotency-Key", "mm-us-refund-0001")
      .send({
        amountPaise: 5000,
        reason: "Partial goodwill adjustment",
      })
      .expect(201);
    expect(refundRes.body.data.amountPaise).toBe(5000);
    const refundDb = await rawPool.query<{ currency_code: string }>(
      `SELECT currency_code FROM refunds WHERE id = $1`,
      [refundRes.body.data.id],
    );
    expect(refundDb.rows[0]?.currency_code?.trim()).toBe("USD");

    // Analytics strictly isolates INR vs USD (NEVER mixes currencies!)
    const [inrAnalytics, usdAnalytics] = await Promise.all([
      request(app.getHttpServer())
        .get("/api/v1/admin/analytics/dashboard?currencyCode=INR")
        .set("Authorization", `Bearer ${adminAal2Token}`)
        .expect(200),
      request(app.getHttpServer())
        .get("/api/v1/admin/analytics/dashboard?currencyCode=USD")
        .set("Authorization", `Bearer ${adminAal2Token}`)
        .expect(200),
    ]);
    expect(inrAnalytics.body.data.sales.capturedRevenuePaise).toBe(0);
    expect(usdAnalytics.body.data.sales.capturedRevenuePaise).toBe(21910);
    expect(usdAnalytics.body.data.sales.refundsPaise).toBe(5000);
    expect(usdAnalytics.body.data.sales.availableCurrencies).toContain("USD");

    // Verify USD CSV export headers are labelled (USD), never (INR)
    const usdCsvRes = await request(app.getHttpServer())
      .get("/api/v1/admin/analytics/export/sales?currencyCode=USD")
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .expect(200);
    expect(usdCsvRes.text).toContain("Captured Revenue (USD)");
    expect(usdCsvRes.text).not.toContain("(INR)");

    // Verify immediate HotCache invalidation when updating product market visibility
    await request(app.getHttpServer())
      .put(`/api/v1/admin/products/${productBId}/market-prices`)
      .set("Authorization", `Bearer ${adminAal2Token}`)
      .send({
        entries: [{ countryCode: "US", isVisible: true, sellingPriceMinor: 14900 }],
      })
      .expect(200);
    const usListAfterInvalidate = await request(app.getHttpServer())
      .get("/api/v1/store/products?country=US")
      .expect(200);
    expect(usListAfterInvalidate.body.data.length).toBe(2);
  });
});

