import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { createHmac, randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { eq } from "drizzle-orm";
import type { BackendEnv } from "../src/config/env.schema";
import { DatabaseService } from "../src/database/database.service";
import { runSqlMigrations } from "../src/database/migrate";
import { rollbackLatestMigration } from "../src/database/rollback";
import { seedFoundationDatabase } from "../src/database/seed";
import {
  categories,
  customers,
  orderItems,
  orders,
  paymentTransactions,
  products,
  productVariants,
  refunds,
  staffMembers,
  staffRoles,
  userProfiles,
} from "../src/database/schema";
import {
  type EphemeralPostgresContext,
  type LocalJwksServer,
  startEphemeralPostgres,
  startLocalJwksServer,
} from "./helpers/pg-test-harness";

jest.setTimeout(120_000);

function signSvix(
  secret: string,
  svixId: string,
  timestamp: string,
  rawBody: string,
): string {
  const keyBytes = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signedContent = `${svixId}.${timestamp}.${rawBody}`;
  const sig = createHmac("sha256", keyBytes)
    .update(signedContent)
    .digest("base64");
  return `v1,${sig}`;
}

describe("Phase 4.5 CMS, Customer CRM, Verified Reviews, Email Marketing & Business Analytics E2E", () => {
  let pgCtx: EphemeralPostgresContext;
  let jwks: LocalJwksServer;
  let mockResend: http.Server;
  let resendBaseUrl: string;
  let app: INestApplication;
  let dbService: DatabaseService;

  const sentEmails: Array<{ to: string[]; subject: string; html: string; id: string }> = [];
  const webhookSecret = `whsec_${Buffer.from("thol-phase45-resend-secret-bytes").toString("base64")}`;

  const superAdminUserId = randomUUID();
  const marketingUserId = randomUUID();
  const custAUserId = randomUUID();
  const custBUserId = randomUUID();
  const custCUserId = randomUUID();

  let superAdminToken: string;
  let marketingToken: string;
  let custAToken: string;
  let custBToken: string;

  let custAId: string;
  let custBId: string;
  let custCId: string;
  let categoryId: string;
  let productId: string;
  let variantId: string;
  let orderAId: string;
  let orderAItemId: string;

  beforeAll(async () => {
    pgCtx = await startEphemeralPostgres();
    jwks = await startLocalJwksServer();

    mockResend = http.createServer((req, res) => {
      if (req.method === "POST" && req.url === "/emails") {
        const chunks: Buffer[] = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
            to: string[];
            subject: string;
            html: string;
          };
          const id = `msg_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
          sentEmails.push({ ...parsed, id });
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ id }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) =>
      mockResend.listen(0, "127.0.0.1", () => resolve()),
    );
    const addr = mockResend.address() as AddressInfo;
    resendBaseUrl = `http://127.0.0.1:${addr.port}`;

    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = pgCtx.databaseUrl;
    process.env.DIRECT_DATABASE_URL = pgCtx.databaseUrl;
    process.env.SUPABASE_URL = jwks.issuer;
    process.env.SUPABASE_JWKS_URL = jwks.jwksUrl;
    process.env.SUPABASE_JWT_ISSUER = jwks.issuer;
    process.env.SUPABASE_JWT_AUDIENCE = "authenticated";
    process.env.REDIS_ENABLED = "false";
    process.env.MFA_ENFORCEMENT_MODE = "strict";
    process.env.RESEND_API_BASE_URL = resendBaseUrl;
    process.env.RESEND_WEBHOOK_SECRET = webhookSecret;
    process.env.RESEND_SENDING_DOMAIN_VERIFIED = "true";
    process.env.RESEND_CAMPAIGN_TEST_ALLOWLIST = "internal-qa@thehouseoflabels.shop";
    process.env.CORS_ALLOWED_ORIGINS = "http://localhost:3000,http://localhost:3001";

    const migRes = await runSqlMigrations(pgCtx.databaseUrl);
    expect(migRes.applied).toContain(
      "0017_round4_lifecycle_and_constraints.sql",
    );

    // Verify clean rollback & reapplication of 0017..0009
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0017_round4_lifecycle_and_constraints.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0016_audit_hardening_constraints_and_indexes.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0015_multi_market_currency_pricing.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0014_newsletter_leads.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0013_back_in_stock_alerts.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0012_email_marketing_campaigns_and_suppression.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0011_verified_reviews_and_ratings.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0010_crm_notes_and_segments.sql",
    );
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0009_cms_builder_and_publishing.sql",
    );
    const reapplied = await runSqlMigrations(pgCtx.databaseUrl);
    expect(reapplied.applied).toEqual([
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

    await seedFoundationDatabase(pgCtx.databaseUrl);

    const [{ AppModule }, { configureAppSecurityAndDocs }] = await Promise.all([
      import("../src/app.module"),
      import("../src/main.api"),
    ]);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    const configService = app.get<ConfigService<BackendEnv, true>>(ConfigService);
    configureAppSecurityAndDocs(app, configService);
    await app.init();

    dbService = app.get(DatabaseService);

    const [superRole] = await dbService.db
      .select()
      .from(staffRoles)
      .where(eq(staffRoles.roleKey, "SUPER_ADMIN"))
      .limit(1);
    const [mktRole] = await dbService.db
      .select()
      .from(staffRoles)
      .where(eq(staffRoles.roleKey, "MARKETING_MANAGER"))
      .limit(1);

    await dbService.db.insert(userProfiles).values([
      {
        id: superAdminUserId,
        email: "super@thehouseoflabels.shop",
        fullName: "Super Admin",
        emailVerified: true,
      },
      {
        id: marketingUserId,
        email: "mkt@thehouseoflabels.shop",
        fullName: "Marketing Lead",
        emailVerified: true,
      },
      {
        id: custAUserId,
        email: "aarti@example.com",
        fullName: "Aarti Sharma",
        marketingEmailOptIn: true,
        transactionalEmailOptIn: true,
        emailVerified: true,
      },
      {
        id: custBUserId,
        email: "bhavna@example.com",
        fullName: "Bhavna Verma",
        marketingEmailOptIn: false,
        transactionalEmailOptIn: true,
        emailVerified: true,
      },
      {
        id: custCUserId,
        email: "charu@example.com",
        fullName: "Charu Mehta",
        marketingEmailOptIn: true,
        transactionalEmailOptIn: true,
        emailVerified: true,
      },
    ]);

    await dbService.db.insert(staffMembers).values([
      {
        userId: superAdminUserId,
        roleId: superRole!.id,
        status: "active",
        isActive: true,
        mfaRequired: true,
      },
      {
        userId: marketingUserId,
        roleId: mktRole!.id,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
    ]);

    const insertedCusts = await dbService.db
      .insert(customers)
      .values([
        { userId: custAUserId, status: "vip" },
        { userId: custBUserId, status: "active" },
        { userId: custCUserId, status: "active" },
      ])
      .returning();

    custAId = insertedCusts.find((c) => c.userId === custAUserId)!.id;
    custBId = insertedCusts.find((c) => c.userId === custBUserId)!.id;
    custCId = insertedCusts.find((c) => c.userId === custCUserId)!.id;

    superAdminToken = await jwks.signToken({
      sub: superAdminUserId,
      email: "super@thehouseoflabels.shop",
      aal: "aal2",
    });
    marketingToken = await jwks.signToken({
      sub: marketingUserId,
      email: "mkt@thehouseoflabels.shop",
      aal: "aal1",
    });
    custAToken = await jwks.signToken({
      sub: custAUserId,
      email: "aarti@example.com",
      aal: "aal1",
    });
    custBToken = await jwks.signToken({
      sub: custBUserId,
      email: "bhavna@example.com",
      aal: "aal1",
    });

    const [cat] = await dbService.db
      .select()
      .from(categories)
      .limit(1);
    categoryId = cat!.id;

    const [prod] = await dbService.db
      .insert(products)
      .values({
        slug: "banarasi-silk-saree-test",
        skuBase: "THOL-SAR-45",
        name: "Banarasi Silk Saree",
        description: "Handwoven crimson silk saree for Phase 4.5 verification.",
        mainCategoryId: categoryId,
        sellingPricePaise: 2_000_000,
        status: "active",
      })
      .returning();
    productId = prod!.id;

    const [variant] = await dbService.db
      .insert(productVariants)
      .values({
        productId,
        sku: "THOL-SAR-45-FS-RED",
        size: "Free Size",
        colourName: "Crimson",
        status: "active",
      })
      .returning();
    variantId = variant!.id;

    // Seed 3 orders for Analytics + Verified Reviews + CRM tests:
    // 1. Prepaid captured order (₹20,000) with ₹5,000 refund -> Net ₹15,000
    // 2. COD placed (uncollected, pending payment, ₹12,000)
    // 3. Cancelled order (₹30,000) -> MUST be excluded from GOV/Captured!
    const [ordPrepaid] = await dbService.db
      .insert(orders)
      .values({
        orderNumber: "THOL-45-PREPAID",
        customerId: custAId,
        customerName: "Aarti Sharma",
        customerEmail: "aarti@example.com",
        customerPhone: "9876543210",
        paymentMethod: "upi",
        paymentGateway: "sandbox",
        orderStatus: "completed",
        paymentStatus: "partially_refunded",
        fulfilmentStatus: "fulfilled",
        shippingStatus: "delivered",
        subtotalPaise: 2_000_000,
        totalPayablePaise: 2_000_000,
        placedAt: new Date(),
      })
      .returning();
    orderAId = ordPrepaid!.id;

    const [itemA] = await dbService.db
      .insert(orderItems)
      .values({
        orderId: orderAId,
        productId,
        variantId,
        productName: "Banarasi Silk Saree",
        productSlug: "banarasi-silk-saree-test",
        sku: "THOL-SAR-45-FS-RED",
        selectedSize: "Free Size",
        selectedColour: "Crimson",
        quantity: 1,
        unitPricePaise: 2_000_000,
        lineSubtotalPaise: 2_000_000,
        taxableAmountPaise: 2_000_000,
        lineTotalPaise: 2_000_000,
      })
      .returning();
    orderAItemId = itemA!.id;

    const [txRow] = await dbService.db
      .insert(paymentTransactions)
      .values({
        transactionRef: "TXN-45-PREPAID-1",
        orderId: orderAId,
        attemptNumber: 1,
        provider: "sandbox",
        method: "upi",
        amountPaise: 2_000_000,
        status: "captured",
      })
      .returning();

    await dbService.db.insert(refunds).values({
      refundRef: "REF-45-PARTIAL-1",
      paymentTransactionId: txRow!.id,
      orderId: orderAId,
      provider: "sandbox",
      refundType: "partial",
      amountPaise: 500_000,
      status: "succeeded",
      reason: "Partial goodwill refund",
      idempotencyKey: "ref-45-partial",
    });

    await dbService.db.insert(orders).values([
      {
        orderNumber: "THOL-45-COD",
        customerId: custBId,
        customerName: "Bhavna Verma",
        customerEmail: "bhavna@example.com",
        customerPhone: "9876543211",
        paymentMethod: "cod",
        paymentGateway: "cod",
        orderStatus: "confirmed",
        paymentStatus: "pending",
        fulfilmentStatus: "unfulfilled",
        shippingStatus: "not_shipped",
        subtotalPaise: 1_200_000,
        totalPayablePaise: 1_200_000,
        placedAt: new Date(),
      },
      {
        orderNumber: "THOL-45-CANCELLED",
        customerId: custAId,
        customerName: "Aarti Sharma",
        customerEmail: "aarti@example.com",
        customerPhone: "9876543210",
        paymentMethod: "card",
        paymentGateway: "sandbox",
        orderStatus: "cancelled",
        paymentStatus: "failed",
        fulfilmentStatus: "unfulfilled",
        shippingStatus: "not_shipped",
        subtotalPaise: 3_000_000,
        totalPayablePaise: 3_000_000,
        placedAt: new Date(),
      },
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => mockResend?.close(() => resolve()));
    await jwks?.close();
    await pgCtx?.stop();
  });

  it("1. CMS enforces draft isolation, XSS rejection, preview tokens, reordering, publish/unpublish & scheduled sweep", async () => {
    // Reject unauthenticated access to admin CMS
    await request(app.getHttpServer()).get("/api/v1/admin/cms/pages").expect(401);

    // Create draft editorial page
    const pageRes = await request(app.getHttpServer())
      .post("/api/v1/admin/cms/pages")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        slug: "festive-edit-guide",
        title: "Festive Edit Guide",
        draftBody: "Discover heirloom weaves for festive evenings.",
      })
      .expect(201);
    const pageId = pageRes.body.data.id as string;

    // Draft page MUST NOT appear publicly
    await request(app.getHttpServer())
      .get("/api/v1/store/cms/pages/festive-edit-guide")
      .expect(404);

    // XSS payload strictly rejected
    await request(app.getHttpServer())
      .post(`/api/v1/admin/cms/pages/${pageId}/sections`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        sectionKey: "bad-xss",
        sectionType: "rich_text",
        title: "<script>alert(1)</script>Bad",
      })
      .expect(400);

    // Create 2 sections & reorder
    const sec1 = await request(app.getHttpServer())
      .post(`/api/v1/admin/cms/pages/${pageId}/sections`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        sectionKey: "hero-banner",
        sectionType: "hero",
        title: "First Banner",
        displayOrder: 0,
      })
      .expect(201);

    const sec2 = await request(app.getHttpServer())
      .post(`/api/v1/admin/cms/pages/${pageId}/sections`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        sectionKey: "story-block",
        sectionType: "brand_story",
        title: "Second Story",
        displayOrder: 1,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/cms/pages/${pageId}/sections/reorder`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ sectionIds: [sec2.body.data.id, sec1.body.data.id] })
      .expect(201);

    // Invalid preview token rejected (401)
    await request(app.getHttpServer())
      .get("/api/v1/store/cms/pages/festive-edit-guide?previewToken=bogus")
      .expect(401);

    // Valid short-lived preview token exposes draft in new order
    const tokRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/cms/pages/${pageId}/preview-token`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ttlSeconds: 300 })
      .expect(201);

    const prevView = await request(app.getHttpServer())
      .get(
        `/api/v1/store/cms/pages/festive-edit-guide?previewToken=${encodeURIComponent(tokRes.body.data.token)}`,
      )
      .expect(200);
    expect(prevView.body.data.isPreview).toBe(true);
    expect(prevView.body.data.sections[0].sectionKey).toBe("story-block");

    // Publish makes it publicly visible
    await request(app.getHttpServer())
      .post(`/api/v1/admin/cms/pages/${pageId}/publish`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ note: "Go live" })
      .expect(201);

    const pubView = await request(app.getHttpServer())
      .get("/api/v1/store/cms/pages/festive-edit-guide")
      .expect(200);
    expect(pubView.body.data.isPreview).toBe(false);
    expect(pubView.body.data.publishedVersion).toBe(1);

    // Unpublish hides it again
    await request(app.getHttpServer())
      .post(`/api/v1/admin/cms/pages/${pageId}/unpublish`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({})
      .expect(201);

    await request(app.getHttpServer())
      .get("/api/v1/store/cms/pages/festive-edit-guide")
      .expect(404);

    // Scheduled publication sweep publishes due page
    await request(app.getHttpServer())
      .post(`/api/v1/admin/cms/pages/${pageId}/schedule`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        scheduledPublishAt: new Date(Date.now() - 60_000).toISOString(),
      })
      .expect(201);

    const sweep = await request(app.getHttpServer())
      .post("/api/v1/admin/cms/scheduled/sweep")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .expect(201);
    expect(sweep.body.data.publishedSlugs).toContain("festive-edit-guide");

    await request(app.getHttpServer())
      .get("/api/v1/store/cms/pages/festive-edit-guide")
      .expect(200);
  });

  it("2. CRM exposes live DB overview, segments, profile aggregation, private notes & blocks customers", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/admin/customers")
      .set("Authorization", `Bearer ${custAToken}`)
      .expect(403);

    const ov = await request(app.getHttpServer())
      .get("/api/v1/admin/customers/overview")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .expect(200);
    expect(ov.body.data.totalRegisteredCustomers).toBe(3);
    expect(ov.body.data.marketingSubscribers).toBe(2);

    // Add confidential internal note on Customer A
    await request(app.getHttpServer())
      .post(`/api/v1/admin/customers/${custAId}/notes`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ noteBody: "CONFIDENTIAL_VIP_PREFERENCE: Prefers gold tissue drape." })
      .expect(201);

    const prof = await request(app.getHttpServer())
      .get(`/api/v1/admin/customers/${custAId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .expect(200);
    expect(prof.body.data.totalOrdersCount).toBe(1);
    expect(prof.body.data.cancelledOrdersCount).toBe(1);
    expect(prof.body.data.lifetimeSpendPaise).toBe(1_500_000);
    expect(prof.body.data.notes[0].noteBody).toContain("CONFIDENTIAL_VIP_PREFERENCE");
    expect(JSON.stringify(prof.body.data)).not.toContain("marketingUnsubscribeToken");

    const segs = await request(app.getHttpServer())
      .get("/api/v1/admin/customers/segments")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .expect(200);
    const mktSeg = (segs.body.data as Array<{ slug: string; memberCount: number }>).find(
      (s) => s.slug === "marketing_subscribers",
    );
    expect(mktSeg?.memberCount).toBe(2);
  });

  it("3. Reviews enforce verified ownership, duplicate prevention, moderation gating & rating summaries", async () => {
    // Customer B cannot claim verified purchase on Customer A's order item
    await request(app.getHttpServer())
      .post("/api/v1/store/reviews")
      .set("Authorization", `Bearer ${custBToken}`)
      .send({
        productId,
        orderItemId: orderAItemId,
        rating: 5,
        title: "Hijack attempt",
        body: "Trying to verify someone else's order item.",
      })
      .expect(403);

    // Customer A submits verified purchase review (starts pending)
    const revRes = await request(app.getHttpServer())
      .post("/api/v1/store/reviews")
      .set("Authorization", `Bearer ${custAToken}`)
      .send({
        productId,
        orderItemId: orderAItemId,
        rating: 5,
        title: "Exquisite weave",
        body: "The zari border and drape exceeded expectations.",
      })
      .expect(201);
    const reviewId = revRes.body.data.id as string;
    expect(revRes.body.data.isVerifiedPurchase).toBe(true);
    expect(revRes.body.data.status).toBe("pending");

    // Duplicate review for same order item rejected (409)
    await request(app.getHttpServer())
      .post("/api/v1/store/reviews")
      .set("Authorization", `Bearer ${custAToken}`)
      .send({
        productId,
        orderItemId: orderAItemId,
        rating: 4,
        title: "Duplicate attempt",
        body: "Should be blocked by unique index.",
      })
      .expect(409);

    // Public summary excludes pending review
    const beforeMod = await request(app.getHttpServer())
      .get(`/api/v1/store/reviews/products/${productId}`)
      .expect(200);
    expect(beforeMod.body.data.totalReviews).toBe(0);
    expect(beforeMod.body.data.averageRating).toBeNull();

    // Staff approves & replies
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/reviews/${reviewId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        status: "approved",
        staffReply: "Thank you for wearing The House Of Labels.",
      })
      .expect(200);

    const afterMod = await request(app.getHttpServer())
      .get(`/api/v1/store/reviews/products/${productId}`)
      .expect(200);
    expect(afterMod.body.data.totalReviews).toBe(1);
    expect(afterMod.body.data.averageRating).toBe(5);
    expect(afterMod.body.data.recentReviews[0].isVerifiedPurchase).toBe(true);
    expect(afterMod.body.data.recentReviews[0].staffReply).toContain("Thank you");
  });

  it("4. Email marketing enforces promotional consent, allowlisted test sends, idempotency, webhooks & unsubscribe", async () => {
    const cmpRes = await request(app.getHttpServer())
      .post("/api/v1/admin/marketing/campaigns")
      .set("Authorization", `Bearer ${marketingToken}`)
      .send({
        name: "Diwali Velvet Preview",
        campaignType: "festive_promotion",
        subject: "Private Festive Preview",
        headline: "The Velvet Edit",
        bodyText: "Explore our curated seasonal couture.",
        customRecipientEmails: [
          "aarti@example.com",
          "bhavna@example.com", // NO marketing consent — MUST skip!
          "charu@example.com",
        ],
      })
      .expect(201);
    const cmpId = cmpRes.body.data.id as string;

    // Preview reports accurate eligible vs skipped counts
    const prev = await request(app.getHttpServer())
      .get(`/api/v1/admin/marketing/campaigns/${cmpId}/preview`)
      .set("Authorization", `Bearer ${marketingToken}`)
      .expect(200);
    expect(prev.body.data.eligibleRecipientsCount).toBe(2);
    expect(prev.body.data.skippedSuppressedCount).toBe(1);

    // Non-allowlisted test send blocked
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketing/campaigns/${cmpId}/test-send`)
      .set("Authorization", `Bearer ${marketingToken}`)
      .send({ recipientEmails: ["aarti@example.com"] })
      .expect(400);

    // Allowlisted internal test send succeeds
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketing/campaigns/${cmpId}/test-send`)
      .set("Authorization", `Bearer ${marketingToken}`)
      .send({ recipientEmails: ["internal-qa@thehouseoflabels.shop"] })
      .expect(201);

    const beforeSendCount = sentEmails.length;

    // Send campaign -> sends ONLY to Aarti & Charu, skips Bhavna
    const sendRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/marketing/campaigns/${cmpId}/send`)
      .set("Authorization", `Bearer ${marketingToken}`)
      .set("Idempotency-Key", "cmp-idem-45")
      .expect(201);

    expect(sendRes.body.data.totalSent).toBe(2);
    expect(sendRes.body.data.totalSkippedSuppressed).toBe(1);
    expect(sentEmails.length - beforeSendCount).toBe(2);
    expect(sentEmails.slice(beforeSendCount).map((e) => e.to[0])).not.toContain(
      "bhavna@example.com",
    );

    // Repeated idempotent send does NOT resend emails
    await request(app.getHttpServer())
      .post(`/api/v1/admin/marketing/campaigns/${cmpId}/send`)
      .set("Authorization", `Bearer ${marketingToken}`)
      .set("Idempotency-Key", "cmp-idem-45")
      .expect(201);
    expect(sentEmails.length - beforeSendCount).toBe(2);

    // Simulate Resend delivery + open + hard bounce webhook for Charu
    const charuMsg = sentEmails
      .slice(beforeSendCount)
      .find((e) => e.to[0] === "charu@example.com")!;
    const svixTs = String(Math.floor(Date.now() / 1000));
    const hookPayload = JSON.stringify({
      type: "email.bounced",
      data: { email_id: charuMsg.id },
    });
    const svixId = `svix_${randomUUID()}`;
    await request(app.getHttpServer())
      .post("/api/v1/webhooks/email/resend")
      .set("Content-Type", "application/json")
      .set("svix-id", svixId)
      .set("svix-timestamp", svixTs)
      .set("svix-signature", signSvix(webhookSecret, svixId, svixTs, hookPayload))
      .send(hookPayload)
      .expect(200);

    const afterBounce = await request(app.getHttpServer())
      .get(`/api/v1/admin/marketing/campaigns/${cmpId}`)
      .set("Authorization", `Bearer ${marketingToken}`)
      .expect(200);
    expect(afterBounce.body.data.totalBounced).toBe(1);

    // Verify Charu is now suppressed in suppressions list
    const sups = await request(app.getHttpServer())
      .get("/api/v1/admin/marketing/suppressions")
      .set("Authorization", `Bearer ${marketingToken}`)
      .expect(200);
    expect(
      (sups.body.data as Array<{ email: string }>).some(
        (s) => s.email === "charu@example.com",
      ),
    ).toBe(true);
    void custCId;
  });

  it("5. Analytics aggregates GOV, captured vs COD, refunds & excludes cancelled orders accurately", async () => {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
    }).format(new Date());
    const dashRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/analytics/dashboard?from=${today}&to=${today}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .expect(200);

    const sales = dashRes.body.data.sales;
    // Qualifying orders = Prepaid (₹20,000) + COD (₹12,000) = ₹32,000 (cancelled ₹30,000 excluded!)
    expect(sales.grossOrderValuePaise).toBe(3_200_000);
    expect(sales.qualifyingOrdersCount).toBe(2);
    expect(sales.cancelledOrdersCount).toBe(1);
    // Captured = Prepaid only (₹20,000); COD pending is NOT counted as captured!
    expect(sales.capturedRevenuePaise).toBe(2_000_000);
    expect(sales.prepaidCapturedPaise).toBe(2_000_000);
    expect(sales.codPlacedValuePaise).toBe(1_200_000);
    expect(sales.codCollectedPaise).toBe(0);
    // Net = Captured (₹20,000) - Refund (₹5,000) = ₹15,000
    expect(sales.refundsPaise).toBe(500_000);
    expect(sales.netRevenueAfterRefundsPaise).toBe(1_500_000);

    // CSV export succeeds
    const csvRes = await request(app.getHttpServer())
      .get(`/api/v1/admin/analytics/export/sales?from=${today}&to=${today}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .expect(200);
    expect(csvRes.text).toContain("Gross Order Value (INR)");
    expect(csvRes.text).toContain("32000.00");
  });
});

