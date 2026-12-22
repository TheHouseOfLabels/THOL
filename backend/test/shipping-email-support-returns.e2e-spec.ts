import "reflect-metadata";
import { spawn, type ChildProcess } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { INestApplication, INestApplicationContext } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { eq } from "drizzle-orm";
import IORedis from "ioredis";
import request from "supertest";
import type { BackendEnv } from "../src/config/env.schema";
import { DatabaseService } from "../src/database/database.service";
import { runSqlMigrations } from "../src/database/migrate";
import { rollbackLatestMigration } from "../src/database/rollback";
import {
  categories,
  customers,
  emailEvents,
  inventoryBalances,
  products,
  productVariants,
  shipmentHistory,
  staffMembers,
  staffRoles,
  supportMessages,
  taxClasses,
  userProfiles,
} from "../src/database/schema";
import { seedFoundationDatabase } from "../src/database/seed";
import { NotificationsQueueService } from "../src/modules/notifications/notifications-queue.service";
import { NotificationsService } from "../src/modules/notifications/notifications.service";
import {
  type EphemeralPostgresContext,
  type LocalJwksServer,
  startEphemeralPostgres,
  startLocalJwksServer,
} from "./helpers/pg-test-harness";

interface CapturedResendPayload {
  idempotencyKey?: string;
  body: {
    from: string;
    to: string[];
    subject: string;
    html: string;
    text: string;
  };
  assignedId: string;
}

async function startLocalResendMockServer(): Promise<{
  baseUrl: string;
  sent: CapturedResendPayload[];
  setFailCount: (n: number) => void;
  close: () => Promise<void>;
}> {
  let remainingFailures = 0;
  let seq = 0;
  const sent: CapturedResendPayload[] = [];

  const server = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/emails") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        if (remainingFailures > 0) {
          remainingFailures -= 1;
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ message: "Simulated Resend upstream 500 error" }));
          return;
        }
        seq += 1;
        const assignedId = `re_test_msg_${seq}`;
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const idemHeader = req.headers["idempotency-key"];
        sent.push({
          idempotencyKey: Array.isArray(idemHeader) ? idemHeader[0] : idemHeader,
          body: parsed,
          assignedId,
        });
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: assignedId }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    sent,
    setFailCount: (n: number) => {
      remainingFailures = n;
    },
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    },
  };
}

async function startLocalRedisProcess(port: number): Promise<{
  redisUrl: string;
  stop: () => Promise<void>;
}> {
  const winGetMsysBin =
    "C:\\Users\\HP\\AppData\\Local\\Microsoft\\WinGet\\Packages\\taizod1024.redis-windows-fork_Microsoft.Winget.Source_8wekyb3d8bbwe\\Redis-8.10.1-Windows-x64-msys2\\redis-server.exe";

  const candidates = [
    process.env.REDIS_SERVER_BIN,
    winGetMsysBin,
    "C:\\Users\\HP\\AppData\\Local\\Microsoft\\WinGet\\Links\\redis-server.exe",
    "redis-server",
  ].filter((x): x is string => Boolean(x));

  const found = candidates.find((p) => p === "redis-server" || fs.existsSync(p));
  if (!found) {
    throw new Error("redis-server binary not found for live BullMQ Phase 4.4 test");
  }

  const bin = found === "redis-server" ? found : fs.realpathSync(found);
  const binDir = found === "redis-server" ? undefined : path.dirname(bin);

  const child: ChildProcess = spawn(
    bin,
    ["--port", String(port), "--save", "", "--appendonly", "no"],
    {
      cwd: binDir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );

  const redisUrl = `redis://127.0.0.1:${port}`;
  const probe = new IORedis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
    lazyConnect: true,
  });

  try {
    const deadline = Date.now() + 10_000;
    let connected = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`redis-server exited unexpectedly with code ${child.exitCode}`);
      }
      try {
        await probe.connect().catch(() => undefined);
        const pong = await probe.ping();
        if (pong === "PONG") {
          connected = true;
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!connected) throw new Error(`Timed out waiting for Redis on ${redisUrl}`);
  } finally {
    probe.disconnect();
  }

  return {
    redisUrl,
    stop: async () => {
      if (!child.killed) {
        child.kill("SIGTERM");
        await new Promise((r) => setTimeout(r, 400));
      }
    },
  };
}

function buildSvixHeaders(
  secretWithPrefix: string,
  svixId: string,
  rawBodyStr: string,
) {
  const ts = String(Math.floor(Date.now() / 1000));
  const rawSecret = secretWithPrefix.startsWith("whsec_")
    ? secretWithPrefix.slice("whsec_".length)
    : secretWithPrefix;
  const sig = createHmac("sha256", Buffer.from(rawSecret, "base64"))
    .update(`${svixId}.${ts}.${rawBodyStr}`)
    .digest("base64");
  return {
    "svix-id": svixId,
    "svix-timestamp": ts,
    "svix-signature": `v1,${sig}`,
  };
}

