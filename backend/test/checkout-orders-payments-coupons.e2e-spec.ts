import "reflect-metadata";
import { createHmac } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import request from "supertest";
import type { BackendEnv } from "../src/config/env.schema";
import { DatabaseService } from "../src/database/database.service";
import { runSqlMigrations } from "../src/database/migrate";
import { rollbackLatestMigration } from "../src/database/rollback";
import { seedFoundationDatabase } from "../src/database/seed";
import {
  categories,
  checkoutQuotes,
  coupons,
  customers,
  inventoryBalances,
  inventoryMovements,
  orders,
  paymentTransactions,
  products,
  productVariants,
  staffMembers,
  staffRoles,
  stockReservations,
  storeSettings,
  taxClasses,
  userProfiles,
  webhookEvents,
} from "../src/database/schema";
import { SandboxGatewayAdapter } from "../src/modules/payments/adapters/sandbox-gateway.adapter";
import {
  type EphemeralPostgresContext,
  type LocalJwksServer,
  startEphemeralPostgres,
  startLocalJwksServer,
} from "./helpers/pg-test-harness";

const IDS = {
  financeStaff: "1010aaaa-1111-4111-8111-111111111111",
  orderManager: "2020bbbb-2222-4222-8222-222222222222",
  supportStaff: "3030cccc-3333-4333-8333-333333333333",
  storeManager: "6060ffff-6666-4666-8666-666666666666",
  customerA: "4040dddd-4444-4444-8444-444444444444",
  customerB: "5050eeee-5555-4555-8555-555555555555",
};

