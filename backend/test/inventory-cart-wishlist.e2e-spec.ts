import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { eq, sql } from "drizzle-orm";
import { Pool } from "pg";
import request from "supertest";
import type { BackendEnv } from "../src/config/env.schema";
import { DatabaseService } from "../src/database/database.service";
import { runSqlMigrations } from "../src/database/migrate";
import { rollbackLatestMigration } from "../src/database/rollback";
import { seedFoundationDatabase } from "../src/database/seed";
import {
  categories,
  customers,
  inventoryBalances,
  inventoryMovements,
  products,
  productVariants,
  staffMembers,
  staffRoles,
  stockReservations,
  userProfiles,
} from "../src/database/schema";
import { InventoryReservationService } from "../src/modules/inventory/inventory-reservation.service";
import {
  type EphemeralPostgresContext,
  type LocalJwksServer,
  startEphemeralPostgres,
  startLocalJwksServer,
} from "./helpers/pg-test-harness";

const IDS = {
  storeManager: "1111aaaa-1111-4111-8111-111111111111",
  supportStaff: "2222bbbb-2222-4222-8222-222222222222",
  superAdmin: "3333cccc-3333-4333-8333-333333333333",
  customerA: "4444dddd-4444-4444-8444-444444444444",
  customerB: "5555eeee-5555-4555-8555-555555555555",
};

function extractSetCookieValue(
  setCookieHeaders: string | string[] | undefined,
  cookieName: string,
): string | null {
  const list = Array.isArray(setCookieHeaders)
    ? setCookieHeaders
    : setCookieHeaders
      ? [setCookieHeaders]
      : [];
  for (const raw of list) {
    if (raw.startsWith(`${cookieName}=`)) {
      return raw;
    }
  }
  return null;
}

