import "reflect-metadata";
import type { INestApplication, Type } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import { eq } from "drizzle-orm";
import { Pool } from "pg";
import request from "supertest";
import type { BackendEnv } from "../src/config/env.schema";
import { DatabaseService } from "../src/database/database.service";
import { rollbackLatestMigration } from "../src/database/rollback";
import { runSqlMigrations } from "../src/database/migrate";
import {
  categories,
  permissions,
  products,
  staffMembers,
  staffRoles,
  storeSettings,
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
  superAdmin: "11111111-1111-4111-8111-111111111111",
  storeManager: "22222222-2222-4222-8222-222222222222",
  financeStaff: "33333333-3333-4333-8333-333333333333",
  supportStaff: "44444444-4444-4444-8444-444444444444",
  inactiveStaff: "55555555-5555-4555-8555-555555555555",
  customer: "66666666-6666-4666-8666-666666666666",
};

describe("Phase 4.1 Foundation E2E (PostgreSQL + Migrations + JWKS + RBAC + MFA)", () => {
  let pgCtx: EphemeralPostgresContext;
  let jwksServer: LocalJwksServer;
  let app: INestApplication;
  let dbService: DatabaseService;
  let rawPool: Pool;
  let originalEnv: NodeJS.ProcessEnv;
  let WorkerAppModuleRef: Type<unknown>;

  beforeAll(async () => {
    originalEnv = { ...process.env };
    pgCtx = await startEphemeralPostgres();
    jwksServer = await startLocalJwksServer();

    process.env.NODE_ENV = "test";
    process.env.PORT = "4010";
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

    // Step A: Apply clean migrations, verify idempotency, verify rollback + re-apply
    const firstRun = await runSqlMigrations(pgCtx.databaseUrl);
    expect(firstRun.applied).toEqual([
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

    const secondRun = await runSqlMigrations(pgCtx.databaseUrl);
    expect(secondRun.applied).toEqual([]);
    expect(secondRun.skipped).toHaveLength(17);

    const rolledBack = await rollbackLatestMigration(pgCtx.databaseUrl);
    expect(rolledBack).toBe("0017_round4_lifecycle_and_constraints.sql");

    const reapplied = await runSqlMigrations(pgCtx.databaseUrl);
    expect(reapplied.applied).toEqual([
      "0017_round4_lifecycle_and_constraints.sql",
    ]);

    // Step B: Idempotent foundation seed
    await seedFoundationDatabase(pgCtx.databaseUrl);
    await seedFoundationDatabase(pgCtx.databaseUrl);

    // Step C: Boot NestJS API + Worker dynamically after env vars are bound
    const [{ AppModule }, { configureAppSecurityAndDocs }, { WorkerAppModule }] =
      await Promise.all([
        import("../src/app.module"),
        import("../src/main.api"),
        import("../src/main.worker"),
      ]);
    WorkerAppModuleRef = WorkerAppModule;

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    const configService = app.get<ConfigService<BackendEnv, true>>(ConfigService);
    configureAppSecurityAndDocs(app, configService);
    await app.init();

    dbService = app.get(DatabaseService);
    rawPool = new Pool({ connectionString: pgCtx.databaseUrl });

    // Seed synthetic actor profiles & staff role records directly in test DB
    const roles = await dbService.db.select().from(staffRoles);
    const roleIdByKey = new Map(roles.map((r) => [r.roleKey, r.id]));

    await dbService.db.insert(userProfiles).values([
      {
        id: IDS.superAdmin,
        email: "superadmin@thol.local",
        fullName: "Aarav SuperAdmin",
        emailVerified: true,
      },
      {
        id: IDS.storeManager,
        email: "store@thol.local",
        fullName: "Meera StoreManager",
        emailVerified: true,
      },
      {
        id: IDS.financeStaff,
        email: "finance@thol.local",
        fullName: "Kabir Finance",
        emailVerified: true,
      },
      {
        id: IDS.supportStaff,
        email: "support@thol.local",
        fullName: "Riya Support",
        emailVerified: true,
      },
      {
        id: IDS.inactiveStaff,
        email: "former@thol.local",
        fullName: "Vikram Disabled",
        emailVerified: true,
      },
    ]);

    await dbService.db.insert(staffMembers).values([
      {
        userId: IDS.superAdmin,
        roleId: roleIdByKey.get("SUPER_ADMIN")!,
        status: "active",
        isActive: true,
        mfaRequired: true,
      },
      {
        userId: IDS.storeManager,
        roleId: roleIdByKey.get("STORE_MANAGER")!,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
      {
        userId: IDS.financeStaff,
        roleId: roleIdByKey.get("FINANCE")!,
        status: "active",
        isActive: true,
        mfaRequired: true,
      },
      {
        userId: IDS.supportStaff,
        roleId: roleIdByKey.get("CUSTOMER_SUPPORT")!,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
      {
        userId: IDS.inactiveStaff,
        roleId: roleIdByKey.get("STORE_MANAGER")!,
        status: "disabled",
        isActive: false,
        mfaRequired: false,
      },
    ]);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (rawPool) {
      await rawPool.end();
    }
    if (jwksServer) {
      await jwksServer.close();
    }
    if (pgCtx) {
      await pgCtx.stop();
    }
    process.env = originalEnv;
  });

  it("boots worker context and passes API /healthz + /readyz with correlation headers", async () => {
    const workerCtx = await NestFactory.createApplicationContext(
      WorkerAppModuleRef,
      { logger: false },
    );
    const workerDb = workerCtx.get(DatabaseService);
    expect(await workerDb.ping()).toBe(true);
    await workerCtx.close();

    const healthRes = await request(app.getHttpServer())
      .get("/api/v1/healthz")
      .set("x-request-id", "thol-trace-12345")
      .expect(200);

    expect(healthRes.headers["x-request-id"]).toBe("thol-trace-12345");
    expect(healthRes.body.success).toBe(true);
    expect(healthRes.body.data.status).toBe("ok");

    const readyRes = await request(app.getHttpServer())
      .get("/api/v1/readyz")
      .expect(200);
    expect(readyRes.body.data.database).toBe("up");
  });

  it("seeded 6 roles, 128 permissions, singleton store_settings, and 12 categories", async () => {
    const roles = await dbService.db.select().from(staffRoles);
    const perms = await dbService.db.select().from(permissions);
    const cats = await dbService.db.select().from(categories);
    const [settings] = await dbService.db.select().from(storeSettings);

    expect(roles).toHaveLength(6);
    expect(perms).toHaveLength(128);
    expect(cats).toHaveLength(12);
    expect(settings?.currencyCode).toBe("INR");
    // Business decisions D1-D8 remain unconfirmed NULLs rather than hardcoded guesses
    expect(settings?.shippingFeePaise).toBeNull();
    expect(settings?.codMaxOrderPaise).toBeNull();
  });

  it("enforces PostgreSQL unique, foreign key, check, and partial-unique constraints", async () => {
    const [sareeCat] = await dbService.db
      .select()
      .from(categories)
      .where(eq(categories.slug, "saree"))
      .limit(1);

    expect(sareeCat).toBeDefined();

    // Unique slug constraint
    await expect(
      rawPool.query(
        "INSERT INTO categories (slug, name) VALUES ('saree', 'Duplicate Saree')",
      ),
    ).rejects.toMatchObject({ code: "23505" });

    // Foreign key constraint on products.main_category_id
    await expect(
      rawPool.query(
        `INSERT INTO products (slug, sku_base, name, description, main_category_id, selling_price_paise)
         VALUES ('orphan-saree', 'THOL-ORPHAN', 'Orphan Saree', 'Desc', '99999999-9999-4999-8999-999999999999', 1500000)`,
      ),
    ).rejects.toMatchObject({ code: "23503" });

    // Check constraint on compare_at_price_paise >= selling_price_paise
    await expect(
      rawPool.query(
        `INSERT INTO products (slug, sku_base, name, description, main_category_id, selling_price_paise, compare_at_price_paise)
         VALUES ('bad-compare', 'THOL-BADCMP', 'Bad Compare', 'Desc', $1, 2000000, 1500000)`,
        [sareeCat!.id],
      ),
    ).rejects.toMatchObject({ code: "23514" });

    // Disabled staff with is_active = true violates chk_staff_disabled_inactive
    await expect(
      rawPool.query(
        `UPDATE staff_members SET is_active = TRUE WHERE user_id = $1`,
        [IDS.inactiveStaff],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("rejects missing, expired, wrong-issuer, wrong-audience, and rogue-signed JWTs (401)", async () => {
    await request(app.getHttpServer()).get("/api/v1/auth/me").expect(401);

    const expiredToken = await jwksServer.signToken({
      sub: IDS.customer,
      email: "customer@thol.local",
      expiresIn: "-10s",
    });
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${expiredToken}`)
      .expect(401);

    const wrongIssuerToken = await jwksServer.signToken({
      sub: IDS.customer,
      email: "customer@thol.local",
      issuerOverride: "https://evil.example/auth/v1",
    });
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${wrongIssuerToken}`)
      .expect(401);

    const wrongAudToken = await jwksServer.signToken({
      sub: IDS.customer,
      email: "customer@thol.local",
      audienceOverride: "wrong-audience",
    });
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${wrongAudToken}`)
      .expect(401);

    const rogueSignedToken = await jwksServer.signToken({
      sub: IDS.superAdmin,
      email: "superadmin@thol.local",
      useUntrustedKey: true,
    });
    await request(app.getHttpServer())
      .get("/api/v1/admin/staff")
      .set("Authorization", `Bearer ${rogueSignedToken}`)
      .expect(401);
  });

  it("allows customer profile/address workflows while blocking customer access to all admin APIs", async () => {
    const customerToken = await jwksServer.signToken({
      sub: IDS.customer,
      email: "ananya.kapoor@example.com",
      aal: "aal1",
    });

    const syncRes = await request(app.getHttpServer())
      .post("/api/v1/auth/sync-profile")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({ fullName: "Ananya Kapoor", preferredSize: "M" })
      .expect(201);

    expect(syncRes.body.data.customerId).toBeTruthy();

    const meRes = await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${customerToken}`)
      .expect(200);
    expect(meRes.body.data.actorKind).toBe("customer");
    expect(meRes.body.data.permissions).toEqual([]);

    // Valid Indian pincode address creation
    await request(app.getHttpServer())
      .post("/api/v1/profile/addresses")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        label: "Home",
        recipientName: "Ananya Kapoor",
        phone: "+919876543210",
        line1: "42 Heritage Enclave",
        city: "Amritsar",
        state: "Punjab",
        pincode: "143001",
        isDefault: true,
      })
      .expect(201);

    // Invalid Indian pincode is rejected by Zod + DB constraint
    await request(app.getHttpServer())
      .post("/api/v1/profile/addresses")
      .set("Authorization", `Bearer ${customerToken}`)
      .send({
        label: "Invalid",
        recipientName: "Ananya Kapoor",
        phone: "+919876543210",
        line1: "42 Heritage Enclave",
        city: "Amritsar",
        state: "Punjab",
        pincode: "01234",
      })
      .expect(400);

    // Customer tokens must NEVER reach admin routes even if spoofing headers
    await request(app.getHttpServer())
      .get("/api/v1/admin/products")
      .set("Authorization", `Bearer ${customerToken}`)
      .set("x-admin-role", "SUPER_ADMIN")
      .expect(403);

    await request(app.getHttpServer())
      .get("/api/v1/admin/settings")
      .set("Authorization", `Bearer ${customerToken}`)
      .expect(403);
  });

  it("enforces DB permissions per role, denies inactive staff, and enforces MFA (aal2) on sensitive routes", async () => {
    const supportToken = await jwksServer.signToken({
      sub: IDS.supportStaff,
      email: "support@thol.local",
      aal: "aal1",
    });
    const financeToken = await jwksServer.signToken({
      sub: IDS.financeStaff,
      email: "finance@thol.local",
      aal: "aal1",
    });
    const storeManagerToken = await jwksServer.signToken({
      sub: IDS.storeManager,
      email: "store@thol.local",
      aal: "aal1",
    });
    const inactiveStaffToken = await jwksServer.signToken({
      sub: IDS.inactiveStaff,
      email: "former@thol.local",
      aal: "aal2",
    });
    const superAdminAal1Token = await jwksServer.signToken({
      sub: IDS.superAdmin,
      email: "superadmin@thol.local",
      aal: "aal1",
    });
    const superAdminAal2Token = await jwksServer.signToken({
      sub: IDS.superAdmin,
      email: "superadmin@thol.local",
      aal: "aal2",
    });

    // Customer Support lacks products:view
    await request(app.getHttpServer())
      .get("/api/v1/admin/products")
      .set("Authorization", `Bearer ${supportToken}`)
      .expect(403);

    // Finance has settings:view (aal1 ok for read), lacks products:create
    await request(app.getHttpServer())
      .get("/api/v1/admin/settings")
      .set("Authorization", `Bearer ${financeToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${financeToken}`)
      .send({})
      .expect(403);

    // Inactive staff even with valid aal2 token is strictly denied (STAFF_INACTIVE)
    const inactiveRes = await request(app.getHttpServer())
      .get("/api/v1/admin/products")
      .set("Authorization", `Bearer ${inactiveStaffToken}`)
      .expect(403);
    expect(inactiveRes.body.error.code).toBe("STAFF_INACTIVE");

    // Store Manager creates active product with internal costPricePaise
    const [sareeCat] = await dbService.db
      .select()
      .from(categories)
      .where(eq(categories.slug, "saree"))
      .limit(1);

    const createdProdRes = await request(app.getHttpServer())
      .post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${storeManagerToken}`)
      .send({
        slug: "noir-black-raw-silk-saree",
        skuBase: "THOL24W27",
        name: "Noir Black Embroidered Raw Silk Saree",
        description: "Pure raw silk saree with foil motifs.",
        mainCategoryId: sareeCat!.id,
        status: "active",
        sellingPricePaise: 2800000,
        costPricePaise: 1200000,
      })
      .expect(201);

    expect(createdProdRes.body.data.costPricePaise).toBe(1200000);

    // Verify public endpoint NEVER returns costPricePaise
    const publicList = await request(app.getHttpServer())
      .get("/api/v1/products")
      .expect(200);
    expect(publicList.body.data).toHaveLength(1);
    expect(publicList.body.data[0].slug).toBe("noir-black-raw-silk-saree");
    expect(publicList.body.data[0].costPricePaise).toBeUndefined();

    // Verify PostgreSQL RLS/column grants also block anon/authenticated SQL reads of cost_price_paise
    const client = await rawPool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE authenticated");
      await expect(
        client.query("SELECT cost_price_paise FROM products"),
      ).rejects.toMatchObject({ code: "42501" });
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    // SuperAdmin with aal1 is blocked on MFA-protected staff invite & settings update (MFA_REQUIRED)
    const mfaBlockedSettings = await request(app.getHttpServer())
      .patch("/api/v1/admin/settings")
      .set("Authorization", `Bearer ${superAdminAal1Token}`)
      .send({ shippingFeePaise: 25000 })
      .expect(403);
    expect(mfaBlockedSettings.body.error.code).toBe("MFA_REQUIRED");

    const mfaBlockedInvite = await request(app.getHttpServer())
      .post("/api/v1/admin/staff/invite")
      .set("Authorization", `Bearer ${superAdminAal1Token}`)
      .send({
        email: "new.merchandiser@thol.local",
        fullName: "Neha Merchandiser",
        roleKey: "STORE_MANAGER",
      })
      .expect(403);
    expect(mfaBlockedInvite.body.error.code).toBe("MFA_REQUIRED");

    // SuperAdmin with elevated aal2 succeeds on sensitive routes
    const settingsUpdated = await request(app.getHttpServer())
      .patch("/api/v1/admin/settings")
      .set("Authorization", `Bearer ${superAdminAal2Token}`)
      .send({
        shippingFeePaise: 25000,
        freeShippingThresholdPaise: 1500000,
        codMaxOrderPaise: 5000000,
      })
      .expect(200);
    expect(settingsUpdated.body.data.shippingFeePaise).toBe(25000);

    const inviteRes = await request(app.getHttpServer())
      .post("/api/v1/admin/staff/invite")
      .set("Authorization", `Bearer ${superAdminAal2Token}`)
      .send({
        email: "new.merchandiser@thol.local",
        fullName: "Neha Merchandiser",
        roleKey: "STORE_MANAGER",
      })
      .expect(201);
    expect(inviteRes.body.data.roleKey).toBe("STORE_MANAGER");

    // Duplicate category slug through API maps Drizzle cause 23505 to clean 409 CONFLICT
    const dupCatRes = await request(app.getHttpServer())
      .post("/api/v1/admin/categories")
      .set("Authorization", `Bearer ${storeManagerToken}`)
      .send({ slug: "saree", name: "Duplicate Saree" })
      .expect(409);
    expect(dupCatRes.body.error.code).toBe("CONFLICT");

    // Deleting a category still referenced by a product violates ON DELETE RESTRICT
    await expect(
      dbService.db.delete(categories).where(eq(categories.id, sareeCat!.id)),
    ).rejects.toMatchObject({ cause: { code: "23503" } });

    // Clean up test product so clean constraints hold
    await dbService.db
      .delete(products)
      .where(eq(products.slug, "noir-black-raw-silk-saree"));
  });
});