describe("Phase 4.3 Checkout, Orders, Payments, Webhooks, Refunds & Coupons E2E", () => {
  let pgCtx: EphemeralPostgresContext;
  let jwksServer: LocalJwksServer;
  let app: INestApplication;
  let dbService: DatabaseService;
  let sandboxAdapter: SandboxGatewayAdapter;
  let rawPool: Pool;
  let originalEnv: NodeJS.ProcessEnv;

  let financeAal2Token: string;
  let financeAal1Token: string;
  let orderManagerToken: string;
  let storeManagerToken: string;
  let supportToken: string;
  let customerAToken: string;
  let customerBToken: string;

  let categoryId: string;
  let otherCategoryId: string;
  let verifiedTaxClassId: string;
  let exclusiveTaxClassId: string;
  let sareeProductId: string;
  let sareeVariantMId: string;
  let customProductId: string;
  let customVariantId: string;
  let restrictedProductId: string;
  let restrictedVariantId: string;

  beforeAll(async () => {
    originalEnv = { ...process.env };
    pgCtx = await startEphemeralPostgres();
    jwksServer = await startLocalJwksServer();

    process.env.NODE_ENV = "test";
    process.env.PORT = "4013";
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
    expect(migRes.applied).toEqual([
      "0001_foundation_identity_rbac_settings.sql",
      "0002_foundation_catalog_and_rls.sql",
      "0003_catalog_media_enhancements_and_audit.sql",
      "0004_inventory_reservations_cart_wishlist.sql",
      "0005_addresses_checkout_orders.sql",
      "0006_payments_refunds_webhooks_coupons.sql",
      "0007_manual_shipments_and_notifications.sql",
      "0008_support_and_returns.sql",
      "0009_cms_builder_and_publishing.sql",
      "0010_crm_notes_and_segments.sql",
      "0011_verified_reviews_and_ratings.sql",
      "0012_email_marketing_campaigns_and_suppression.sql",
      "0013_back_in_stock_alerts.sql",
      "0014_newsletter_leads.sql",
      "0015_multi_market_currency_pricing.sql",
      "0016_audit_hardening_constraints_and_indexes.sql",
      "0017_round4_lifecycle_and_constraints.sql",
    ]);

    // Verify clean rollback of latest migration & clean re-application
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0017_round4_lifecycle_and_constraints.sql",
    );
    const reapplied = await runSqlMigrations(pgCtx.databaseUrl);
    expect(reapplied.applied).toEqual([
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

    app = moduleFixture.createNestApplication();
    const configService = app.get<ConfigService<BackendEnv, true>>(ConfigService);
    configureAppSecurityAndDocs(app, configService);
    await app.init();

    dbService = app.get(DatabaseService);
    sandboxAdapter = app.get(SandboxGatewayAdapter);
    rawPool = new Pool({ connectionString: pgCtx.databaseUrl });

    const roles = await dbService.db.select().from(staffRoles);
    const roleMap = new Map(roles.map((r) => [r.roleKey, r.id]));

    await dbService.db.insert(userProfiles).values([
      {
        id: IDS.financeStaff,
        email: "finance@thol.local",
        fullName: "Meera Finance",
        phone: "9876543210",
        emailVerified: true,
      },
      {
        id: IDS.orderManager,
        email: "orders@thol.local",
        fullName: "Kabir Order Manager",
        phone: "9876543211",
        emailVerified: true,
      },
      {
        id: IDS.supportStaff,
        email: "support@thol.local",
        fullName: "Riya Support",
        phone: "9876543212",
        emailVerified: true,
      },
      {
        id: IDS.storeManager,
        email: "storemgr@thol.local",
        fullName: "Neha Store Manager",
        phone: "9876543219",
        emailVerified: true,
      },
      {
        id: IDS.customerA,
        email: "aditi@thol.local",
        fullName: "Aditi Kapoor",
        phone: "9811122233",
        emailVerified: true,
      },
      {
        id: IDS.customerB,
        email: "kavya@thol.local",
        fullName: "Kavya Malhotra",
        phone: "9822233344",
        emailVerified: true,
      },
    ]);

    await dbService.db.insert(staffMembers).values([
      {
        userId: IDS.financeStaff,
        roleId: roleMap.get("FINANCE")!,
        status: "active",
        isActive: true,
        mfaRequired: true,
      },
      {
        userId: IDS.orderManager,
        roleId: roleMap.get("ORDER_MANAGER")!,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
      {
        userId: IDS.supportStaff,
        roleId: roleMap.get("CUSTOMER_SUPPORT")!,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
      {
        userId: IDS.storeManager,
        roleId: roleMap.get("STORE_MANAGER")!,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
    ]);

    await dbService.db.insert(customers).values([
      { userId: IDS.customerA, status: "active" },
      { userId: IDS.customerB, status: "active" },
    ]);

    financeAal2Token = await jwksServer.signToken({
      sub: IDS.financeStaff,
      email: "finance@thol.local",
      aal: "aal2",
    });
    financeAal1Token = await jwksServer.signToken({
      sub: IDS.financeStaff,
      email: "finance@thol.local",
      aal: "aal1",
    });
    orderManagerToken = await jwksServer.signToken({
      sub: IDS.orderManager,
      email: "orders@thol.local",
      aal: "aal2",
    });
    storeManagerToken = await jwksServer.signToken({
      sub: IDS.storeManager,
      email: "storemgr@thol.local",
      aal: "aal2",
    });
    supportToken = await jwksServer.signToken({
      sub: IDS.supportStaff,
      email: "support@thol.local",
      aal: "aal2",
    });
    customerAToken = await jwksServer.signToken({
      sub: IDS.customerA,
      email: "aditi@thol.local",
    });
    customerBToken = await jwksServer.signToken({
      sub: IDS.customerB,
      email: "kavya@thol.local",
    });

    const catRows = await dbService.db.select().from(categories);
    categoryId = catRows[0]!.id;
    otherCategoryId = catRows[1]!.id;

    const [incTax] = await dbService.db
      .insert(taxClasses)
      .values({
        code: "CA_VERIFIED_SILK_12_INC",
        name: "CA Verified Apparel GST 12% Inclusive",
        hsnCode: "6204",
        rateBps: 1200,
        pricingMode: "inclusive",
        isVerifiedByCa: true,
        isActive: true,
      })
      .returning();
    verifiedTaxClassId = incTax!.id;

    const [excTax] = await dbService.db
      .insert(taxClasses)
      .values({
        code: "CA_VERIFIED_COUTURE_12_EXC",
        name: "CA Verified Couture GST 12% Exclusive",
        hsnCode: "5407",
        rateBps: 1200,
        pricingMode: "exclusive",
        isVerifiedByCa: true,
        isActive: true,
      })
      .returning();
    exclusiveTaxClassId = excTax!.id;

    const [p1] = await dbService.db
      .insert(products)
      .values({
        slug: "maharani-zari-saree-43",
        skuBase: "THOL-SAREE-43",
        name: "Maharani Zari Silk Saree",
        description: "Handwoven bridal silk saree.",
        mainCategoryId: categoryId,
        taxClassId: verifiedTaxClassId,
        status: "active",
        sellingPricePaise: 1_000_000, // ₹10,000
        costPricePaise: 420_000,
        returnEligible: true,
        codEligible: true,
      })
      .returning();
    sareeProductId = p1!.id;

    const [v1] = await dbService.db
      .insert(productVariants)
      .values({
        productId: sareeProductId,
        sku: "THOL-SAREE-43-M",
        size: "M",
        colourName: "Crimson Velvet",
        colourHex: "#8B1E3F",
        fabric: "Pure Mulberry Silk",
        status: "active",
      })
      .returning();
    sareeVariantMId = v1!.id;

    await dbService.db.insert(inventoryBalances).values({
      variantId: sareeVariantMId,
      productId: sareeProductId,
      onHandQty: 5,
      reservedQty: 0,
      verificationStatus: "verified",
      isTracked: true,
      verifiedAt: new Date(),
    });

    const [p2] = await dbService.db
      .insert(products)
      .values({
        slug: "bespoke-bridal-lehenga-43",
        skuBase: "THOL-CUSTOM-43",
        name: "Bespoke Bridal Lehenga Set",
        description: "Made-to-measure zardozi ensemble.",
        mainCategoryId: otherCategoryId,
        taxClassId: exclusiveTaxClassId,
        status: "active",
        sellingPricePaise: 2_000_000, // ₹20,000
        isCustomTailoringEnabled: true,
        customTailoringSurchargePaise: 250_000, // ₹2,500
        customTailoringLeadDays: 21,
        returnEligible: false,
        codEligible: true,
      })
      .returning();
    customProductId = p2!.id;

    const [v2] = await dbService.db
      .insert(productVariants)
      .values({
        productId: customProductId,
        sku: "THOL-CUSTOM-43-CS",
        size: "Custom Tailoring",
        colourName: "Bridal Maroon",
        colourHex: "#6D1B2A",
        isCustomTailoring: true,
        status: "active",
      })
      .returning();
    customVariantId = v2!.id;

    await dbService.db.insert(inventoryBalances).values({
      variantId: customVariantId,
      productId: customProductId,
      onHandQty: 4,
      reservedQty: 0,
      verificationStatus: "verified",
      isTracked: true,
      verifiedAt: new Date(),
    });

    const [p3] = await dbService.db
      .insert(products)
      .values({
        slug: "heirloom-limited-drape-43",
        skuBase: "THOL-LTD-43",
        name: "Heirloom Archival Drape",
        description: "Single unit collector drape.",
        mainCategoryId: categoryId,
        taxClassId: verifiedTaxClassId,
        status: "active",
        sellingPricePaise: 800_000, // ₹8,000
        codEligible: false,
      })
      .returning();
    restrictedProductId = p3!.id;

    const [v3] = await dbService.db
      .insert(productVariants)
      .values({
        productId: restrictedProductId,
        sku: "THOL-LTD-43-FS",
        size: "Free Size",
        colourName: "Ivory Gold",
        colourHex: "#D4AF37",
        status: "active",
      })
      .returning();
    restrictedVariantId = v3!.id;

    await dbService.db.insert(inventoryBalances).values({
      variantId: restrictedVariantId,
      productId: restrictedProductId,
      onHandQty: 1,
      reservedQty: 0,
      verificationStatus: "verified",
      isTracked: true,
      verifiedAt: new Date(),
    });
  }, 60_000);

  afterAll(async () => {
    await rawPool?.end();
    await app?.close();
    await jwksServer?.close();
    await pgCtx?.stop();
    process.env = originalEnv;
  });

  function signSandboxWebhook(bodyObj: Record<string, unknown>) {
    const rawStr = JSON.stringify(bodyObj);
    const sig = sandboxAdapter.signWebhookBody(Buffer.from(rawStr, "utf8"));
    return { raw: rawStr, sig };
  }

  // -----------------------------------------------------------------------
  // STAGE 4.3A — ADDRESSES & POLICY GATES
  // -----------------------------------------------------------------------
  let customerAHomeAddrId: string;
  let customerAWorkAddrId: string;

  it("1. Supports customer address CRUD, default switching, and cross-customer isolation", async () => {
    const createHome = await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        label: "Home",
        recipientName: "Aditi Kapoor",
        phone: "9811122233",
        email: "aditi@thol.local",
        line1: "14, Civil Lines",
        landmark: "Near Company Bagh",
        city: "Amritsar",
        state: "Punjab",
        pincode: "143001",
      })
      .expect(201);

    customerAHomeAddrId = createHome.body.data.id;
    expect(createHome.body.data.isDefault).toBe(true);
    expect(createHome.body.data.landmark).toBe("Near Company Bagh");

    const createWork = await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        label: "Work",
        recipientName: "Aditi Kapoor",
        phone: "9811122233",
        line1: "Suite 21, Cyber Hub",
        city: "Gurugram",
        state: "Haryana",
        pincode: "122002",
      })
      .expect(201);

    customerAWorkAddrId = createWork.body.data.id;
    expect(createWork.body.data.isDefault).toBe(false);

    // Customer B cannot read or mutate Customer A's address
    await request(app.getHttpServer())
      .patch(`/api/v1/addresses/${customerAWorkAddrId}`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({ city: "Mumbai" })
      .expect(404);

    // Edit and promote Work to default
    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/addresses/${customerAWorkAddrId}/default`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({})
      .expect(200);
    expect(updated.body.data.isDefault).toBe(true);

    // Restore Home as default
    await request(app.getHttpServer())
      .patch(`/api/v1/addresses/${customerAHomeAddrId}/default`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({})
      .expect(200);
  });

  it("2. Rejects checkout quote & submit when store tax or shipping policies remain unconfigured (no hardcoded GST/shipping)", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: sareeVariantMId, quantity: 1 })
      .expect(201);

    // By default seed, taxConfigured=false & shippingPolicyConfigured=false
    const unconfiguredTax = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/quote")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ shippingMethod: "standard", paymentMethod: "upi" })
      .expect(422);
    expect(unconfiguredTax.body.error.code).toBe("TAX_CONFIGURATION_REQUIRED");

    // Configure tax ONLY -> still blocks unconfigured shipping policy
    await dbService.db
      .update(storeSettings)
      .set({
        taxConfigured: true,
        taxPricingMode: "inclusive",
        defaultTaxClassId: verifiedTaxClassId,
      })
      .where(eq(storeSettings.singletonKey, "default"));

    const unconfiguredShip = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/quote")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ shippingMethod: "standard", paymentMethod: "upi" })
      .expect(422);
    expect(unconfiguredShip.body.error.code).toBe("SHIPPING_POLICY_REQUIRED");

    // Now configure explicit store policies cleanly (free shipping >= ₹15,000, standard ₹250, expedited ₹600, COD cap ₹15,000)
    await dbService.db
      .update(storeSettings)
      .set({
        gstin: "03AAACR5055K1Z7",
        taxConfigured: true,
        taxPricingMode: "inclusive",
        shippingPolicyConfigured: true,
        shippingFeePaise: 25_000, // ₹250
        freeShippingThresholdPaise: 1_500_000, // ₹15,000
        expeditedShippingFeePaise: 60_000, // ₹600
        codEnabled: true,
        codMaxOrderPaise: 1_500_000, // ₹15,000
        codFeePaise: 0,
        customTailoringCancellationAllowed: false,
        customTailoringReturnEligible: false,
        customTailoringCodEligible: false,
        allowPartialRefunds: true,
      })
      .where(eq(storeSettings.singletonKey, "default"));
  });

  // -----------------------------------------------------------------------
  // STAGE 4.3A/4.3B/4.3D — QUOTE, COUPON, SNAPSHOTS, IDEMPOTENCY, CAPTURE
  // -----------------------------------------------------------------------
  let firstOrderId: string;
  let firstOrderNumber: string;
  let firstPaymentId: string;
  let firstGatewayOrderId: string;

  it("3. Computes server-authoritative quote, rejects tampered/expired quote, enforces idempotency, and captures payment", async () => {
    // Unauthorized role cannot create promo coupon
    await request(app.getHttpServer())
      .post("/api/v1/admin/coupons")
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        code: "ROYAL10",
        name: "10% Royal Couture Offer",
        discountType: "percentage",
        discountValue: 10,
      })
      .expect(403);

    // Create active coupon as Store Manager (has marketing:create): ROYAL10 (10% off saree/catalog, max ₹1,500)
    const createCpn = await request(app.getHttpServer())
      .post("/api/v1/admin/coupons")
      .set("Authorization", `Bearer ${storeManagerToken}`)
      .send({
        code: "ROYAL10",
        name: "10% Royal Couture Offer",
        discountType: "percentage",
        discountValue: 10,
        minOrderPaise: 500_000,
        maxDiscountPaise: 150_000,
        usageLimit: 50,
        perCustomerLimit: 1,
        isActive: true,
      })
      .expect(201);
    expect(createCpn.body.data.code).toBe("ROYAL10");

    // Quote with ROYAL10: ₹10,000 saree -> ₹1,000 discount -> ₹9,000 discounted -> + ₹250 standard shipping (< ₹15,000) -> ₹9,250 payable
    const quoteRes = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/quote")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        addressId: customerAHomeAddrId,
        shippingMethod: "standard",
        paymentMethod: "upi",
        couponCode: "ROYAL10",
      })
      .expect(201);

    const q = quoteRes.body.data;
    expect(q.subtotalPaise).toBe(1_000_000);
    expect(q.discountPaise).toBe(100_000);
    expect(q.shippingPaise).toBe(25_000);
    expect(q.totalPayablePaise).toBe(925_000);
    expect(q.items[0].hsnCode).toBe("6204");
    expect(q.items[0].gstRateBps).toBe(1200);
    expect(q.items[0].taxAmountPaise).toBeGreaterThan(0);

    // Expired quote rejection test
    const [expiredQ] = await dbService.db
      .insert(checkoutQuotes)
      .values({
        customerId: (
          await dbService.db
            .select({ id: customers.id })
            .from(customers)
            .where(eq(customers.userId, IDS.customerA))
        )[0]!.id,
        currencyCode: "INR",
        shippingMethod: "standard",
        paymentMethod: "upi",
        quotePayloadJson: q,
        subtotalPaise: q.subtotalPaise,
        discountPaise: q.discountPaise,
        taxPaise: q.taxPaise,
        shippingPaise: q.shippingPaise,
        totalPayablePaise: q.totalPayablePaise,
        expiresAt: new Date(Date.now() - 60_000),
      })
      .returning();

    const expErr = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Idempotency-Key", "chk-expired-quote-1")
      .send({
        quoteId: expiredQ!.id,
        addressId: customerAHomeAddrId,
        shippingMethod: "standard",
        paymentMethod: "upi",
      })
      .expect(410);
    expect(expErr.body.error.code).toBe("QUOTE_EXPIRED");

    // Missing Idempotency-Key rejected
    await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        quoteId: q.quoteId,
        addressId: customerAHomeAddrId,
        shippingMethod: "standard",
        paymentMethod: "upi",
      })
      .expect(400);

    // Submit valid checkout -> creates pending order + active 15m reservation
    const submitRes = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Idempotency-Key", "chk-valid-order-001")
      .send({
        quoteId: q.quoteId,
        addressId: customerAHomeAddrId,
        shippingMethod: "standard",
        paymentMethod: "upi",
        couponCode: "ROYAL10",
      })
      .expect(201);

    const submitted = submitRes.body.data;
    expect(submitted.idempotent).toBe(false);
    expect(submitted.order.orderStatus).toBe("pending");
    expect(submitted.order.paymentStatus).toBe("initiated");
    expect(submitted.order.totalPayablePaise).toBe(925_000);
    expect(submitted.attemptNumber).toBe(1);

    firstOrderId = submitted.order.id;
    firstOrderNumber = submitted.order.orderNumber;
    firstPaymentId = submitted.paymentAttemptId;
    firstGatewayOrderId = submitted.gatewaySession.gatewayOrderId;

    // Duplicate retry with identical Idempotency-Key returns cached order idempotently
    const replayRes = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Idempotency-Key", "chk-valid-order-001")
      .send({
        quoteId: q.quoteId,
        addressId: customerAHomeAddrId,
        shippingMethod: "standard",
        paymentMethod: "upi",
        couponCode: "ROYAL10",
      })
      .expect(201);
    expect(replayRes.body.data.idempotent).toBe(true);
    expect(replayRes.body.data.order.id).toBe(firstOrderId);

    // Same key with mismatched payload fails 409 conflict
    await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Idempotency-Key", "chk-valid-order-001")
      .send({
        quoteId: q.quoteId,
        addressId: customerAHomeAddrId,
        shippingMethod: "expedited",
        paymentMethod: "upi",
      })
      .expect(409);

    // Inventory hold exists right now before payment: available = 4 (onHand=5, reserved=1)
    const [balDuringHold] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, sareeVariantMId));
    expect(balDuringHold!.onHandQty).toBe(5);
    expect(balDuringHold!.reservedQty).toBe(1);

    // Customer B cannot access Customer A's order
    await request(app.getHttpServer())
      .get(`/api/v1/store/orders/${firstOrderNumber}`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .expect(404);

    // Tampered gateway signature rejected 400
    await request(app.getHttpServer())
      .post("/api/v1/store/payments/verify")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        orderNumber: firstOrderNumber,
        provider: "sandbox",
        gatewayOrderId: firstGatewayOrderId,
        gatewayPaymentId: "pay_test_1",
        gatewaySignature: "forgedsignature0000",
      })
      .expect(400);

    // Valid cryptographic client signature confirms payment & consumes stock reservation
    const sig = sandboxAdapter.signClientPayment(
      firstGatewayOrderId,
      "pay_test_1",
    );
    const verifyRes = await request(app.getHttpServer())
      .post("/api/v1/store/payments/verify")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        orderNumber: firstOrderNumber,
        provider: "sandbox",
        gatewayOrderId: firstGatewayOrderId,
        gatewayPaymentId: "pay_test_1",
        gatewaySignature: sig,
      })
      .expect(201);

    expect(verifyRes.body.data.verified).toBe(true);
    expect(verifyRes.body.data.orderStatus).toBe("confirmed");
    expect(verifyRes.body.data.paymentStatus).toBe("successful");

    // Duplicate verification call is idempotent
    const verifyReplay = await request(app.getHttpServer())
      .post("/api/v1/store/payments/verify")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        orderNumber: firstOrderNumber,
        provider: "sandbox",
        gatewayOrderId: firstGatewayOrderId,
        gatewayPaymentId: "pay_test_1",
        gatewaySignature: sig,
      })
      .expect(201);
    expect(verifyReplay.body.data.idempotent).toBe(true);

    // Stock consumed atomically: onHand=4, reserved=0, sold=1
    const [balAfterCapture] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, sareeVariantMId));
    expect(balAfterCapture!.onHandQty).toBe(4);
    expect(balAfterCapture!.reservedQty).toBe(0);
    expect(balAfterCapture!.soldQty).toBe(1);

    // Snapshot immutability check: editing live product name & price must NOT alter historical order snapshot
    await dbService.db
      .update(products)
      .set({ name: "RENAMED SAREE 99999", sellingPricePaise: 9_999_900 })
      .where(eq(products.id, sareeProductId));

    const invoiceRes = await request(app.getHttpServer())
      .get(`/api/v1/store/orders/${firstOrderNumber}/invoice`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(invoiceRes.body.data.items[0].productName).toBe(
      "Maharani Zari Silk Saree",
    );
    expect(invoiceRes.body.data.items[0].unitPricePaise).toBe(1_000_000);
    expect(invoiceRes.body.data.sellerGstin).toBe("03AAACR5055K1Z7");

    // Restore original product price/name for subsequent tests
    await dbService.db
      .update(products)
      .set({ name: "Maharani Zari Silk Saree", sellingPricePaise: 1_000_000 })
      .where(eq(products.id, sareeProductId));
  });

  // -----------------------------------------------------------------------
  // STAGE 4.3C — WEBHOOKS (HMAC, DEDUP, OUT-OF-ORDER) & MFA REFUNDS
  // -----------------------------------------------------------------------
  it("4. Validates raw-body webhook signatures, deduplicates events, ignores out-of-order failures, and enforces MFA + remaining limits on refunds", async () => {
    // 4a. Unverified webhook signature returns 401
    await request(app.getHttpServer())
      .post("/api/v1/webhooks/sandbox")
      .set("x-sandbox-signature", "bad_hmac_signature")
      .send({
        id: "evt_forged_1",
        event: "payment.failed",
        gatewayOrderId: firstGatewayOrderId,
      })
      .expect(401);

    // 4b. Out-of-order payment.failed webhook arriving AFTER capture does NOT downgrade successful order
    const failBody = {
      id: "evt_out_of_order_fail_1",
      event: "payment.failed",
      gatewayOrderId: firstGatewayOrderId,
      gatewayPaymentId: "pay_test_1",
      amountPaise: 925_000,
      failureReason: "Delayed bank failure webhook",
    };
    const signedFail = signSandboxWebhook(failBody);
    const outOfOrderRes = await request(app.getHttpServer())
      .post("/api/v1/webhooks/sandbox")
      .set("Content-Type", "application/json")
      .set("x-sandbox-signature", signedFail.sig)
      .send(signedFail.raw)
      .expect(200);
    expect(outOfOrderRes.body.data.ignoredOutOfOrder).toBe(true);

    // Duplicate delivery of the exact same event ID is ignored cleanly
    const dupRes = await request(app.getHttpServer())
      .post("/api/v1/webhooks/sandbox")
      .set("Content-Type", "application/json")
      .set("x-sandbox-signature", signedFail.sig)
      .send(signedFail.raw)
      .expect(200);
    expect(dupRes.body.data.duplicate).toBe(true);

    // Confirm order remains confirmed + successful
    const ordStillOk = await request(app.getHttpServer())
      .get(`/api/v1/admin/orders/${firstOrderId}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .expect(200);
    expect(ordStillOk.body.data.orderStatus).toBe("confirmed");
    expect(ordStillOk.body.data.paymentStatus).toBe("successful");

    // 4c. Refund security & caps: aal1 rejected -> non-finance role rejected -> aal2 partial + remainder + over-refund rejected
    await request(app.getHttpServer())
      .post(`/api/v1/admin/payments/${firstPaymentId}/refunds`)
      .set("Authorization", `Bearer ${financeAal1Token}`)
      .set("Idempotency-Key", "rfnd-test-1")
      .send({ amountPaise: 300_000, reason: "MFA check" })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/payments/${firstPaymentId}/refunds`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .set("Idempotency-Key", "rfnd-test-2")
      .send({ amountPaise: 300_000, reason: "Role check" })
      .expect(403);

    // Partial refund ₹3,000 (300,000 paise)
    const part1 = await request(app.getHttpServer())
      .post(`/api/v1/admin/payments/${firstPaymentId}/refunds`)
      .set("Authorization", `Bearer ${financeAal2Token}`)
      .set("Idempotency-Key", "rfnd-part-1")
      .send({ amountPaise: 300_000, reason: "Partial sizing courtesy credit" })
      .expect(201);
    expect(part1.body.data.refundType).toBe("partial");
    expect(part1.body.data.status).toBe("succeeded");

    // Idempotent replay does NOT double-refund
    const part1Replay = await request(app.getHttpServer())
      .post(`/api/v1/admin/payments/${firstPaymentId}/refunds`)
      .set("Authorization", `Bearer ${financeAal2Token}`)
      .set("Idempotency-Key", "rfnd-part-1")
      .send({ amountPaise: 300_000, reason: "Partial sizing courtesy credit" })
      .expect(201);
    expect(part1Replay.body.data.id).toBe(part1.body.data.id);

    // Over-refund ₹7,000 (700,000 paise > remaining ₹6,250) rejected 409
    const overErr = await request(app.getHttpServer())
      .post(`/api/v1/admin/payments/${firstPaymentId}/refunds`)
      .set("Authorization", `Bearer ${financeAal2Token}`)
      .set("Idempotency-Key", "rfnd-over-1")
      .send({ amountPaise: 700_000, reason: "Over refund attempt" })
      .expect(409);
    expect(overErr.body.error.code).toBe("REFUND_EXCEEDS_REMAINING");

    // Exact remaining ₹6,250 (625,000 paise) moves order paymentStatus to 'refunded'
    await request(app.getHttpServer())
      .post(`/api/v1/admin/payments/${firstPaymentId}/refunds`)
      .set("Authorization", `Bearer ${financeAal2Token}`)
      .set("Idempotency-Key", "rfnd-part-2")
      .send({ amountPaise: 625_000, reason: "Final refund settlement" })
      .expect(201);

    const ordRefunded = await request(app.getHttpServer())
      .get(`/api/v1/admin/orders/${firstOrderId}`)
      .set("Authorization", `Bearer ${financeAal2Token}`)
      .expect(200);
    expect(ordRefunded.body.data.paymentStatus).toBe("refunded");
    expect(ordRefunded.body.data.refundedPaise).toBe(925_000);
  });

  // -----------------------------------------------------------------------
  // STAGE 4.3C/4.3B — ORDER STATE MACHINE, CUSTOM TAILORING, RETRY & COD
  // -----------------------------------------------------------------------
  it("5. Enforces split state-machine transitions, custom tailoring snapshots, COD eligibility rules, and payment retries", async () => {
    // Customer B adds custom bridal lehenga (₹20,000 + ₹2,500 tailoring surcharge = ₹22,500 base + 12% exclusive GST!)
    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({
        variantId: customVariantId,
        quantity: 1,
        customMeasurements: "Bust 34, Waist 28, Length 43",
      })
      .expect(201);

    // Custom tailoring exceeds COD cap AND customTailoringCodEligible=false -> COD blocked
    const quoteCustom = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/quote")
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({
        shippingMethod: "atelier_pickup",
        paymentMethod: "upi",
      })
      .expect(201);

    expect(quoteCustom.body.data.hasCustomTailoring).toBe(true);
    expect(quoteCustom.body.data.codEligibility.eligible).toBe(false);
    // 22,500 base + 12% exclusive tax (2,700) = ₹25,200 (2,520,000 paise)
    expect(quoteCustom.body.data.totalPayablePaise).toBe(2_520_000);

    await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerBToken}`)
      .set("Idempotency-Key", "chk-cod-blocked-custom")
      .send({
        customerName: "Kavya Malhotra",
        customerEmail: "kavya@thol.local",
        customerPhone: "9822233344",
        shippingMethod: "atelier_pickup",
        paymentMethod: "cod",
      })
      .expect(422);

    // Submit prepaid custom order -> Attempt #1 fails -> Retry Attempt #2 succeeds
    const subCustom = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerBToken}`)
      .set("Idempotency-Key", "chk-custom-prepaid-1")
      .send({
        customerName: "Kavya Malhotra",
        customerEmail: "kavya@thol.local",
        customerPhone: "9822233344",
        shippingMethod: "atelier_pickup",
        paymentMethod: "card",
      })
      .expect(201);

    const custOrderId = subCustom.body.data.order.id;
    const custOrderNum = subCustom.body.data.order.orderNumber;
    expect(subCustom.body.data.order.items[0].customization).toBeTruthy();

    // Staff cannot mark unpaid online order as 'processing' / 'packed'
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${custOrderId}/status`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ orderStatus: "processing" })
      .expect(409);

    // Simulate failure via sandbox simulator on attempt 1
    const simFail = await request(app.getHttpServer())
      .post("/api/v1/store/payments/sandbox/simulate")
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({ orderNumber: custOrderNum, outcome: "fail" })
      .expect(201);
    expect(simFail.body.data.paymentStatus).toBe("failed");

    // Retry payment -> creates Attempt #2
    const retryRes = await request(app.getHttpServer())
      .post(`/api/v1/store/orders/${custOrderNum}/retry-payment`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({ paymentMethod: "upi" })
      .expect(201);
    expect(retryRes.body.data.attemptNumber).toBe(2);

    // Complete Attempt #2 cleanly
    const simOk = await request(app.getHttpServer())
      .post("/api/v1/store/payments/sandbox/simulate")
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({ orderNumber: custOrderNum, outcome: "capture" })
      .expect(201);
    expect(simOk.body.data.orderStatus).toBe("confirmed");

    // Customer cannot cancel custom order because customTailoringCancellationAllowed=false
    await request(app.getHttpServer())
      .post(`/api/v1/store/orders/${custOrderNum}/cancel`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({ reason: "Changed mind" })
      .expect(409);

    // Staff valid split transitions: shipping cannot jump directly from not_shipped to delivered before packed
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${custOrderId}/status`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ shippingStatus: "delivered" })
      .expect(409);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${custOrderId}/status`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ orderStatus: "processing", fulfilmentStatus: "processing" })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${custOrderId}/status`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ fulfilmentStatus: "packed", shippingStatus: "ready_for_pickup" })
      .expect(200);

    // Cannot cancel once dispatched in transit
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/orders/${custOrderId}/status`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ shippingStatus: "in_transit" })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/orders/${custOrderId}/cancel`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ reason: "Too late" })
      .expect(409);

    // Eligible COD checkout test (₹10,000 <= ₹15,000 COD ceiling)
    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: sareeVariantMId, quantity: 1 })
      .expect(201);

    const codSubmit = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Idempotency-Key", "chk-cod-eligible-1")
      .send({
        addressId: customerAHomeAddrId,
        shippingMethod: "atelier_pickup",
        paymentMethod: "cod",
      })
      .expect(201);

    const codOrder = codSubmit.body.data.order;
    expect(codOrder.paymentMethod).toBe("cod");
    expect(codOrder.orderStatus).toBe("confirmed");
    expect(codOrder.codCollectionStatus).toBe("pending_collection");

    // Pre-dispatch customer cancellation on COD saree restores stock cleanly!
    const [balBeforeCancel] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, sareeVariantMId));

    await request(app.getHttpServer())
      .post(`/api/v1/store/orders/${codOrder.orderNumber}/cancel`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ reason: "Need a different size" })
      .expect(201);

    const [balAfterCancel] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, sareeVariantMId));
    expect(balAfterCancel!.onHandQty).toBe(balBeforeCancel!.onHandQty + 1);
  });

  // -----------------------------------------------------------------------
  // STAGE 4.3D & 4.3C — COUPON RACE CONCURRENCY + LATE PAYMENT RECOVERY
  // -----------------------------------------------------------------------
  it("6. Prevents concurrent coupon oversubscription under race load and triggers late-capture auto-refund when stock sells out after reservation expiry", async () => {
    // 6a. Coupon Race Test (usageLimit = 1): Customer A & Customer B race simultaneously
    await request(app.getHttpServer())
      .post("/api/v1/admin/coupons")
      .set("Authorization", `Bearer ${storeManagerToken}`)
      .send({
        code: "RACE1ONLY",
        name: "Single Drop Coupon",
        discountType: "fixed",
        discountValue: 100_000, // ₹1,000 off
        minOrderPaise: 500_000,
        usageLimit: 1,
        perCustomerLimit: 1,
        isActive: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: sareeVariantMId, quantity: 1 })
      .expect(201);

    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({ variantId: sareeVariantMId, quantity: 1 })
      .expect(201);

    const [raceA, raceB] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/store/checkout/submit")
        .set("Authorization", `Bearer ${customerAToken}`)
        .set("Idempotency-Key", "race-cpn-a")
        .send({
          customerName: "Aditi Kapoor",
          customerEmail: "aditi@thol.local",
          customerPhone: "9811122233",
          shippingMethod: "atelier_pickup",
          paymentMethod: "upi",
          couponCode: "RACE1ONLY",
        }),
      request(app.getHttpServer())
        .post("/api/v1/store/checkout/submit")
        .set("Authorization", `Bearer ${customerBToken}`)
        .set("Idempotency-Key", "race-cpn-b")
        .send({
          customerName: "Kavya Malhotra",
          customerEmail: "kavya@thol.local",
          customerPhone: "9822233344",
          shippingMethod: "atelier_pickup",
          paymentMethod: "upi",
          couponCode: "RACE1ONLY",
        }),
    ]);

    const raceStatuses = [raceA.status, raceB.status].sort();
    expect(raceStatuses).toEqual([201, 422]); // Strictly 1 wins coupon, 1 rejected cleanly!

    const [cpnRow] = await dbService.db
      .select()
      .from(coupons)
      .where(eq(coupons.code, "RACE1ONLY"));
    expect(cpnRow!.timesUsed).toBe(1);

    // Clear remaining unpaid carts cleanly before late-capture test
    await request(app.getHttpServer())
      .delete("/api/v1/store/cart")
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .delete("/api/v1/store/cart")
      .set("Authorization", `Bearer ${customerBToken}`)
      .expect(200);

    // 6b. Late successful payment webhook recovery:
    // Customer A places pending order for final unit (restrictedVariantId, qty 1 available)
    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: restrictedVariantId, quantity: 1 })
      .expect(201);

    const lateOrderRes = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Idempotency-Key", "late-capture-order-1")
      .send({
        addressId: customerAHomeAddrId,
        shippingMethod: "standard",
        paymentMethod: "upi",
      })
      .expect(201);

    const lateOrderId = lateOrderRes.body.data.order.id;
    const lateOrderNum = lateOrderRes.body.data.order.orderNumber;
    const lateGatewayOrderId = lateOrderRes.body.data.gatewaySession.gatewayOrderId;
    const lateResGroupId = lateOrderRes.body.data.reservationGroupId;

    // Simulate reservation TTL expiry BEFORE payment settles, then Customer B buys that final unit!
    await dbService.db
      .update(stockReservations)
      .set({ expiresAt: new Date(Date.now() - 10_000) })
      .where(eq(stockReservations.reservationGroupId, lateResGroupId));

    // Expiry sweep releases hold
    await rawPool.query(
      `UPDATE stock_reservations SET status = 'expired', released_at = NOW() WHERE reservation_group_id = $1`,
      [lateResGroupId],
    );
    await dbService.db
      .update(inventoryBalances)
      .set({ reservedQty: 0 })
      .where(eq(inventoryBalances.variantId, restrictedVariantId));

    // Customer B buys that remaining 1 unit cleanly (simulating stock sellout while A's payment was delayed)
    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({ variantId: restrictedVariantId, quantity: 1 })
      .expect(201);

    const bBuyRes = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerBToken}`)
      .set("Idempotency-Key", "buyer-b-wins-last-unit")
      .send({
        customerName: "Kavya Malhotra",
        customerEmail: "kavya@thol.local",
        customerPhone: "9822233344",
        shippingMethod: "atelier_pickup",
        paymentMethod: "upi",
      })
      .expect(201);

    await request(app.getHttpServer())
      .post("/api/v1/store/payments/sandbox/simulate")
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({
        orderNumber: bBuyRes.body.data.order.orderNumber,
        outcome: "capture",
      })
      .expect(201);

    // Now onHand=0, reserved=0! Customer A's delayed webhook arrives claiming payment.captured!
    const lateWebhookBody = {
      id: "evt_late_capture_1",
      event: "payment.captured",
      gatewayOrderId: lateGatewayOrderId,
      gatewayPaymentId: "pay_late_recovery_1",
      amountPaise: lateOrderRes.body.data.order.totalPayablePaise,
      maskedInstrument: "Sandbox UPI (delayed@bank)",
    };
    const signedLate = signSandboxWebhook(lateWebhookBody);

    const lateWhRes = await request(app.getHttpServer())
      .post("/api/v1/webhooks/sandbox")
      .set("Content-Type", "application/json")
      .set("x-sandbox-signature", signedLate.sig)
      .send(signedLate.raw)
      .expect(200);

    expect(lateWhRes.body.data.autoRefundTriggered).toBe(true);

    // Confirm NEVER oversold (onHandQty >= 0), order cancelled, payment refunded automatically!
    const [finalRestrictedBal] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, restrictedVariantId));
    expect(finalRestrictedBal!.onHandQty).toBe(0);
    expect(finalRestrictedBal!.reservedQty).toBe(0);

    const [lateOrderAfter] = await dbService.db
      .select()
      .from(orders)
      .where(eq(orders.id, lateOrderId));
    expect(lateOrderAfter!.orderStatus).toBe("cancelled");
    expect(lateOrderAfter!.paymentStatus).toBe("refunded");
    expect(lateOrderAfter!.refundedPaise).toBe(
      lateOrderRes.body.data.order.totalPayablePaise,
    );

    const [trackedLate] = await dbService.db
      .select()
      .from(webhookEvents)
      .where(eq(webhookEvents.externalEventId, "evt_late_capture_1"));
    expect(trackedLate!.processingStatus).toBe("processed");
  });
});