describe("Phase 4.4 Manual Shipping, Resend Outbox/BullMQ, Support Confidentiality & 10-Stage Returns E2E", () => {
  let pgCtx: EphemeralPostgresContext;
  let jwksServer: LocalJwksServer;
  let resendServer: Awaited<ReturnType<typeof startLocalResendMockServer>>;
  let redisProc: { redisUrl: string; stop: () => Promise<void> };
  let app: INestApplication;
  let workerApp: INestApplicationContext;
  let dbService: DatabaseService;
  let notificationsService: NotificationsService;
  let originalEnv: NodeJS.ProcessEnv;

  let orderManagerToken: string;
  let supportAgentToken: string;
  let superAdminMfaToken: string;
  let customerAToken: string;
  let customerBToken: string;

  let variantMId: string;
  let productCustomId: string;
  let variantCustomId: string;
  let placedOrderId: string;
  let placedOrderNumber: string;
  let placedOrderItemId: string;

  const resendWebhookSecretRaw = Buffer.from(
    "thol-test-resend-svix-hmac-key-2026!",
  ).toString("base64");
  const resendWebhookSecret = `whsec_${resendWebhookSecretRaw}`;
  const redisPort = 6500 + (process.pid % 400);

  beforeAll(async () => {
    originalEnv = { ...process.env };
    pgCtx = await startEphemeralPostgres();
    jwksServer = await startLocalJwksServer();
    resendServer = await startLocalResendMockServer();
    redisProc = await startLocalRedisProcess(redisPort);

    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = pgCtx.databaseUrl;
    process.env.DIRECT_DATABASE_URL = pgCtx.databaseUrl;
    process.env.REDIS_ENABLED = "true";
    process.env.REDIS_URL = redisProc.redisUrl;
    process.env.SUPABASE_URL = "https://mock-dev-project.supabase.co";
    process.env.SUPABASE_JWKS_URL = jwksServer.jwksUrl;
    process.env.SUPABASE_JWT_ISSUER = jwksServer.issuer;
    process.env.SUPABASE_JWT_AUDIENCE = jwksServer.audience;
    process.env.MFA_ENFORCEMENT_MODE = "strict";
    process.env.ALLOW_SANDBOX_PAYMENT_GATEWAY = "true";
    process.env.RESEND_API_BASE_URL = resendServer.baseUrl;
    process.env.RESEND_API_KEY = "re_test_sandbox_local_mock";
    process.env.RESEND_FROM_EMAIL = "concierge@thehouseoflabels.shop";
    process.env.RESEND_SENDING_DOMAIN_VERIFIED = "true";
    process.env.RESEND_WEBHOOK_SECRET = resendWebhookSecret;
    process.env.CORS_ALLOWED_ORIGINS =
      "http://localhost:3000,http://localhost:3001";

    const migRes = await runSqlMigrations(pgCtx.databaseUrl);
    expect(migRes.applied).toContain(
      "0017_round4_lifecycle_and_constraints.sql",
    );

    // Verify clean rollback & reapplication of latest migration
    expect(await rollbackLatestMigration(pgCtx.databaseUrl)).toBe(
      "0017_round4_lifecycle_and_constraints.sql",
    );
    const reapplied = await runSqlMigrations(pgCtx.databaseUrl);
    expect(reapplied.applied).toEqual([
      "0017_round4_lifecycle_and_constraints.sql",
    ]);

    await seedFoundationDatabase(pgCtx.databaseUrl);

    const [{ AppModule }, { WorkerAppModule }, { configureAppSecurityAndDocs }] =
      await Promise.all([
        import("../src/app.module"),
        import("../src/main.worker"),
        import("../src/main.api"),
      ]);

    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = modRef.createNestApplication({ rawBody: true });
    const configService = app.get<ConfigService<BackendEnv, true>>(ConfigService);
    configureAppSecurityAndDocs(app, configService);
    await app.init();

    const workerModRef = await Test.createTestingModule({
      imports: [WorkerAppModule],
    }).compile();
    workerApp = workerModRef;
    await workerApp.init();

    const workerNotificationsQueue = workerApp.get(NotificationsQueueService);
    const workerNotificationsService = workerApp.get(NotificationsService);
    await workerNotificationsQueue.registerWorkerProcessor(async (job) => {
      await workerNotificationsService.deliverOutboxEvent(
        job.data.emailEventId,
        { throwOnTransientFailure: true },
      );
    });

    dbService = app.get(DatabaseService);
    notificationsService = app.get(NotificationsService);

    // Provision Super Admin, Order Manager, Customer Support & Customers A and B
    const roles = await dbService.db.select().from(staffRoles);
    const superRoleId = roles.find((r) => r.roleKey === "SUPER_ADMIN")!.id;
    const ordRoleId = roles.find((r) => r.roleKey === "ORDER_MANAGER")!.id;
    const supRoleId = roles.find((r) => r.roleKey === "CUSTOMER_SUPPORT")!.id;

    const superUserId = randomUUID();
    const ordUserId = randomUUID();
    const supUserId = randomUUID();
    const custAUserId = randomUUID();
    const custBUserId = randomUUID();

    await dbService.db.insert(userProfiles).values([
      {
        id: superUserId,
        email: "super@thehouseoflabels.shop",
        fullName: "Super Admin",
        emailVerified: true,
      },
      {
        id: ordUserId,
        email: "dispatch@thehouseoflabels.shop",
        fullName: "Amritsar Dispatch Lead",
        emailVerified: true,
      },
      {
        id: supUserId,
        email: "concierge@thehouseoflabels.shop",
        fullName: "Atelier Concierge Lead",
        emailVerified: true,
      },
      {
        id: custAUserId,
        email: "ananya.mehta@example.com",
        fullName: "Ananya Mehta",
        emailVerified: true,
      },
      {
        id: custBUserId,
        email: "meera.kapoor@example.com",
        fullName: "Meera Kapoor",
        emailVerified: true,
      },
    ]);

    await dbService.db.insert(staffMembers).values([
      {
        userId: superUserId,
        roleId: superRoleId,
        status: "active",
        isActive: true,
        mfaRequired: true,
      },
      {
        userId: ordUserId,
        roleId: ordRoleId,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
      {
        userId: supUserId,
        roleId: supRoleId,
        status: "active",
        isActive: true,
        mfaRequired: false,
      },
    ]);

    await dbService.db
      .insert(customers)
      .values([
        { userId: custAUserId, status: "active" },
        { userId: custBUserId, status: "active" },
      ]);

    superAdminMfaToken = await jwksServer.signToken({
      sub: superUserId,
      email: "super@thehouseoflabels.shop",
      aal: "aal2",
    });
    orderManagerToken = await jwksServer.signToken({
      sub: ordUserId,
      email: "dispatch@thehouseoflabels.shop",
      aal: "aal1",
    });
    supportAgentToken = await jwksServer.signToken({
      sub: supUserId,
      email: "concierge@thehouseoflabels.shop",
      aal: "aal1",
    });
    customerAToken = await jwksServer.signToken({
      sub: custAUserId,
      email: "ananya.mehta@example.com",
      aal: "aal1",
    });
    customerBToken = await jwksServer.signToken({
      sub: custBUserId,
      email: "meera.kapoor@example.com",
      aal: "aal1",
    });

    // Seed verified tax class & store checkout settings (leaving returnPolicyConfigured=false initially)
    const [taxClass] = await dbService.db
      .insert(taxClasses)
      .values({
        code: "CA_VERIFIED_ETHNIC_12",
        name: "Apparel > ₹1000 CA Confirmed",
        hsnCode: "6204",
        rateBps: 1200,
        pricingMode: "inclusive",
        isVerifiedByCa: true,
        isActive: true,
      })
      .returning();

    await request(app.getHttpServer())
      .patch("/api/v1/admin/settings")
      .set("Authorization", `Bearer ${superAdminMfaToken}`)
      .send({
        taxConfigured: true,
        gstin: "03AABCT1234F1Z5",
        defaultTaxClassId: taxClass!.id,
        shippingPolicyConfigured: true,
        shippingFeePaise: 15_000,
        freeShippingThresholdPaise: 1_500_000,
        allowPartialRefunds: true,
      })
      .expect(200);

    // Seed Saree & Custom Tailored product
    const [cat] = await dbService.db
      .select()
      .from(categories)
      .where(eq(categories.slug, "saree"))
      .limit(1);

    const [prod] = await dbService.db
      .insert(products)
      .values({
        slug: "banarasi-crimson-bridal-saree",
        skuBase: "THOL-SAR-4401",
        name: "Banarasi Crimson Bridal Saree",
        shortDescription: "Handwoven bridal organza and raw silk",
        description: "Pure silk drape.",
        mainCategoryId: cat!.id,
        sellingPricePaise: 1_800_000,
        taxClassId: taxClass!.id,
        returnEligible: true,
        codEligible: true,
        status: "active",
      })
      .returning();

    const [varM] = await dbService.db
      .insert(productVariants)
      .values({
        productId: prod!.id,
        sku: "THOL-SAR-4401-M",
        size: "M",
        colourName: "Crimson",
        colourHex: "#7A2331",
        status: "active",
      })
      .returning();
    variantMId = varM!.id;

    const [custProd] = await dbService.db
      .insert(products)
      .values({
        slug: "couture-made-to-measure-anarkali",
        skuBase: "THOL-ANA-4402",
        name: "Couture Custom Tailored Anarkali",
        shortDescription: "Tailored exclusively to measurements",
        description: "Bespoke velvet anarkali.",
        mainCategoryId: cat!.id,
        sellingPricePaise: 1_200_000,
        taxClassId: taxClass!.id,
        returnEligible: false,
        status: "active",
      })
      .returning();
    productCustomId = custProd!.id;

    const [custVar] = await dbService.db
      .insert(productVariants)
      .values({
        productId: productCustomId,
        sku: "THOL-ANA-4402-CT",
        size: "Custom Tailoring",
        colourName: "Emerald",
        isCustomTailoring: true,
        status: "active",
      })
      .returning();
    variantCustomId = custVar!.id;

    await dbService.db.insert(inventoryBalances).values([
      {
        productId: prod!.id,
        variantId: variantMId,
        onHandQty: 4,
        reservedQty: 0,
        verificationStatus: "verified",
        isTracked: true,
      },
      {
        productId: productCustomId,
        variantId: variantCustomId,
        onHandQty: 2,
        reservedQty: 0,
        verificationStatus: "verified",
        isTracked: true,
      },
    ]);

    // Customer A places & pays an online order
    await request(app.getHttpServer())
      .post("/api/v1/store/cart/items")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ variantId: variantMId, quantity: 1 })
      .expect(201);

    const addrRes = await request(app.getHttpServer())
      .post("/api/v1/addresses")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        label: "Home",
        recipientName: "Ananya Mehta",
        phone: "+91 98110 11223",
        email: "ananya.mehta@example.com",
        line1: "42 Mall Road",
        city: "Amritsar",
        state: "Punjab",
        pincode: "143001",
        isDefault: true,
      })
      .expect(201);

    const submitRes = await request(app.getHttpServer())
      .post("/api/v1/store/checkout/submit")
      .set("Authorization", `Bearer ${customerAToken}`)
      .set("Idempotency-Key", "p44-order-1")
      .send({
        addressId: addrRes.body.data.id,
        shippingMethod: "standard",
        paymentMethod: "upi",
      })
      .expect(201);

    placedOrderId = submitRes.body.data.order.id;
    placedOrderNumber = submitRes.body.data.order.orderNumber;
    placedOrderItemId = submitRes.body.data.order.items[0].id;

    // Simulate online payment capture
    await request(app.getHttpServer())
      .post("/api/v1/store/payments/sandbox/simulate")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        orderNumber: placedOrderNumber,
        paymentTransactionRef: submitRes.body.data.paymentTransactionRef,
        outcome: "capture",
      })
      .expect(201);
  }, 90_000);

  afterAll(async () => {
    if (workerApp) await workerApp.close().catch(() => undefined);
    if (app) await app.close().catch(() => undefined);
    if (redisProc) await redisProc.stop();
    if (resendServer) await resendServer.close();
    if (jwksServer) await jwksServer.close();
    if (pgCtx) await pgCtx.stop();
    process.env = originalEnv;
  });

  it("1. Enforces manual shipment permissions, HTTPS-only URLs, hides internal notes, and supports multi-parcel tracking", async () => {
    // No automatic shipment is created on order placement
    const beforeShipments = await request(app.getHttpServer())
      .get(`/api/v1/store/orders/${placedOrderId}/shipments`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(beforeShipments.body.data).toEqual([]);

    // Customer & Customer Support cannot create shipments
    await request(app.getHttpServer())
      .post(`/api/v1/admin/orders/${placedOrderId}/shipments`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        courierCompanyName: "BlueDart",
        trackingNumber: "BD001",
        trackingUrl: "https://www.bluedart.com/track/BD001",
        dispatchDate: new Date().toISOString(),
      })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/orders/${placedOrderId}/shipments`)
      .set("Authorization", `Bearer ${supportAgentToken}`)
      .send({
        courierCompanyName: "BlueDart",
        trackingNumber: "BD001",
        trackingUrl: "https://www.bluedart.com/track/BD001",
        dispatchDate: new Date().toISOString(),
      })
      .expect(403);

    // Reject insecure URL schemes (http://, javascript:, etc.)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/orders/${placedOrderId}/shipments`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        courierCompanyName: "BlueDart",
        trackingNumber: "BD001",
        trackingUrl: "http://insecure.example.com/BD001",
        dispatchDate: new Date().toISOString(),
      })
      .expect(400);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/orders/${placedOrderId}/shipments`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        courierCompanyName: "BlueDart",
        trackingNumber: "BD001",
        trackingUrl: "javascript:alert(1)",
        dispatchDate: new Date().toISOString(),
      })
      .expect(400);

    // Order Manager records Parcel #1 manually (without estimatedDeliveryDate)
    const createRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/orders/${placedOrderId}/shipments`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        courierCompanyName: "BlueDart Express",
        trackingNumber: "BD99001122",
        trackingUrl: "https://www.bluedart.com/track/BD99001122",
        dispatchDate: "2026-12-20T10:00:00.000Z",
        status: "shipped",
        customerNote: "Left Amritsar flagship showroom",
        internalNotes: "CONFIDENTIAL_STAFF_ONLY_PACKING_CODE_XYZ",
        notifyCustomer: true,
      })
      .expect(201);

    const shipment1Id = createRes.body.data.id as string;
    expect(createRes.body.data.courierCompanyName).toBe("BlueDart Express");
    expect(createRes.body.data.internalNotes).toBe(
      "CONFIDENTIAL_STAFF_ONLY_PACKING_CODE_XYZ",
    );

    // Update incorrect tracking number & add second parcel on same order
    const editRes = await request(app.getHttpServer())
      .patch(`/api/v1/admin/shipments/${shipment1Id}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        courierCompanyName: "Delhivery Couture Air",
        trackingNumber: "DLV776655",
        trackingUrl: "https://www.delhivery.com/track/package/DLV776655",
        estimatedDeliveryDate: "2026-12-24",
        notifyCustomer: true,
      })
      .expect(200);
    expect(editRes.body.data.trackingNumber).toBe("DLV776655");

    // Record Parcel #2 on the same order
    const createRes2 = await request(app.getHttpServer())
      .post(`/api/v1/admin/orders/${placedOrderId}/shipments`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        courierCompanyName: "DTDC Premium",
        trackingNumber: "DTDC123456",
        trackingUrl: "https://www.dtdc.in/track/DTDC123456",
        dispatchDate: "2026-12-20T12:00:00.000Z",
        status: "in_transit",
        notifyCustomer: false,
      })
      .expect(201);
    const shipment2Id = createRes2.body.data.id as string;

    // Customer tracking endpoint returns both parcels and strictly omits internalNotes
    const trackRes = await request(app.getHttpServer())
      .get(`/api/v1/store/orders/track/${placedOrderNumber}`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(trackRes.body.data.shipments).toHaveLength(2);
    expect(JSON.stringify(trackRes.body.data)).not.toContain(
      "CONFIDENTIAL_STAFF_ONLY_PACKING_CODE_XYZ",
    );

    // Customer B cannot read Customer A's shipments
    await request(app.getHttpServer())
      .get(`/api/v1/store/orders/${placedOrderId}/shipments`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .expect(404);

    // Advance Parcel #1 to delivered -> order must NOT complete while Parcel #2 is still in_transit
    const statusRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/shipments/${shipment1Id}/status`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        status: "delivered",
        location: "Amritsar",
        customerNote: "Signed by Ananya Mehta",
      })
      .expect(201);
    expect(statusRes.body.data.status).toBe("delivered");

    const midOrderTrack = await request(app.getHttpServer())
      .get(`/api/v1/store/orders/track/${placedOrderNumber}`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(midOrderTrack.body.data.orderStatus).not.toBe("completed");
    expect(midOrderTrack.body.data.shippingStatus).not.toBe("delivered");

    // Advance Parcel #2 to delivered -> now all parcels are delivered and the order completes
    await request(app.getHttpServer())
      .post(`/api/v1/admin/shipments/${shipment2Id}/status`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        status: "delivered",
        location: "Amritsar",
        customerNote: "Second parcel delivered",
        notifyCustomer: false,
      })
      .expect(201);

    const finalOrderTrack = await request(app.getHttpServer())
      .get(`/api/v1/store/orders/track/${placedOrderNumber}`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(finalOrderTrack.body.data.orderStatus).toBe("completed");
    expect(finalOrderTrack.body.data.shippingStatus).toBe("delivered");

    const histRows = await dbService.db
      .select()
      .from(shipmentHistory)
      .where(eq(shipmentHistory.shipmentId, shipment1Id));
    expect(histRows.length).toBeGreaterThanOrEqual(3);
  });

  it("2. Processes Resend outbox via live BullMQ worker with retries, idempotency, tracking CTAs, webhooks & consent isolation", async () => {
    // Poll briefly until BullMQ worker flushes queued shipment emails from Step 1
    const deadline = Date.now() + 8000;
    while (
      Date.now() < deadline &&
      !resendServer.sent.some((s) =>
        s.body.subject.includes("Order Shipped"),
      )
    ) {
      await new Promise((r) => setTimeout(r, 150));
    }

    const shippedEmail = resendServer.sent.find((s) =>
      s.body.subject.includes("Order Shipped"),
    );
    expect(shippedEmail).toBeDefined();
    expect(shippedEmail!.body.html).toContain("TRACK YOUR ORDER");
    expect(shippedEmail!.body.html).toContain(
      "https://www.bluedart.com/track/BD99001122",
    );
    expect(shippedEmail!.body.html).not.toContain(
      "CONFIDENTIAL_STAFF_ONLY_PACKING_CODE_XYZ",
    );
    // Parcel #1 was created without estimatedDeliveryDate -> must not fabricate ETA!
    expect(shippedEmail!.body.html).not.toContain("Estimated Delivery");

    // Duplicate email prevention via idempotencyKey
    const dupId1 = await notificationsService.recordEmailEventTx(
      dbService.db,
      {
        idempotencyKey: "dup-test-unique-key-1",
        templateKey: "order_packed",
        category: "transactional",
        recipientEmail: "ananya.mehta@example.com",
        recipientName: "Ananya Mehta",
        variables: { customerName: "Ananya Mehta", orderNumber: placedOrderNumber },
      },
    );
    const dupId2 = await notificationsService.recordEmailEventTx(
      dbService.db,
      {
        idempotencyKey: "dup-test-unique-key-1",
        templateKey: "order_packed",
        category: "transactional",
        recipientEmail: "ananya.mehta@example.com",
        recipientName: "Ananya Mehta",
        variables: { customerName: "Ananya Mehta", orderNumber: placedOrderNumber },
      },
    );
    expect(dupId1).toBeTruthy();
    expect(dupId2).toBeNull();

    // Marketing consent separation: Ananya placed an order, marketingEmailOptIn is still FALSE -> blocked!
    const mktId = await notificationsService.recordEmailEventTx(dbService.db, {
      idempotencyKey: "mkt-blocked-no-optin-1",
      templateKey: "welcome_registered",
      category: "marketing",
      recipientEmail: "ananya.mehta@example.com",
      recipientName: "Ananya Mehta",
      variables: { customerName: "Ananya Mehta" },
    });
    expect(mktId).toBeNull();
    const [suppressedMktRow] = await dbService.db
      .select()
      .from(emailEvents)
      .where(eq(emailEvents.idempotencyKey, "mkt-blocked-no-optin-1"))
      .limit(1);
    expect(suppressedMktRow?.status).toBe("suppressed");

    // Simulated Resend 500 failure on Customer B -> BullMQ retries automatically and succeeds on retry!
    resendServer.setFailCount(1);
    const retryEventId = await notificationsService.recordEmailEventTx(
      dbService.db,
      {
        idempotencyKey: "retry-bullmq-test-001",
        templateKey: "order_processing",
        category: "transactional",
        recipientEmail: "meera.kapoor@example.com",
        recipientName: "Meera Kapoor",
        variables: { customerName: "Meera Kapoor", orderNumber: placedOrderNumber },
      },
    );
    expect(retryEventId).toBeTruthy();
    await notificationsService.dispatchOutboxAfterCommit([retryEventId]);

    const retryDeadline = Date.now() + 8000;
    let finalRetryRow: typeof emailEvents.$inferSelect | undefined;
    while (Date.now() < retryDeadline) {
      const [row] = await dbService.db
        .select()
        .from(emailEvents)
        .where(eq(emailEvents.id, retryEventId!))
        .limit(1);
      finalRetryRow = row;
      if (row?.status === "sent") break;
      await new Promise((r) => setTimeout(r, 150));
    }
    expect(finalRetryRow?.status).toBe("sent");
    expect(finalRetryRow?.attemptCount).toBe(2);
    expect(finalRetryRow?.resendMessageId).toBeTruthy();

    // Resend Svix webhook validation: reject invalid signature, accept valid bounce for Customer B
    const bouncedWebhookBody = JSON.stringify({
      type: "email.bounced",
      data: {
        email_id: finalRetryRow!.resendMessageId,
      },
    });
    await request(app.getHttpServer())
      .post("/api/v1/webhooks/email/resend")
      .set("Content-Type", "application/json")
      .set("svix-id", "svix_bad_1")
      .set("svix-timestamp", String(Math.floor(Date.now() / 1000)))
      .set("svix-signature", "v1,forgedSignature==")
      .send(bouncedWebhookBody)
      .expect(401);

    const validHeaders = buildSvixHeaders(
      resendWebhookSecret,
      "svix_bounce_evt_1",
      bouncedWebhookBody,
    );
    const whRes = await request(app.getHttpServer())
      .post("/api/v1/webhooks/email/resend")
      .set("Content-Type", "application/json")
      .set(validHeaders)
      .send(bouncedWebhookBody)
      .expect(200);
    expect(whRes.body.data.status).toBe("processed");

    // Verify duplicate Svix event via /webhooks/resend alias returns ignored_duplicate
    const whDup = await request(app.getHttpServer())
      .post("/api/v1/webhooks/resend")
      .set("Content-Type", "application/json")
      .set(validHeaders)
      .send(bouncedWebhookBody)
      .expect(200);
    expect(whDup.body.data.status).toBe("ignored_duplicate");

    // Verify Customer B marked bounced & suppressed against future sends
    const [bouncedRow] = await dbService.db
      .select()
      .from(emailEvents)
      .where(eq(emailEvents.id, retryEventId!))
      .limit(1);
    expect(bouncedRow?.status).toBe("bounced");

    const postBounceSend = await notificationsService.recordEmailEventTx(
      dbService.db,
      {
        idempotencyKey: "post-bounce-suppressed-1",
        templateKey: "order_packed",
        category: "transactional",
        recipientEmail: "meera.kapoor@example.com",
        variables: { customerName: "Meera", orderNumber: placedOrderNumber },
      },
    );
    expect(postBounceSend).toBeNull();
  });

  it("3. Enforces customer support conversation ownership and hides internal_only staff notes from customers", async () => {
    const createConvRes = await request(app.getHttpServer())
      .post("/api/v1/store/support/conversations")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        subject: "Blouse measurement confirmation",
        orderNumber: placedOrderNumber,
        message: "Please confirm my dupatta scalloped border request.",
      })
      .expect(201);

    const convId = createConvRes.body.data.id as string;

    // Customer follows up
    await request(app.getHttpServer())
      .post(`/api/v1/store/support/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({ body: "Also adding sleeve length 11 inches." })
      .expect(201);

    // Staff adds internal_only note (NEVER visible to customer!) and customer_visible reply
    await request(app.getHttpServer())
      .post(`/api/v1/admin/support/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${supportAgentToken}`)
      .send({
        body: "INTERNAL_VIP_FLAG_DO_NOT_SHARE_WITH_BUYER",
        visibility: "internal_only",
        notifyCustomerByEmail: true,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/support/conversations/${convId}/messages`)
      .set("Authorization", `Bearer ${supportAgentToken}`)
      .send({
        body: "Confirmed! Your scalloped border and 11 inch sleeve note is updated.",
        visibility: "customer_visible",
        notifyCustomerByEmail: true,
      })
      .expect(201);

    // Admin view sees internal note
    const adminThread = await request(app.getHttpServer())
      .get(`/api/v1/admin/support/conversations/${convId}`)
      .set("Authorization", `Bearer ${supportAgentToken}`)
      .expect(200);
    expect(
      adminThread.body.data.messages.some(
        (m: { visibility: string }) => m.visibility === "internal_only",
      ),
    ).toBe(true);

    // Customer view strictly excludes internal_only note & customer B is blocked (404)
    const custThread = await request(app.getHttpServer())
      .get(`/api/v1/store/support/conversations/${convId}`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(JSON.stringify(custThread.body.data)).not.toContain(
      "INTERNAL_VIP_FLAG_DO_NOT_SHARE_WITH_BUYER",
    );
    expect(custThread.body.data.messages).toHaveLength(3);

    await request(app.getHttpServer())
      .get(`/api/v1/store/support/conversations/${convId}`)
      .set("Authorization", `Bearer ${customerBToken}`)
      .expect(404);

    // DB check constraint rejects sender_type='internal_note' with customer_visible
    await expect(
      dbService.db.insert(supportMessages).values({
        conversationId: convId,
        senderType: "internal_note",
        visibility: "customer_visible",
        senderName: "Attacker",
        body: "Should fail DB check",
      }),
    ).rejects.toThrow();
  });

  it("4. Enforces configurable return rules, manual reverse tracking, QC inspection gate before restock, and MFA refunds", async () => {
    // Blocked while returnPolicyConfigured=false (zero hardcoded return rules!)
    await request(app.getHttpServer())
      .post("/api/v1/store/returns")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        orderRef: placedOrderNumber,
        orderItemId: placedOrderItemId,
        requestType: "return",
        quantity: 1,
        reason: "Size adjustment needed",
        customerDescription: "Would prefer Size L drape.",
      })
      .expect(422);

    // Admin configures return window & reverse shipping deduction with aal2 MFA
    await request(app.getHttpServer())
      .patch("/api/v1/admin/settings")
      .set("Authorization", `Bearer ${superAdminMfaToken}`)
      .send({
        returnPolicyConfigured: true,
        defaultReturnWindowDays: 3,
        reverseShippingFeePaise: 25_000, // ₹250 reverse courier deduction
        exchangeEnabled: true,
        returnsRequireInspectionApproval: true,
      })
      .expect(200);

    // Customer submits return request
    const retCreate = await request(app.getHttpServer())
      .post("/api/v1/store/returns")
      .set("Authorization", `Bearer ${customerAToken}`)
      .send({
        orderRef: placedOrderNumber,
        orderItemId: placedOrderItemId,
        requestType: "return",
        quantity: 1,
        reason: "Size adjustment needed",
        customerDescription: "Prefer size L fit instead of M.",
      })
      .expect(201);

    const returnId = retCreate.body.data.id as string;
    expect(retCreate.body.data.stage).toBe("return_requested");
    expect(retCreate.body.data.reverseShippingFeePaise).toBe(25_000);

    // Advance stages: under_review -> approved -> reverse_shipment_recorded (reject http://!)
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/returns/${returnId}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ stage: "under_review" })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/returns/${returnId}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ stage: "approved", customerNote: "Return approved by atelier" })
      .expect(200);

    // Insecure http:// reverse tracking URL rejected
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/returns/${returnId}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        stage: "reverse_shipment_recorded",
        reverseCourierName: "BlueDart Reverse",
        reverseTrackingNumber: "RBD901",
        reverseTrackingUrl: "http://bad-reverse.example.com",
      })
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/returns/${returnId}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        stage: "reverse_shipment_recorded",
        reverseCourierName: "BlueDart Reverse",
        reverseTrackingNumber: "RBD901",
        reverseTrackingUrl: "https://www.bluedart.com/track/RBD901",
      })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/returns/${returnId}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ stage: "product_received" })
      .expect(200);

    // Pre-inspection restock is strictly BLOCKED (409)
    await request(app.getHttpServer())
      .post(`/api/v1/admin/returns/${returnId}/restock`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ note: "Premature restock attempt" })
      .expect(409);

    // Inspection pending -> inspection_approved
    await request(app.getHttpServer())
      .patch(`/api/v1/admin/returns/${returnId}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ stage: "inspection_pending" })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/admin/returns/${returnId}`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({
        stage: "inspection_approved",
        inspectionStatus: "passed_resale_ready",
        inspectionNotes: "CONFIDENTIAL_QC_INTERNAL_REMARK: clean tags intact",
      })
      .expect(200);

    // Customer return endpoint strips internal inspection notes
    const custRetView = await request(app.getHttpServer())
      .get(`/api/v1/store/returns/${returnId}`)
      .set("Authorization", `Bearer ${customerAToken}`)
      .expect(200);
    expect(JSON.stringify(custRetView.body.data)).not.toContain(
      "CONFIDENTIAL_QC_INTERNAL_REMARK",
    );

    // Now restock succeeds cleanly (+1 onHandQty & returnedQty)
    const [balBeforeRestock] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantMId))
      .limit(1);

    const restockRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/returns/${returnId}/restock`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .send({ note: "Passed atelier QC" })
      .expect(201);
    expect(restockRes.body.data.restocked).toBe(true);

    const [balAfterRestock] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantMId))
      .limit(1);
    expect(balAfterRestock?.onHandQty).toBe((balBeforeRestock?.onHandQty ?? 0) + 1);
    expect(balAfterRestock?.returnedQty).toBe(1);

    // Non-MFA user / missing returns:refund permission blocked from initiating return refund
    await request(app.getHttpServer())
      .post(`/api/v1/admin/returns/${returnId}/refund`)
      .set("Authorization", `Bearer ${orderManagerToken}`)
      .set("Idempotency-Key", "ret-refund-1")
      .send({ reason: "Unauthorized attempt" })
      .expect(403);

    // Super Admin (aal2) initiates refund -> deducts configured ₹250 reverse shipping fee cleanly!
    const refRes = await request(app.getHttpServer())
      .post(`/api/v1/admin/returns/${returnId}/refund`)
      .set("Authorization", `Bearer ${superAdminMfaToken}`)
      .set("Idempotency-Key", "ret-refund-1")
      .send({ reason: "Passed inspection refund less reverse fee" })
      .expect(201);

    expect(refRes.body.data.refund.amountPaise).toBe(1_775_000);
    expect(refRes.body.data.returnRequest.stage).toBe("closed");

    // Verify customer_visible support reply email also reached Resend mock
    const supEmail = resendServer.sent.find((s) =>
      s.body.subject.includes("Concierge Reply"),
    );
    expect(supEmail).toBeDefined();
    expect(supEmail!.body.html).not.toContain(
      "INTERNAL_VIP_FLAG_DO_NOT_SHARE_WITH_BUYER",
    );
  }, 60_000);
});
