import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import sharp from "sharp";
import request from "supertest";
import type { BackendEnv } from "../src/config/env.schema";
import { DatabaseService } from "../src/database/database.service";
import { importLegacyCatalog } from "../src/database/import-catalog";
import { runSqlMigrations } from "../src/database/migrate";
import {
  auditLogs,
  categories,
  productMedia,
  products,
  staffMembers,
  staffRoles,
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
  storeManager: "aaaa1111-1111-4111-8111-111111111111",
  orderManager: "bbbb2222-2222-4222-8222-222222222222",
  finance: "cccc3333-3333-4333-8333-333333333333",
  customer: "dddd4444-4444-4444-8444-444444444444",
};

describe("Phase 4.2A Catalog, Variant Engine, Media Pipeline & Redirects E2E", () => {
  let pgCtx: EphemeralPostgresContext;
  let jwksServer: LocalJwksServer;
  let app: INestApplication;
  let dbService: DatabaseService;
  let rawPool: Pool;
  let tempMediaDir: string;
  let originalEnv: NodeJS.ProcessEnv;

  let storeMgrToken: string;
  let orderMgrToken: string;
  let financeToken: string;
  let customerToken: string;

  beforeAll(async () => {
    originalEnv = { ...process.env };
    pgCtx = await startEphemeralPostgres();
    jwksServer = await startLocalJwksServer();
    tempMediaDir = path.resolve(
      __dirname,
      `../.local-media-test-${process.pid}-${Date.now()}`,
    );

    process.env.NODE_ENV = "test";
    process.env.PORT = "4011";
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
    process.env.CORS_ALLOWED_ORIGINS =
      "http://localhost:3000,http://localhost:3001";
    process.env.LOCAL_MEDIA_STORAGE_DIR = tempMediaDir;

    const migRes = await runSqlMigrations(pgCtx.databaseUrl);
    expect(migRes.applied).toContain(
      "0003_catalog_media_enhancements_and_audit.sql",
    );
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
    rawPool = new Pool({ connectionString: pgCtx.databaseUrl });

    const roles = await dbService.db.select().from(staffRoles);
    const roleMap = new Map(roles.map((r) => [r.roleKey, r.id]));

    await dbService.db.insert(userProfiles).values([
      {
        id: IDS.storeManager,
        email: "catalog.mgr@thol.local",
        fullName: "Meera Merchandising",
        emailVerified: true,
      },
      {
        id: IDS.orderManager,
        email: "ops.mgr@thol.local",
        fullName: "Rohan Operations",
        emailVerified: true,
      },
      {
        id: IDS.finance,
        email: "fin.mgr@thol.local",
        fullName: "Kabir Finance",
        emailVerified: true,
      },
    ]);

    await dbService.db.insert(staffMembers).values([
      {
        userId: IDS.storeManager,
        roleId: roleMap.get("STORE_MANAGER")!,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
      {
        userId: IDS.orderManager,
        roleId: roleMap.get("ORDER_MANAGER")!,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
      {
        userId: IDS.finance,
        roleId: roleMap.get("FINANCE")!,
        status: "active",
        isActive: true,
        mfaRequired: true,
      },
    ]);

    storeMgrToken = await jwksServer.signToken({
      sub: IDS.storeManager,
      email: "catalog.mgr@thol.local",
      aal: "aal1",
    });
    orderMgrToken = await jwksServer.signToken({
      sub: IDS.orderManager,
      email: "ops.mgr@thol.local",
      aal: "aal1",
    });
    financeToken = await jwksServer.signToken({
      sub: IDS.finance,
      email: "fin.mgr@thol.local",
      aal: "aal1",
    });
    customerToken = await jwksServer.signToken({
      sub: IDS.customer,
      email: "shopper@example.com",
      aal: "aal1",
    });
  });

  afterAll(async () => {
    if (app) await app.close();
    if (rawPool) await rawPool.end();
    if (jwksServer) await jwksServer.close();
    if (pgCtx) await pgCtx.stop();
    if (tempMediaDir && fs.existsSync(tempMediaDir)) {
      fs.rmSync(tempMediaDir, { recursive: true, force: true });
    }
    process.env = originalEnv;
  });

  it("enforces category hierarchy, prevents circular references, and protects referenced deletes", async () => {
    const parentRes = await request(app.getHttpServer())
      .post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        slug: "couture-silk-edits",
        name: "Couture Silk Edits",
        groupType: "edits",
        displayOrder: 20,
      })
      .expect(201);

    const parentId = parentRes.body.data.id as string;

    const childRes = await request(app.getHttpServer())
      .post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        slug: "handloom-raw-silk",
        name: "Handloom Raw Silk",
        parentId,
        groupType: "silhouettes",
        displayOrder: 21,
      })
      .expect(201);

    const childId = childRes.body.data.id as string;

    // Self-parent blocked
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/categories/${parentId}`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({ parentId })
      .expect(400);

    // Circular parent cycle (parent -> child -> parent) blocked
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/categories/${parentId}`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({ parentId: childId })
      .expect(400);

    // Deleting parent with active child blocked (409)
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories/${parentId}`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .expect(409);

    // Deleting child succeeds when unreferenced by products
    await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories/${childId}`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .expect(200);
  });

  it("supports full product lifecycle, variant dimension rules, cost confidentiality, and slug redirects", async () => {
    const [sareeCat] = await dbService.db
      .select()
      .from(categories)
      .where(eq(categories.slug, "saree"))
      .limit(1);

    // Customer & Finance blocked from creating products
    await request(app.getHttpServer())
      .post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({})
      .expect(403);

    await request(app.getHttpServer())
      .post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${financeToken}`)
      .send({})
      .expect(403);

    // Create draft product with internal costPricePaise
    const createRes = await request(app.getHttpServer())
      .post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        slug: "zari-emerald-anarkali-draft",
        skuBase: "THOL-EMR-100",
        name: "Emerald Zari Silk Anarkali",
        shortDescription: "Hand-worked zari silk silhouette",
        description: "Pure Chanderi silk anarkali with zardozi border.",
        mainCategoryId: sareeCat!.id,
        status: "draft",
        sellingPricePaise: 3200000,
        compareAtPricePaise: 3600000,
        costPricePaise: 1450000,
        fabric: "Pure Chanderi Silk",
        isCustomTailoringEnabled: true,
        isNewArrival: true,
        tags: ["Zardozi", "Festive"],
        legacyWooId: 88001,
        variants: [
          {
            sku: "THOL-EMR-100-M-EMR-SLK",
            size: "M",
            colourName: "Emerald Green",
            colourHex: "#175942",
            fabric: "Pure Chanderi Silk",
            style: "Zardozi",
          },
          {
            sku: "THOL-EMR-100-CUSTOM",
            size: "Custom Tailoring",
            colourName: "Emerald Green",
            colourHex: "#175942",
            fabric: "Pure Chanderi Silk",
            isCustomTailoring: true,
          },
        ],
      })
      .expect(201);

    const productId = createRes.body.data.id as string;
    expect(createRes.body.data.costPricePaise).toBe(1450000);

    // Draft MUST NOT appear on public storefront endpoints
    await request(app.getHttpServer())
      .get("/api/v1/store/products/zari-emerald-anarkali-draft")
      .expect(404);

    // Same product + size + colour + different fabric/style allowed; identical combo blocked (409)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/products/${productId}/variants`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        sku: "THOL-EMR-100-M-EMR-ORG",
        size: "M",
        colourName: "Emerald Green",
        colourHex: "#175942",
        fabric: "Silk Organza",
        style: "Zardozi",
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/products/${productId}/variants`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        sku: "THOL-EMR-100-DUP-COMBO",
        size: "M",
        colourName: "Emerald Green",
        fabric: "Silk Organza",
        style: "Zardozi",
      })
      .expect(409);

    // Duplicate SKU rejected cleanly (409)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/products/${productId}/variants`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        sku: "THOL-EMR-100-M-EMR-SLK",
        size: "L",
        colourName: "Emerald Green",
      })
      .expect(409);

    // OrderManager has products:view ONLY -> costPricePaise omitted from admin list response!
    const omList = await request(app.getHttpServer())
      .get("/api/v1/admin/products")
      .set("Authorization", `Bearer ${orderMgrToken}`)
      .expect(200);
    const omItem = omList.body.data.find(
      (p: { id: string }) => p.id === productId,
    );
    expect(omItem).toBeDefined();
    expect(omItem.costPricePaise).toBeUndefined();

    // OrderManager lacks products:publish -> 403
    await request(app.getHttpServer())
      .post(`/api/v1/admin/products/${productId}/publish`)
      .set("Authorization", `Bearer ${orderMgrToken}`)
      .expect(403);

    // StoreManager publishes product -> becomes accessible on /api/v1/store/products/:slug
    await request(app.getHttpServer())
      .post(`/api/v1/admin/products/${productId}/publish`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .expect(201);

    const storeDetail = await request(app.getHttpServer())
      .get("/api/v1/store/products/zari-emerald-anarkali-draft")
      .expect(200);

    expect(storeDetail.body.data.product.slug).toBe(
      "zari-emerald-anarkali-draft",
    );
    expect(storeDetail.body.data.product.costPricePaise).toBeUndefined();
    expect(storeDetail.body.data.product.variants).toHaveLength(3);

    // Updating slug automatically creates 301 redirect entry
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/products/${productId}`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({ slug: "emerald-zari-silk-anarkali" })
      .expect(200);

    const redirectRes = await request(app.getHttpServer())
      .get(
        "/api/v1/store/redirects/resolve?path=/products/zari-emerald-anarkali-draft",
      )
      .expect(200);
    expect(redirectRes.body.data.targetPath).toBe(
      "/products/emerald-zari-silk-anarkali",
    );
    expect(redirectRes.body.data.statusCode).toBe(301);

    // Collection creation & product assignment + archive gating
    const colRes = await request(app.getHttpServer())
      .post("/api/v1/admin/collections")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        slug: "winter-couture-capsule",
        name: "Winter Couture Capsule",
        isPublished: true,
        isFeatured: true,
      })
      .expect(201);

    const colId = colRes.body.data.id as string;

    await request(app.getHttpServer())
      .put(`/api/v1/admin/collections/${colId}/products`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({ items: [{ productId, sortOrder: 1 }] })
      .expect(200);

    const colPublic = await request(app.getHttpServer())
      .get("/api/v1/store/collections/winter-couture-capsule")
      .expect(200);
    expect(colPublic.body.data.products).toHaveLength(1);

    // Archiving removes product from storefront immediately
    await request(app.getHttpServer())
      .post(`/api/v1/admin/products/${productId}/archive`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .expect(201);

    await request(app.getHttpServer())
      .get("/api/v1/store/products/emerald-zari-silk-anarkali")
      .expect(404);

    // Duplication clones into draft
    const dupRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/products/${productId}/duplicate`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .expect(201);
    expect(dupRes.body.data.status).toBe("draft");
    expect(dupRes.body.data.name).toContain("(Copy)");

    // Audit log recorded catalog events
    const logs = await dbService.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === "product.created")).toBe(true);
    expect(logs.some((l) => l.action === "product.archived")).toBe(true);
  });

  it("handles signed media uploads, SHA-256 + WebP derivatives, primary/reorder, and rejects invalid binaries", async () => {
    const [sareeCat] = await dbService.db
      .select()
      .from(categories)
      .where(eq(categories.slug, "saree"))
      .limit(1);

    const prodRes = await request(app.getHttpServer())
      .post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        slug: "media-pipeline-saree",
        skuBase: "THOL-MED-01",
        name: "Media Pipeline Raw Silk Saree",
        description: "Saree used for media pipeline verification.",
        mainCategoryId: sareeCat!.id,
        status: "active",
        sellingPricePaise: 2500000,
      })
      .expect(201);
    const productId = prodRes.body.data.id as string;

    // 1. Disallowed MIME type (image/svg+xml) and private bucket blocked
    await request(app.getHttpServer())
      .post("/api/v1/admin/media/upload-url")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        productId,
        filename: "xss.svg",
        mimeType: "image/svg+xml",
        sizeBytes: 1200,
      })
      .expect(400);

    await request(app.getHttpServer())
      .post("/api/v1/admin/media/upload-url")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        productId,
        filename: "doc.webp",
        mimeType: "image/webp",
        sizeBytes: 2048,
        bucket: "private-order-documents",
      })
      .expect(400);

    // 2. Valid PNG upload session -> binary PUT -> complete (SHA-256 + WebP derivatives + immutable URL)
    const pngBuffer = await sharp({
      create: {
        width: 800,
        height: 1000,
        channels: 3,
        background: { r: 140, g: 28, b: 36 },
      },
    })
      .png()
      .toBuffer();
    const expectedSha = createHash("sha256").update(pngBuffer).digest("hex");

    const sessionRes = await request(app.getHttpServer())
      .post("/api/v1/admin/media/upload-url")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        productId,
        filename: "front.png",
        mimeType: "image/png",
        sizeBytes: pngBuffer.length,
        isPrimary: true,
      })
      .expect(201);

    const session = sessionRes.body.data as {
      mediaId: string;
      uploadUrl: string;
      requiredHeaders: Record<string, string>;
    };

    await request(app.getHttpServer())
      .put(session.uploadUrl)
      .set("Content-Type", "image/png")
      .send(pngBuffer)
      .expect(200);

    const completeRes = await request(app.getHttpServer())
      .post("/api/v1/admin/media/complete")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        mediaId: session.mediaId,
        sha256: expectedSha,
        isPrimary: true,
      })
      .expect(201);

    expect(completeRes.body.data.uploadStatus).toBe("ready");
    expect(completeRes.body.data.contentHash).toBe(expectedSha);
    expect(completeRes.body.data.widthPx).toBe(800);
    expect(completeRes.body.data.heightPx).toBe(1000);
    expect(completeRes.body.data.responsiveVariants.thumb320).toContain("-320w.webp");
    expect(completeRes.body.data.responsiveVariants.card640).toContain("-640w.webp");
    expect(completeRes.body.data.responsiveVariants.detail1200).toContain("-1200w.webp");

    // Verify public GET serves immutable WebP with proper CDN Cache-Control
    const servedRes = await request(app.getHttpServer())
      .get(completeRes.body.data.publicUrl)
      .expect(200);
    expect(servedRes.headers["cache-control"]).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(servedRes.headers["content-type"]).toContain("image/webp");

    // 3. Replacing image bumps assetVersion to 2 -> new cache-busted URL
    const replaceSession = await request(app.getHttpServer())
      .post("/api/v1/admin/media/upload-url")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        productId,
        replacingMediaId: session.mediaId,
        filename: "front-v2.png",
        mimeType: "image/png",
        sizeBytes: pngBuffer.length,
      })
      .expect(201);
    expect(replaceSession.body.data.assetVersion).toBe(2);

    // 4. Corrupted non-image payload uploaded pretending to be PNG gets rejected cleanly (415) & marked 'failed'
    const corruptPayload = Buffer.from("<script>alert('bad')</script>", "utf8");
    await request(app.getHttpServer())
      .put(replaceSession.body.data.uploadUrl)
      .set("Content-Type", "image/png")
      .send(corruptPayload)
      .expect(200);

    await request(app.getHttpServer())
      .post("/api/v1/admin/media/complete")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({ mediaId: replaceSession.body.data.mediaId })
      .expect(415);

    const [failedRow] = await dbService.db
      .select()
      .from(productMedia)
      .where(eq(productMedia.id, replaceSession.body.data.mediaId));
    expect(failedRow?.uploadStatus).toBe("failed");
    expect(failedRow?.failureReason).toBeTruthy();

    // 5. Reordering & removing media cleanly
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/products/${productId}/media/reorder`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({ mediaIds: [session.mediaId] })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/v1/admin/media/${replaceSession.body.data.mediaId}`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .expect(200);
  });

  it("imports the 64 authentic products idempotently with pagination, filters, search, and no fake stock", async () => {
    const firstImport = await importLegacyCatalog(pgCtx.databaseUrl);
    expect(firstImport.categoriesUpserted).toBe(15);
    expect(firstImport.productsImported).toBe(64);

    // Second run must create zero duplicate products
    const secondImport = await importLegacyCatalog(pgCtx.databaseUrl);
    expect(secondImport.productsImported).toBe(0);

    const allInDb = await dbService.db.select().from(products);
    expect(allInDb.length).toBeGreaterThanOrEqual(64);

    // Pagination + filter + sort check via /api/v1/store/products
    const pagedRes = await request(app.getHttpServer())
      .get(
        "/api/v1/store/products?category=saree&sort=price_asc&page=1&limit=5",
      )
      .expect(200);
    expect(pagedRes.body.meta.limit).toBe(5);
    expect(pagedRes.body.data.length).toBeLessThanOrEqual(5);
    expect(pagedRes.body.data[0].costPricePaise).toBeUndefined();

    // Search via ?q=
    const searchRes = await request(app.getHttpServer())
      .get("/api/v1/store/products?q=Noir%20Black")
      .expect(200);
    expect(
      searchRes.body.data.some((p: { slug: string }) =>
        p.slug.includes("noir-black"),
      ),
    ).toBe(true);

    // Legacy /product/<slug> redirect resolution
    const legacyRedirect = await request(app.getHttpServer())
      .get(
        "/api/v1/store/redirects/resolve?path=/product/noir-black-embroidered-raw-silk-saree-with-foil-blouse",
      )
      .expect(200);
    expect(legacyRedirect.body.data.targetPath).toBe(
      "/products/noir-black-embroidered-raw-silk-saree-with-foil-blouse",
    );

    // SQL role check confirming `authenticated` role still cannot SELECT cost_price_paise
    const client = await rawPool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE authenticated");
      await expect(
        client.query("SELECT cost_price_paise FROM products LIMIT 1"),
      ).rejects.toMatchObject({ code: "42501" });
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });
});

