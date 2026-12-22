import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Queue, type Job, Worker } from "bullmq";
import IORedis from "ioredis";
import type { BackendEnv } from "../../config/env.schema";

export interface MediaDerivativeJobData {
  mediaId: string;
  productId: string;
  storagePath: string;
  mimeType: string;
}

export const MEDIA_PROCESSING_QUEUE = "media-processing";

@Injectable()
export class MediaQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(MediaQueueService.name);
  private connection: IORedis | null = null;
  private workerConnection: IORedis | null = null;
  private queue: Queue<MediaDerivativeJobData> | null = null;
  private worker: Worker<MediaDerivativeJobData> | null = null;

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
        this.logger.warn(`Redis media connection warning: ${err.message}`);
      });
      this.queue = new Queue<MediaDerivativeJobData>(MEDIA_PROCESSING_QUEUE, {
        connection: this.connection as never,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: "exponential", delay: 2000 },
          removeOnComplete: 100,
          removeOnFail: 200,
        },
      });
      this.queue.on("error", (err) => {
        this.logger.warn(`BullMQ media queue warning: ${err.message}`);
      });
    }
  }

  isQueueActive(): boolean {
    return this.queue !== null;
  }

  async enqueueMediaProcessing(data: MediaDerivativeJobData): Promise<string | null> {
    if (!this.queue) {
      return null;
    }
    const job = await this.queue.add("process-product-media", data, {
      jobId: `media-${data.mediaId}`,
    });
    return job.id ?? null;
  }

  registerWorkerProcessor(
    handler: (job: Job<MediaDerivativeJobData>) => Promise<void>,
  ): void {
    if (!this.connection || this.worker) {
      return;
    }
    this.workerConnection = new IORedis(
      this.configService.get("REDIS_URL", { infer: true })!,
      {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      },
    );
    this.workerConnection.on("error", (err) => {
      this.logger.warn(`Redis media worker warning: ${err.message}`);
    });
    this.worker = new Worker<MediaDerivativeJobData>(
      MEDIA_PROCESSING_QUEUE,
      handler,
      {
        connection: this.workerConnection as never,
        concurrency: 2,
      },
    );
    this.worker.on("error", (err) => {
      this.logger.warn(`BullMQ media worker error: ${err.message}`);
    });
    this.worker.on("failed", (job, err) => {
      this.logger.error(
        `BullMQ media job failed id=${job?.id ?? "unknown"}: ${err.message}`,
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

