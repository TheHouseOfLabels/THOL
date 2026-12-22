import "reflect-metadata";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { INestApplicationContext } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { and, eq, sql } from "drizzle-orm";
import IORedis from "ioredis";
import { InventoryQueueService } from "../src/modules/inventory/inventory-queue.service";
import { InventoryReservationService } from "../src/modules/inventory/inventory-reservation.service";
import { DatabaseService } from "../src/database/database.service";
import { runSqlMigrations } from "../src/database/migrate";
import { seedFoundationDatabase } from "../src/database/seed";
import {
  categories,
  inventoryBalances,
  inventoryMovements,
  products,
  productVariants,
  stockReservations,
} from "../src/database/schema";
import {
  type EphemeralPostgresContext,
  type LocalJwksServer,
  startEphemeralPostgres,
  startLocalJwksServer,
} from "./helpers/pg-test-harness";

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
    throw new Error("redis-server binary not found for live BullMQ test");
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
        // retry until ready
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    if (!connected) {
      throw new Error(`Timed out waiting for Redis on ${redisUrl}`);
    }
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

describe("Live Redis + BullMQ Delayed Expiry & DB Fallback Recovery E2E", () => {
  let pgCtx: EphemeralPostgresContext;
  let jwksServer: LocalJwksServer;
  let redisProc: { redisUrl: string; stop: () => Promise<void> };
  let workerApp: INestApplicationContext | null = null;
  let fallbackApp: INestApplicationContext | null = null;
  let dbService: DatabaseService;
  let reservationService: InventoryReservationService;
  let queueService: InventoryQueueService;
  let originalEnv: NodeJS.ProcessEnv;

  let productId: string;
  let variantId: string;
  const redisPort = 6400 + (process.pid % 400);

  beforeAll(async () => {
    originalEnv = { ...process.env };
    pgCtx = await startEphemeralPostgres();
    jwksServer = await startLocalJwksServer();
    redisProc = await startLocalRedisProcess(redisPort);

    process.env.NODE_ENV = "test";
    process.env.LOG_LEVEL = "silent";
    process.env.DATABASE_URL = pgCtx.databaseUrl;
    process.env.DIRECT_DATABASE_URL = pgCtx.databaseUrl;
    process.env.REDIS_ENABLED = "true";
    process.env.REDIS_URL = redisProc.redisUrl;
    process.env.RESERVATION_SWEEP_INTERVAL_MS = "10000";
    process.env.SUPABASE_URL = jwksServer.issuer.replace(/\/auth\/v1$/, "");
    process.env.SUPABASE_JWKS_URL = jwksServer.jwksUrl;
    process.env.SUPABASE_JWT_ISSUER = jwksServer.issuer;
    process.env.SUPABASE_JWT_AUDIENCE = jwksServer.audience;
    process.env.MFA_ENFORCEMENT_MODE = "strict";

    await runSqlMigrations(pgCtx.databaseUrl);
    await seedFoundationDatabase(pgCtx.databaseUrl);

    const { WorkerAppModule } = await import("../src/main.worker");
    const moduleFixture = await Test.createTestingModule({
      imports: [WorkerAppModule],
    }).compile();

    workerApp = await moduleFixture.init();
    dbService = workerApp.get(DatabaseService);
    reservationService = workerApp.get(InventoryReservationService);
    queueService = workerApp.get(InventoryQueueService);

    expect(queueService.isQueueActive()).toBe(true);

    await queueService.registerWorkerProcessor(async (job) => {
      if (job.data.mode === "expire-single") {
        await reservationService.expireReservationById(job.data.reservationId);
      } else {
        await reservationService.sweepExpiredReservations();
      }
    }, 10_000);

    const [cat] = await dbService.db.select().from(categories).limit(1);
    const [prod] = await dbService.db
      .insert(products)
      .values({
        slug: "redis-test-anarkali",
        skuBase: "THOL-REDIS-01",
        name: "Redis Verification Anarkali",
        description: "Test garment for live Redis expiry verification.",
        mainCategoryId: cat!.id,
        status: "active",
        sellingPricePaise: 1_200_000,
      })
      .returning();
    productId = prod!.id;

    const [variant] = await dbService.db
      .insert(productVariants)
      .values({
        productId,
        sku: "THOL-REDIS-01-S",
        size: "S",
        colourName: "Ivory",
        status: "active",
      })
      .returning();
    variantId = variant!.id;

    await dbService.db.insert(inventoryBalances).values({
      variantId,
      productId,
      onHandQty: 3,
      reservedQty: 0,
      verificationStatus: "verified",
      isTracked: true,
      verifiedAt: new Date(),
    });
  }, 60_000);

  afterAll(async () => {
    await fallbackApp?.close();
    await workerApp?.close();
    await redisProc?.stop();
    await jwksServer?.close();
    await pgCtx?.stop();
    process.env = originalEnv;
  });

  it("executes live BullMQ delayed expiry, resists duplicate execution, and recovers via DB sweep after Redis shutdown", async () => {
    const created = await reservationService.createReservations({
      items: [{ variantId, quantity: 2 }],
      checkoutReference: "THOL-REDIS-TEST-1",
      idempotencyKey: "redis-live-expiry-1",
      ttlSecondsOverride: 2,
    });

    const reservationId = created.reservations[0]!.id;

    const [balDuringHold] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantId));
    expect(balDuringHold!.reservedQty).toBe(2);

    let expiredStatus = "active";
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const [row] = await dbService.db
        .select()
        .from(stockReservations)
        .where(eq(stockReservations.id, reservationId));
      expiredStatus = row?.status ?? "active";
      if (expiredStatus === "expired") break;
      await new Promise((r) => setTimeout(r, 250));
    }
    expect(expiredStatus).toBe("expired");

    const [balAfterBullmq] = await dbService.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantId));
    expect(balAfterBullmq!.onHandQty).toBe(3);
    expect(balAfterBullmq!.reservedQty).toBe(0);

    // Duplicate delivery of expiry handler must NOT double-release or create extra ledger movements
    const replay = await reservationService.expireReservationById(reservationId);
    expect(replay).toEqual({ expired: false, status: "expired" });

    const [expMovCount] = await dbService.db
      .select({ count: sql<number>`count(*)::int` })
      .from(inventoryMovements)
      .where(
        and(
          eq(inventoryMovements.referenceId, reservationId),
          eq(inventoryMovements.movementType, "reservation_release"),
        ),
      );
    expect(expMovCount!.count).toBe(1);

    // Simulate Redis outage / worker interruption while DB fallback sweep recovers expired holds
    await workerApp!.close();
    workerApp = null;
    await redisProc.stop();

    process.env.REDIS_ENABLED = "false";
    delete process.env.REDIS_URL;
    const { WorkerAppModule } = await import("../src/main.worker");
    const fallbackModule = await Test.createTestingModule({
      imports: [WorkerAppModule],
    }).compile();
    fallbackApp = await fallbackModule.init();
    const fallbackDb = fallbackApp.get(DatabaseService);
    const fallbackReservationService = fallbackApp.get(
      InventoryReservationService,
    );

    const holdOutage = await fallbackReservationService.createReservations({
      items: [{ variantId, quantity: 1 }],
      checkoutReference: "THOL-REDIS-OUTAGE-1",
      idempotencyKey: "redis-outage-res-1",
      ttlSecondsOverride: 60,
    });
    const outageResId = holdOutage.reservations[0]!.id;

    await fallbackDb.db
      .update(stockReservations)
      .set({ expiresAt: new Date(Date.now() - 5000) })
      .where(eq(stockReservations.id, outageResId));

    const sweepRes = await fallbackReservationService.sweepExpiredReservations();
    expect(sweepRes.expiredCount).toBeGreaterThanOrEqual(1);
    expect(sweepRes.releasedUnits).toBeGreaterThanOrEqual(1);

    const [outageRow] = await fallbackDb.db
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.id, outageResId));
    expect(outageRow!.status).toBe("expired");

    const [finalBal] = await fallbackDb.db
      .select()
      .from(inventoryBalances)
      .where(eq(inventoryBalances.variantId, variantId));
    expect(finalBal!.reservedQty).toBe(0);
    expect(finalBal!.onHandQty).toBe(3);
  }, 45_000);
});
