import "dotenv/config";
import "reflect-metadata";
import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { LoggerModule, Logger } from "nestjs-pino";
import { type BackendEnv, validateBackendEnv } from "./config/env.schema";
import { DatabaseModule } from "./database/database.module";
import { DatabaseService } from "./database/database.service";
import { AuditModule } from "./modules/audit/audit.module";
import { AuthModule } from "./modules/auth/auth.module";
import { CmsModule } from "./modules/cms/cms.module";
import { CmsService } from "./modules/cms/cms.service";
import { CrmModule } from "./modules/crm/crm.module";
import { InventoryModule } from "./modules/inventory/inventory.module";
import { InventoryQueueService } from "./modules/inventory/inventory-queue.service";
import { InventoryReservationService } from "./modules/inventory/inventory-reservation.service";
import { MarketingModule } from "./modules/marketing/marketing.module";
import { MarketingService } from "./modules/marketing/marketing.service";
import { MarketsModule } from "./modules/markets/markets.module";
import { MediaModule } from "./modules/media/media.module";
import { MediaQueueService } from "./modules/media/media-queue.service";
import { MediaService } from "./modules/media/media.service";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { NotificationsQueueService } from "./modules/notifications/notifications-queue.service";
import { NotificationsService } from "./modules/notifications/notifications.service";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateBackendEnv,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<BackendEnv, true>) => ({
        pinoHttp: {
          level: config.get("LOG_LEVEL", { infer: true }),
        },
      }),
    }),
    DatabaseModule,
    AuditModule,
    AuthModule,
    MarketsModule,
    NotificationsModule,
    MediaModule,
    InventoryModule,
    CmsModule,
    CrmModule,
    MarketingModule,
  ],
})
export class WorkerAppModule {}

/**
 * Isolated background worker entrypoint hosting BullMQ queues and authoritative DB reservation expiry sweeps.
 */
