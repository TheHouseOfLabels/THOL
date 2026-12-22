import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import type { BackendEnv } from "../../config/env.schema";

export const EMAIL_QUEUE_NAME = "notifications-email";

export interface EmailDispatchJobPayload {
  emailEventId: string;
}

@Injectable()
export class NotificationsQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(NotificationsQueueService.name);
  private connection: IORedis | null = null;
  private workerConnection: IORedis | null = null;
  private queue: Queue<EmailDispatchJobPayload> | null = null;
  private worker: Worker<EmailDispatchJobPayload> | null = null;
  private queueEnabled = false;

  constructor(private readonly configService: ConfigService<BackendEnv, true>) {
    const enabled = this.configService.get("REDIS_ENABLED", { infer: true });
    const redisUrl = this.configService.get("REDIS_URL", { infer: true });

    if (enabled && redisUrl) {
      this.connection = new IORedis(redisUrl, {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
        enableOfflineQueue: false,
        connectTimeout: 2000,
      });
      this.connection.on("error", (err) => {
        this.logger.warn(`Redis notifications connection error: ${err.message}`);
      });

      this.queue = new Queue<EmailDispatchJobPayload>(EMAIL_QUEUE_NAME, {
        connection: this.connection,
      });
      this.queue.on("error", (err) => {
        this.logger.warn(`Email queue error: ${err.message}`);
      });
      this.queueEnabled = true;
    }
  }

  isQueueActive(): boolean {
    return this.queueEnabled && this.queue !== null;
  }

  async enqueueEmailEvent(
    emailEventId: string,
    options?: { attempt?: number; delayMs?: number; forceJobSuffix?: string },
  ): Promise<boolean> {
    if (!this.queueEnabled || !this.queue || !this.connection) {
      return false;
    }

    if (this.connection.status !== "ready") {
      return false;
    }

    try {
      const suffix = options?.forceJobSuffix
        ? `-${options.forceJobSuffix}`
        : options?.attempt
          ? `-a${options.attempt}`
          : "";
      await Promise.race([
        this.queue.add(
          "send-transactional-email",
          { emailEventId },
          {
            jobId: `email-${emailEventId}${suffix}`,
            delay: options?.delayMs ?? 0,
            attempts: 4,
            backoff: {
              type: "exponential",
              delay:
                this.configService.get("NODE_ENV", { infer: true }) === "test"
                  ? 100
                  : 30_000,
            },
            removeOnComplete: 250,
            removeOnFail: 500,
          },
        ),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Email queue enqueue timeout")), 1500),
        ),
      ]);
      return true;
    } catch (err) {
      this.logger.warn(
        `Unable to enqueue email event ${emailEventId}; outbox DB row remains pending for fallback sweep: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  async registerWorkerProcessor(
    handler: (job: Job<EmailDispatchJobPayload>) => Promise<void>,
  ): Promise<void> {
    if (!this.queueEnabled || !this.connection) return;
    const redisUrl = this.configService.get("REDIS_URL", { infer: true });
    if (!redisUrl) return;

    this.workerConnection = new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    this.workerConnection.on("error", (err) => {
      this.logger.warn(`Redis email worker error: ${err.message}`);
    });

    this.worker = new Worker<EmailDispatchJobPayload>(
      EMAIL_QUEUE_NAME,
      handler,
      {
        connection: this.workerConnection,
        concurrency: 5,
      },
    );
    this.worker.on("error", (err) => {
      this.logger.warn(`Email BullMQ worker error: ${err.message}`);
    });
    this.worker.on("failed", (job, err) => {
      this.logger.warn(
        `Email job ${job?.id ?? "unknown"} failed attempt: ${err.message}`,
      );
    });
    await this.worker.waitUntilReady().catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await Promise.race([
        this.worker.close(true).catch(() => undefined),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
      this.worker = null;
    }
    if (this.queue) {
      await Promise.race([
        this.queue.close().catch(() => undefined),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
      this.queue = null;
    }
    if (this.workerConnection) {
      this.workerConnection.disconnect();
      this.workerConnection = null;
    }
    if (this.connection) {
      this.connection.disconnect();
      this.connection = null;
    }
  }
}

