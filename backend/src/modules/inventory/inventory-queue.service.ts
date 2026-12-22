import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue, type Job, Worker } from "bullmq";
import IORedis from "ioredis";
import type { BackendEnv } from "../../config/env.schema";

export type InventoryJobData =
  | {
      mode: "expire-single";
      reservationId: string;
    }
  | {
      mode: "sweep";
    };

export const INVENTORY_RESERVATIONS_QUEUE = "inventory-reservations";

@Injectable()
export class InventoryQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(InventoryQueueService.name);
  private connection: IORedis | null = null;
  private workerConnection: IORedis | null = null;
  private queue: Queue<InventoryJobData> | null = null;
  private worker: Worker<InventoryJobData> | null = null;

  constructor(private readonly configService: ConfigService<BackendEnv, true>) {
    const redisEnabled = this.configService.get("REDIS_ENABLED", { infer: true });
    const redisUrl = this.configService.get("REDIS_URL", { infer: true });

    if (redisEnabled && redisUrl) {
      this.connection = new IORedis(redisUrl, {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
        enableOfflineQueue: false,
        connectTimeout: 2000,
      });
      this.connection.on("error", (err) => {
        this.logger.warn(`Redis connection warning: ${err.message}`);
      });
      this.queue = new Queue<InventoryJobData>(INVENTORY_RESERVATIONS_QUEUE, {
        connection: this.connection as never,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: "exponential", delay: 2000 },
          removeOnComplete: 200,
          removeOnFail: 500,
        },
      });
      this.queue.on("error", (err) => {
        this.logger.warn(`BullMQ queue warning: ${err.message}`);
      });
    }
  }

  isQueueActive(): boolean {
    return this.queue !== null;
  }

  async enqueueReservationExpiry(
    reservationId: string,
    delayMs: number,
  ): Promise<string | null> {
    if (!this.queue) {
      return null;
    }
    try {
      const enqueuePromise = this.queue.add(
        "expire-reservation",
        { mode: "expire-single", reservationId },
        {
          delay: Math.max(0, delayMs),
          jobId: `expire-${reservationId}`,
        },
      );
      const timeoutPromise = new Promise<null>((_, reject) =>
        setTimeout(() => reject(new Error("Redis enqueue timed out")), 1500),
      );
      const job = await Promise.race([enqueuePromise, timeoutPromise]);
      return job ? (job.id ?? null) : null;
    } catch (err) {
      this.logger.warn(
        `Failed to enqueue delayed expiry job for ${reservationId} (DB expiry sweep remains authoritative): ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return null;
    }
  }

  async registerWorkerProcessor(
    handler: (job: Job<InventoryJobData>) => Promise<void>,
    sweepIntervalMs = 60_000,
  ): Promise<void> {
    if (!this.connection || this.worker || !this.queue) {
      return;
    }
    await this.queue.upsertJobScheduler(
      "reservation-expiry-sweep",
      { every: Math.max(5_000, sweepIntervalMs) },
      {
        name: "sweep-expired-reservations",
        data: { mode: "sweep" },
      },
    );

    this.workerConnection = new IORedis(
      this.configService.get("REDIS_URL", { infer: true })!,
      {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    );
    this.workerConnection.on("error", (err) => {
      this.logger.warn(`Redis worker connection warning: ${err.message}`);
    });
    this.worker = new Worker<InventoryJobData>(
      INVENTORY_RESERVATIONS_QUEUE,
      handler,
      {
        connection: this.workerConnection as never,
        concurrency: 4,
      },
    );
    this.worker.on("error", (err) => {
      this.logger.warn(`BullMQ inventory worker warning: ${err.message}`);
    });
    this.worker.on("failed", (job, err) => {
      this.logger.error(
        `BullMQ inventory job failed id=${job?.id ?? "unknown"}: ${err.message}`,
      );
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close(true).catch(() => undefined);
      this.worker = null;
    }
    if (this.workerConnection) {
      const wc = this.workerConnection;
      this.workerConnection = null;
      wc.disconnect();
    }
    if (this.queue) {
      await this.queue.close().catch(() => undefined);
      this.queue = null;
    }
    if (this.connection) {
      const conn = this.connection;
      this.connection = null;
      conn.disconnect();
    }
  }
}