async function bootstrapWorker(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerAppModule, {
    bufferLogs: true,
  });
  const logger = app.get(Logger);
  app.useLogger(logger);

  const config = app.get<ConfigService<BackendEnv, true>>(ConfigService);
  const db = app.get(DatabaseService);
  await db.ping();
  const mediaQueue = app.get(MediaQueueService);
  const mediaService = app.get(MediaService);
  if (mediaQueue.isQueueActive()) {
    mediaQueue.registerWorkerProcessor(async (job) => {
      const outcome = await mediaService.verifyAndCleanupMediaJob(
        job.data.mediaId,
      );
      logger.log(
        `Processed media job ${job.id} (${job.data.mediaId}) -> ${outcome.status}: ${outcome.detail}`,
      );
    });
  }

  const inventoryQueue = app.get(InventoryQueueService);
  const reservationService = app.get(InventoryReservationService);
  const notificationsQueue = app.get(NotificationsQueueService);
  const notificationsService = app.get(NotificationsService);
  const cmsService = app.get(CmsService);
  const marketingService = app.get(MarketingService);
  const sweepIntervalMs = config.get("RESERVATION_SWEEP_INTERVAL_MS", {
    infer: true,
  });
  const emailSweepIntervalMs = config.get("EMAIL_OUTBOX_SWEEP_INTERVAL_MS", {
    infer: true,
  });

  if (notificationsQueue.isQueueActive()) {
    await notificationsQueue.registerWorkerProcessor(async (job) => {
      const delivered = await notificationsService.deliverOutboxEvent(
        job.data.emailEventId,
        { throwOnTransientFailure: true },
      );
      logger.log(
        `Processed email outbox job ${job.id} (${delivered.templateKey} -> ${delivered.status})`,
      );
    });
  }

  if (inventoryQueue.isQueueActive()) {
    await inventoryQueue.registerWorkerProcessor(async (job) => {
      if (job.data.mode === "expire-single") {
        const res = await reservationService.expireReservationById(
          job.data.reservationId,
        );
        logger.log(
          `Processed delayed reservation expiry ${job.data.reservationId}: ${res.status}`,
        );
      } else {
        const sweep = await reservationService.sweepExpiredReservations();
        if (sweep.expiredCount > 0) {
          logger.log(
            `BullMQ sweep expired ${sweep.expiredCount} reservations (${sweep.releasedUnits} units)`,
          );
        }
      }
    }, sweepIntervalMs);
  }

  const activeSweeps = new Set<Promise<void>>();
  let reservationSweepRunning = false;
  let emailSweepRunning = false;
  let scheduledOpsSweepRunning = false;
  let isShuttingDown = false;

  const trackSweep = (fn: () => Promise<void>) => {
    const task = fn().finally(() => {
      activeSweeps.delete(task);
    });
    activeSweeps.add(task);
  };

  // Recurring PostgreSQL sweep runs even when Redis is disabled or temporarily unreachable
  const fallbackSweepTimer = setInterval(() => {
    if (isShuttingDown || reservationSweepRunning) return;
    reservationSweepRunning = true;
    trackSweep(async () => {
      try {
        const res = await reservationService.sweepExpiredReservations();
        if (res.expiredCount > 0) {
          logger.log(
            `DB fallback sweep expired ${res.expiredCount} reservations (${res.releasedUnits} units)`,
          );
        }
      } catch (err) {
        logger.error(
          `DB reservation expiry sweep error: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        reservationSweepRunning = false;
      }
    });
  }, sweepIntervalMs);
  fallbackSweepTimer.unref();

  // Recurring PostgreSQL email outbox sweep recovers failed/pending emails even when Redis restarts
  const emailFallbackSweepTimer = setInterval(() => {
    if (isShuttingDown || emailSweepRunning) return;
    emailSweepRunning = true;
    trackSweep(async () => {
      try {
        const res = await notificationsService.sweepPendingEmailOutbox();
        if (res.processed > 0) {
          logger.log(`DB email outbox sweep processed ${res.processed} event(s)`);
        }
      } catch (err) {
        logger.error(
          `DB email outbox sweep error: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        emailSweepRunning = false;
      }
    });
  }, emailSweepIntervalMs);
  emailFallbackSweepTimer.unref();

  // Recurring sweep for scheduled CMS pages & gated marketing campaigns
  const scheduledOpsTimer = setInterval(() => {
    if (isShuttingDown || scheduledOpsSweepRunning) return;
    scheduledOpsSweepRunning = true;
    trackSweep(async () => {
      try {
        const cmsRes = await cmsService.sweepScheduledPublications();
        if (cmsRes.publishedCount > 0) {
          logger.log(`Published ${cmsRes.publishedCount} scheduled CMS page(s)`);
        }
      } catch (err) {
        logger.error(
          `Scheduled CMS sweep error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      try {
        const mediaSweep = await mediaService.sweepOrphanedPendingMedia();
        if (mediaSweep.cleanedCount > 0) {
          logger.log(
            `Cleaned ${mediaSweep.cleanedCount} orphaned pending media upload(s)`,
          );
        }
      } catch (err) {
        logger.error(
          `Orphaned media sweep error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      try {
        const count = await marketingService.sweepScheduledCampaigns();
        if (count > 0) {
          logger.log(`Triggered ${count} scheduled marketing campaign(s)`);
        }
      } catch (err) {
        logger.error(
          `Scheduled campaign sweep error: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        scheduledOpsSweepRunning = false;
      }
    });
  }, Math.max(sweepIntervalMs, 30_000));
  scheduledOpsTimer.unref();

  logger.log(
    `THOL Worker initialized cleanly (PostgreSQL connected; media=${mediaQueue.isQueueActive() ? "bullmq" : "inline"}; inventory-expiry=${inventoryQueue.isQueueActive() ? "bullmq+db-sweep" : "db-sweep"}; email=${notificationsQueue.isQueueActive() ? "bullmq+outbox-sweep" : "outbox-sweep"}; cms+campaigns-sweep=active).`,
  );

  let shutdownPromise: Promise<void> | null = null;
  const shutdown = (): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    isShuttingDown = true;
    shutdownPromise = (async () => {
      clearInterval(fallbackSweepTimer);
      clearInterval(emailFallbackSweepTimer);
      clearInterval(scheduledOpsTimer);
      logger.log("Shutting down THOL Worker...");
      try {
        if (activeSweeps.size > 0) {
          let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
          await Promise.race([
            Promise.allSettled([...activeSweeps]),
            new Promise<void>((resolve) => {
              timeoutHandle = setTimeout(resolve, 10_000);
              timeoutHandle.unref?.();
            }),
          ]);
          if (timeoutHandle) clearTimeout(timeoutHandle);
        }
        await app.close();
        process.exit(0);
      } catch (err) {
        logger.error(
          `THOL Worker shutdown error: ${err instanceof Error ? err.message : String(err)}`,
        );
        process.exit(1);
      }
    })();
    return shutdownPromise;
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

if (require.main === module) {
  bootstrapWorker().catch((err) => {
    console.error("THOL Worker bootstrap failed:", err);
    process.exit(1);
  });
}