describe("Phase 4.2B Inventory, Concurrency Reservations, Expiry, Cart & Wishlist E2E", () => {
  let pgCtx: EphemeralPostgresContext;
  let jwksServer: LocalJwksServer;
  let app: INestApplication;
  let dbService: DatabaseService;
  let reservationService: InventoryReservationService;
  let rawPool: Pool;
  let originalEnv: NodeJS.ProcessEnv;

  let storeMgrToken: string;
  let supportToken: string;
  let superAdminMfaToken: string;
  let customerAToken: string;
  let customerBToken: string;

  let categoryId: string;
  let productId: string;
  let productSlug: string;
  let variantMId: string;
  let variantMSku: string;
  let variantLId: string;
  let variantLSku: string;
  let customerACustomerId: string;

  beforeAll(async () => {
    originalEnv = { ...process.env };
    pgCtx = await startEphemeralPostgres();
    jwksServer = await startLocalJwksServer();

    process.env.NODE_ENV = "test";
    process.env.PORT = "4012";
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

    const firstMig = await runSqlMigrations(pgCtx.databaseUrl);
    expect(firstMig.applied).toContain(
      "0017_round4_lifecycle_and_constraints.sql",
    );

    // Verify clean rollback + re-apply of latest migration
    const rolled = await rollbackLatestMigration(pgCtx.databaseUrl);
    expect(rolled).toBe("0017_round4_lifecycle_and_constraints.sql");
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
    reservationService = app.get(InventoryReservationService);
    rawPool = new Pool({ connectionString: pgCtx.databaseUrl });

    const roles = await dbService.db.select().from(staffRoles);
    const roleMap = new Map(roles.map((r) => [r.roleKey, r.id]));

    await dbService.db.insert(userProfiles).values([
      {
        id: IDS.storeManager,
        email: "store.mgr@thol.local",
        fullName: "Meera Store Manager",
        emailVerified: true,
      },
      {
        id: IDS.supportStaff,
        email: "support@thol.local",
        fullName: "Riya Support",
        emailVerified: true,
      },
      {
        id: IDS.superAdmin,
        email: "super.admin@thol.local",
        fullName: "Aarav Super Admin",
        emailVerified: true,
      },
      {
        id: IDS.customerA,
        email: "aditi.sharma@thol.local",
        fullName: "Aditi Sharma",
        emailVerified: true,
      },
      {
        id: IDS.customerB,
        email: "kavya.kapoor@thol.local",
        fullName: "Kavya Kapoor",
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
        userId: IDS.supportStaff,
        roleId: roleMap.get("CUSTOMER_SUPPORT")!,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
      {
        userId: IDS.superAdmin,
        roleId: roleMap.get("SUPER_ADMIN")!,
        status: "active",
        isActive: true,
        mfaRequired: true,
      },
    ]);

    const [custARow] = await dbService.db
      .insert(customers)
      .values([
        { userId: IDS.customerA, status: "active" },
        { userId: IDS.customerB, status: "active" },
      ])
      .returning();
    customerACustomerId = custARow!.id;

    storeMgrToken = await jwksServer.signToken({
      sub: IDS.storeManager,
      email: "store.mgr@thol.local",
      aal: "aal1",
    });
    supportToken = await jwksServer.signToken({
      sub: IDS.supportStaff,
      email: "support@thol.local",
      aal: "aal1",
    });
    superAdminMfaToken = await jwksServer.signToken({
      sub: IDS.superAdmin,
      email: "super.admin@thol.local",
      aal: "aal2",
    });
    customerAToken = await jwksServer.signToken({
      sub: IDS.customerA,
      email: "aditi.sharma@thol.local",
      aal: "aal1",
    });
    customerBToken = await jwksServer.signToken({
      sub: IDS.customerB,
      email: "kavya.kapoor@thol.local",
      aal: "aal1",
    });

    const [cat] = await dbService.db
      .select()
      .from(categories)
      .where(eq(categories.slug, "anarkali"))
      .limit(1);
    categoryId = cat!.id;

    // Create a live published garment with 2 SKU variants (M & L)
    const prodRes = await request(app.getHttpServer())
      .post("/api/v1/admin/products")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        slug: "emerald-zari-chanderi-anarkali",
        skuBase: "THOL-INV-01",
        name: "Emerald Zari Chanderi Anarkali",
        shortDescription: "Handwoven Chanderi silk anarkali",
        description: "Intricate zari yoke on emerald chanderi silk.",
        mainCategoryId: categoryId,
        status: "active",
        sellingPricePaise: 2450000,
        fabric: "Chanderi Silk",
        variants: [
          {
            sku: "THOL-INV-01-M",
            size: "M",
            colourName: "Emerald",
            colourHex: "#1B5E42",
          },
          {
            sku: "THOL-INV-01-L",
            size: "L",
            colourName: "Emerald",
            colourHex: "#1B5E42",
          },
        ],
      })
      .expect(201);

    productId = prodRes.body.data.id;
    productSlug = prodRes.body.data.slug;
    variantMId = prodRes.body.data.variants.find(
      (v: { size: string }) => v.size === "M",
    ).id;
    variantMSku = "THOL-INV-01-M";
    variantLId = prodRes.body.data.variants.find(
      (v: { size: string }) => v.size === "L",
    ).id;
    variantLSku = "THOL-INV-01-L";
  });

  afterAll(async () => {
    if (app) await app.close();
    if (rawPool) await rawPool.end();
    if (jwksServer) await jwksServer.close();
    if (pgCtx) await pgCtx.stop();
    process.env = originalEnv;
  });

  it("blocks unverified inventory from public purchase and enforces opening-stock validation reports", async () => {
    // 1. Newly created variant starts unverified & non-purchasable, without exposing counts
    const pubAvailBefore = await request(app.getHttpServer())
      .get(`/api/v1/store/availability/variants/${variantMId}`)
      .expect(200);
    expect(pubAvailBefore.body.data.availabilityStatus).toBe("unavailable");
    expect(pubAvailBefore.body.data.purchasable).toBe(false);
    expect(pubAvailBefore.body.data.onHandQty).toBeUndefined();
    expect(pubAvailBefore.body.data.availableQty).toBeUndefined();

    // 2. Cart addition rejected cleanly while stock is unverified
    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: variantMId, quantity: 1 })
      .expect(409);

    // 3. Direct reservation rejected while stock is unverified
    await expect(
      reservationService.createReservations({
        items: [{ variantId: variantMId, quantity: 1 }],
        idempotencyKey: "unverified-attempt-001",
      }),
    ).rejects.toMatchObject({ status: 409 });

    // 4. Dry-run opening import detects duplicate SKUs, invalid SKUs, and negative quantities
    const dryReport = await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/opening-stock")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        dryRun: true,
        items: [
          { sku: variantMSku, quantity: 4 },
          { sku: variantMSku, quantity: 2 },
          { sku: "UNKNOWN-SKU-999", quantity: 3 },
          { sku: variantLSku, quantity: -1 },
        ],
      })
      .expect(201);
    expect(dryReport.body.data.duplicateSkus).toContain(variantMSku);
    expect(dryReport.body.data.invalidSkus).toContain("UNKNOWN-SKU-999");
    expect(dryReport.body.data.errors).toHaveLength(3);

    // Invalid non-dry-run batch rejected cleanly
    await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/opening-stock")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        dryRun: false,
        items: [{ sku: "UNKNOWN-SKU-999", quantity: 3 }],
      })
      .expect(400);

    // 5. Valid opening import succeeds but keeps stock UNVERIFIED and non-purchasable
    const validImport = await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/opening-stock")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        dryRun: false,
        idempotencyKey: "opening-import-batch-001",
        items: [
          { sku: variantMSku, quantity: 5 },
          { sku: variantLSku, quantity: 3 },
        ],
      })
      .expect(201);
    expect(validImport.body.data.appliedCount).toBe(2);
    expect(validImport.body.data.importedItems[0].verificationStatus).toBe(
      "unverified",
    );

    const stillUnverified = await request(app.getHttpServer())
      .get(`/api/v1/store/availability/variants/${variantMId}`)
      .expect(200);
    expect(stillUnverified.body.data.purchasable).toBe(false);

    // Support staff cannot mutate inventory (RBAC check)
    await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/verify")
      .set("Authorization", `Bearer ${supportToken}`)
      .send({ items: [{ variantId: variantMId }] })
      .expect(403);

    // 6. Complete showroom verification -> now purchasable!
    const verifyRes = await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/verify")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        idempotencyKey: "verify-batch-001",
        items: [
          { variantId: variantMId, confirmedOnHandQty: 4 },
          { variantId: variantLId, confirmedOnHandQty: 2 },
        ],
        notes: "Showroom floor count verified",
      })
      .expect(201);
    expect(verifyRes.body.data.verifiedCount).toBe(2);

    const afterVerify = await request(app.getHttpServer())
      .get(`/api/v1/store/availability/products/${productSlug}`)
      .expect(200);
    expect(afterVerify.body.data.purchasable).toBe(true);
    expect(afterVerify.body.data.availabilityStatus).toBe("in_stock");

    // Threshold + Coming Soon + low-stock visibility toggle check
    await request(app.getHttpServer())
      .patch("/api/v1/admin/settings")
      .set("Authorization", `Bearer ${superAdminMfaToken}`)
      .send({ revealLowStockPublicly: true, lowStockThreshold: 2 })
      .expect(200);

    const lowVariantCheck = await request(app.getHttpServer())
      .get(`/api/v1/store/availability/variants/${variantLId}`)
      .expect(200);
    expect(lowVariantCheck.body.data.availabilityStatus).toBe("low_stock");

    // Hide scarcity again by default
    await request(app.getHttpServer())
      .patch("/api/v1/admin/settings")
      .set("Authorization", `Bearer ${superAdminMfaToken}`)
      .send({ revealLowStockPublicly: false })
      .expect(200);
  });

  it("enforces manual adjustments, idempotency keys, negative stock protection, append-only ledger, and return inspection gate", async () => {
    // Variant L currently has onHand=2, reserved=0.
    // 1. Negative adjustment exceeding onHand must fail cleanly
    await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/adjustments")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        variantId: variantLId,
        movementType: "manual_adjustment",
        quantityDelta: -5,
        reason: "Over-deduction test",
        idempotencyKey: "neg-test-001",
      })
      .expect(422);

    // 2. Idempotent adjustment called twice applies +1 exactly once
    const firstAdj = await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/adjustments")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        variantId: variantLId,
        movementType: "manual_adjustment",
        quantityDelta: 1,
        reason: "Atelier shelf unit added",
        idempotencyKey: "adj-idem-key-100",
      })
      .expect(201);
    expect(firstAdj.body.data.idempotent).toBe(false);
    expect(firstAdj.body.data.balance.onHandQty).toBe(3);

    const replayAdj = await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/adjustments")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        variantId: variantLId,
        movementType: "manual_adjustment",
        quantityDelta: 1,
        reason: "Atelier shelf unit added",
        idempotencyKey: "adj-idem-key-100",
      })
      .expect(201);
    expect(replayAdj.body.data.idempotent).toBe(true);
    expect(replayAdj.body.data.balance.onHandQty).toBe(3);

    // 3. Append-only ledger rejects direct SQL UPDATE and DELETE
    await expect(
      rawPool.query(
        "UPDATE inventory_movements SET quantity_change = 999 WHERE id = $1",
        [firstAdj.body.data.movement.id],
      ),
    ).rejects.toThrow(/append-only/i);

    // 4. Return stock CANNOT be restocked before inspection approval
    await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/adjustments")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        variantId: variantLId,
        movementType: "return_restock",
        quantityDelta: 1,
        reason: "Attempted premature restock without inspection",
        idempotencyKey: "ret-unapproved-001",
      })
      .expect(422);

    // DB constraint also independently rejects unapproved SQL insert
    await expect(
      rawPool.query(
        `INSERT INTO inventory_movements (product_id, variant_id, movement_type, quantity_change, previous_balance, resulting_balance, previous_on_hand, resulting_on_hand, previous_reserved, resulting_reserved, reason, idempotency_key)
         VALUES ($1, $2, 'return_restock', 1, 3, 4, 3, 4, 0, 0, 'bypass attempt', 'sql-bypass-001')`,
        [productId, variantLId],
      ),
    ).rejects.toMatchObject({ code: "23514" });

    // Approved return inspection DOES restock and increment returnedQty
    const approvedReturn = await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/adjustments")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        variantId: variantLId,
        movementType: "return_restock",
        quantityDelta: 1,
        reason: "Amritsar QC inspection passed cleanly",
        referenceType: "return_inspection",
        referenceId: "RET-INSP-8841",
        inspectionApproved: true,
        idempotencyKey: "ret-approved-001",
      })
      .expect(201);
    expect(approvedReturn.body.data.balance.onHandQty).toBe(4);
    expect(approvedReturn.body.data.balance.returnedQty).toBe(1);

    // Bring Variant L back down cleanly to 1 unit via damaged_stock for concurrency test
    await request(app.getHttpServer())
      .post("/api/v1/admin/inventory/adjustments")
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({
        variantId: variantLId,
        movementType: "damaged_stock",
        quantityDelta: -3,
        reason: "Set exact 1 unit available before final-unit concurrency race",
        idempotencyKey: "prep-concurrency-unit",
      })
      .expect(201);

    // PostgreSQL PostgREST role `authenticated` has ZERO read/write access on inventory tables
    const client = await rawPool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE authenticated");
      await expect(
        client.query("SELECT on_hand_qty FROM inventory_balances LIMIT 1"),
      ).rejects.toMatchObject({ code: "42501" });
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  it("guarantees ACID PostgreSQL locking under simultaneous last-unit races, rolls back partial multi-variant failures, and runs idempotent worker/sweep expiry", async () => {
    // State check: Variant M has 4 available, Variant L has 1 available!
    const [varLStart] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantLId));
    expect(varLStart?.availableQty).toBe(1);

    // 1. Two customers request the LAST available unit of Variant L simultaneously via real PostgreSQL connections!
    const raceResults = await Promise.allSettled([
      reservationService.createReservations({
        items: [{ variantId: variantLId, quantity: 1 }],
        idempotencyKey: "race-cust-A-001",
        customerId: customerACustomerId,
      }),
      reservationService.createReservations({
        items: [{ variantId: variantLId, quantity: 1 }],
        idempotencyKey: "race-cust-B-001",
      }),
    ]);

    const fulfilled = raceResults.filter((r) => r.status === "fulfilled");
    const rejected = raceResults.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const winnerRes =
      fulfilled[0]!.status === "fulfilled" ? fulfilled[0]!.value : null;
    const winningReservationId = winnerRes!.reservations[0]!.id;

    const [afterRace] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantLId));
    expect(afterRace?.onHandQty).toBe(1);
    expect(afterRace?.reservedQty).toBe(1);
    expect(afterRace?.availableQty).toBe(0);

    // Public availability immediately reports out_of_stock when last unit is reserved!
    const oosAvail = await request(app.getHttpServer())
      .get(`/api/v1/store/availability/variants/${variantLId}`)
      .expect(200);
    expect(oosAvail.body.data.availabilityStatus).toBe("out_of_stock");
    expect(oosAvail.body.data.purchasable).toBe(false);

    // 2. Multi-variant rollback safety: Variant M (avail 4) + Variant L (avail 0) requested together -> BOTH roll back!
    await expect(
      reservationService.createReservations({
        items: [
          { variantId: variantMId, quantity: 2 },
          { variantId: variantLId, quantity: 1 },
        ],
        idempotencyKey: "multi-rollback-001",
      }),
    ).rejects.toMatchObject({ status: 409 });

    const [varMAfterRollback] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantMId));
    expect(varMAfterRollback?.reservedQty).toBe(0);
    expect(varMAfterRollback?.availableQty).toBe(4);

    // 3. Simulate expiry timestamp elapsed & fire duplicate concurrent expiry workers -> released ONCE only!
    await dbService.db
      .update(stockReservations)
      .set({ expiresAt: new Date(Date.now() - 10_000) })
      .where(eq(stockReservations.id, winningReservationId));

    const [exp1, exp2, exp3] = await Promise.all([
      reservationService.expireReservationById(winningReservationId),
      reservationService.expireReservationById(winningReservationId),
      reservationService.sweepExpiredReservations(50),
    ]);

    const releaseOutcomes = [
      exp1.expired ? 1 : 0,
      exp2.expired ? 1 : 0,
      exp3.expiredCount,
    ];
    expect(releaseOutcomes.reduce((a, b) => a + b, 0)).toBe(1);

    const [afterExpiry] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantLId));
    expect(afterExpiry?.reservedQty).toBe(0);
    expect(afterExpiry?.availableQty).toBe(1);

    const releaseMovements = await dbService.db
      .select()
      .from(inventoryMovements)
      .where(eq(inventoryMovements.referenceId, winningReservationId));
    expect(
      releaseMovements.filter((m) => m.movementType === "reservation_release"),
    ).toHaveLength(1);

    // 4. Multi-variant concurrent reverse-order reservations (no deadlocks + idempotency replay)
    const [multiA, multiB] = await Promise.all([
      reservationService.createReservations({
        items: [
          { variantId: variantLId, quantity: 1 },
          { variantId: variantMId, quantity: 1 },
        ],
        idempotencyKey: "sorted-order-A",
      }),
      reservationService.createReservations({
        items: [{ variantId: variantMId, quantity: 2 }],
        idempotencyKey: "sorted-order-B",
      }),
    ]);
    expect(multiA.reservations).toHaveLength(2);
    expect(multiB.reservations).toHaveLength(1);

    // Calling identical idempotencyKey returns original reservation group without modifying reservedQty
    const replayMultiA = await reservationService.createReservations({
      items: [
        { variantId: variantLId, quantity: 1 },
        { variantId: variantMId, quantity: 1 },
      ],
      idempotencyKey: "sorted-order-A",
    });
    expect(replayMultiA.idempotent).toBe(true);
    expect(replayMultiA.reservationGroupId).toBe(multiA.reservationGroupId);

    // Release active reservations cleanly before storefront cart tests
    for (const r of [...multiA.reservations, ...multiB.reservations]) {
      await reservationService.releaseReservation(r.id, "Test cleanup");
    }

    const [varMFinal] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantMId));
    expect(varMFinal?.reservedQty).toBe(0);
    expect(varMFinal?.availableQty).toBe(4);
  });

  it("persists guest and customer carts, rejects price tampering and unauthorized access, handles unavailable items, and merges guest bags cleanly", async () => {
    // 1. Price tampering rejected strictly (400 VALIDATION_ERROR)
    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .send({
        variantId: variantMId,
        quantity: 1,
        unitPricePaise: 100,
      })
      .expect(400);

    // 2. Guest shopper adds item -> backend sets opaque HttpOnly cookie & computes server price
    const guestAddRes = await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .send({ variantId: variantMId, quantity: 2 })
      .expect(201);

    const guestCookie = extractSetCookieValue(
      guestAddRes.headers["set-cookie"],
      "thol_guest_cart",
    );
    expect(guestCookie).toBeTruthy();
    expect(guestAddRes.body.data.ownerKind).toBe("guest");
    expect(guestAddRes.body.data.itemCount).toBe(2);
    expect(guestAddRes.body.data.subtotalPaise).toBe(2450000 * 2);

    // 3. Guest cookie persists cart across subsequent requests
    const guestRead = await request(app.getHttpServer())
      .get("/api/v1/store/cart")
      .set("Cookie", guestCookie!)
      .expect(200);
    expect(guestRead.body.data.items).toHaveLength(1);
    const guestItemId = guestRead.body.data.items[0].id as string;

    // Update guest cart quantity to 1
    const guestPatch = await request(app.getHttpServer())
      .patch(`/api/v1/store/cart/items/${guestItemId}`)
      .set("Cookie", guestCookie!)
      .send({ quantity: 1 })
      .expect(200);
    expect(guestPatch.body.data.itemCount).toBe(1);

    // Admin updates product price -> Cart dynamically reflects updated DB price!
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/products/${productId}`)
      .set("Authorization", `Bearer ${storeMgrToken}`)
      .send({ sellingPricePaise: 2600000 })
      .expect(200);

    const cartAfterPriceChange = await request(app.getHttpServer())
      .get("/api/v1/store/cart")
      .set("Cookie", guestCookie!)
      .expect(200);
    expect(cartAfterPriceChange.body.data.subtotalPaise).toBe(2600000);

    // 4. Customer A also adds Variant L (qty 1), then merges Guest Cookie into Customer A's cart!
    const custAddRes = await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: variantLId, quantity: 1 })
      .expect(201);
    const custLItemId = custAddRes.body.data.items[0].id as string;

    const mergeRes = await request(app.getHttpServer())
      .post("/api/v1/store/cart/merge")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Cookie", guestCookie!)
      .send({})
      .expect(201);
    expect(mergeRes.body.data.ownerKind).toBe("customer");
    expect(mergeRes.body.data.items).toHaveLength(2);
    expect(mergeRes.body.data.itemCount).toBe(2);

    // 5. Ownership isolation: Customer B CANNOT update or remove Customer A's cart item
    await request(app.getHttpServer())
      .patch(`/api/v1/store/cart/items/${custLItemId}`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .send({ quantity: 2 })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/store/cart/items/${custLItemId}`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .expect(404);

    // 6. Unavailable handling: Reserve the single unit of Variant L so it becomes OOS while inside Customer A's bag!
    const holdL = await reservationService.createReservations({
      items: [{ variantId: variantLId, quantity: 1 }],
      idempotencyKey: "cart-unavailable-check-01",
    });

    const custCartWithUnavailable = await request(app.getHttpServer())
      .get("/api/v1/store/cart")
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(custCartWithUnavailable.body.data.hasUnavailableItems).toBe(true);
    const lineL = custCartWithUnavailable.body.data.items.find(
      (i: { variantId: string }) => i.variantId === variantLId,
    );
    expect(lineL.purchasable).toBe(false);
    expect(lineL.availabilityStatus).toBe("out_of_stock");

    await reservationService.releaseReservation(
      holdL.reservations[0]!.id,
      "Cleanup after unavailable cart check",
    );

    // Removing & clearing cart cleanly works
    await request(app.getHttpServer())
      .delete(`/api/v1/store/cart/items/${custLItemId}`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
  });

  it("supports persistent duplicate-safe wishlists, ownership isolation, unavailable move-to-cart rejection, and guest wishlist merging", async () => {
    // 1. Guest saves product to wishlist -> creates guest cookie, duplicate add prevented cleanly
    const guestWish1 = await request(app.getHttpServer())
      .post("/api/v1/store/wishlist/items")
      .send({ productId })
      .expect(201);

    const guestCookie = extractSetCookieValue(
      guestWish1.headers["set-cookie"],
      "thol_guest_cart",
    );
    expect(guestCookie).toBeTruthy();
    expect(guestWish1.body.data.totalCount).toBe(1);

    // Concurrent duplicate adds produce strictly 1 record
    const [dup1, dup2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/store/wishlist/items")
        .set("Cookie", guestCookie!)
        .send({ productId }),
      request(app.getHttpServer())
        .post("/api/v1/store/wishlist/items")
        .set("Cookie", guestCookie!)
        .send({ productId }),
    ]);
    expect(dup1.status).toBe(201);
    expect(dup2.status).toBe(201);
    expect(dup2.body.data.totalCount).toBe(1);

    // 2. Customer A merges guest wishlist cleanly
    const mergedWish = await request(app.getHttpServer())
      .post("/api/v1/store/wishlist/merge")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Cookie", guestCookie!)
      .send({})
      .expect(201);
    expect(mergedWish.body.data.ownerKind).toBe("customer");
    expect(mergedWish.body.data.totalCount).toBe(1);

    // 3. Ownership isolation: Customer B sees 0 items & cannot delete Customer A's item
    const custBWish = await request(app.getHttpServer())
      .get("/api/v1/store/wishlist")
      .set("Authorization", `Bearer ${customerBToken}`)
      .expect(200);
    expect(custBWish.body.data.totalCount).toBe(0);

    await request(app.getHttpServer())
      .delete(`/api/v1/store/wishlist/items/${productId}`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .expect(404);

    // 4. Move to cart rejects an out-of-stock variant cleanly (keeping wishlist item safe)
    const holdL2 = await reservationService.createReservations({
      items: [{ variantId: variantLId, quantity: 1 }],
      idempotencyKey: "wish-oos-check-01",
    });
    await request(app.getHttpServer())
      .post(`/api/v1/store/wishlist/items/${productId}/move-to-cart`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: variantLId, quantity: 1 })
      .expect(409);

    await reservationService.releaseReservation(
      holdL2.reservations[0]!.id,
      "Cleanup after wishlist OOS check",
    );

    // 5. Moving an available variant into bag succeeds and removes bookmark
    const moveOk = await request(app.getHttpServer())
      .post(`/api/v1/store/wishlist/items/${productId}/move-to-cart`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: variantMId, quantity: 1 })
      .expect(201);
    expect(moveOk.body.data.wishlist.totalCount).toBe(0);
    expect(
      moveOk.body.data.cart.items.some(
        (i: { variantId: string }) => i.variantId === variantMId,
      ),
    ).toBe(true);

    // Also add & delete explicitly works
    await request(app.getHttpServer())
      .post("/api/v1/store/wishlist/items")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ slug: productSlug })
      .expect(201);

    const afterDel = await request(app.getHttpServer())
      .delete(`/api/v1/store/wishlist/items/${productId}`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(afterDel.body.data.totalCount).toBe(0);

    // Check summary stats in movements table match invariants cleanly
    const [moveCountRow] = await dbService.db
      .select({ totalMoves: sql<number>`count(*)::int` })
      .from(inventoryMovements);
    expect(moveCountRow?.totalMoves).toBeGreaterThanOrEqual(8);
  });
});
