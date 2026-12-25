import {
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { createHash, timingSafeEqual } from "node:crypto";
import { lte } from "drizzle-orm";
import { Public } from "../../common/decorators/public.decorator";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService } from "../../database/database.service";
import { idempotencyRecords } from "../../database/schema";
import { CmsService } from "../cms/cms.service";
import { InventoryReservationService } from "../inventory/inventory-reservation.service";
import { MarketingService } from "../marketing/marketing.service";
import { MediaService } from "../media/media.service";
import { NotificationsService } from "../notifications/notifications.service";

function constantTimeMatches(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

/**
 * Secret-authenticated HTTP sweep trigger for single-instance free-tier deployments
 * (e.g. Render Free + external 10-minute cron-job.org ping) where no dedicated
 * BullMQ worker container or Redis service is running.
 */
@ApiTags("Internal")
@SkipThrottle()
@Controller("internal")
export class InternalSweepsController {
  private readonly logger = new Logger(InternalSweepsController.name);
  private sweepInFlight = false;

  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly dbService: DatabaseService,
    private readonly reservationService: InventoryReservationService,
    private readonly notificationsService: NotificationsService,
    private readonly cmsService: CmsService,
    private readonly mediaService: MediaService,
    private readonly marketingService: MarketingService,
  ) {}

  @Public()
  @Post("sweeps")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Run PostgreSQL maintenance sweeps (expired reservations, email outbox retries, scheduled CMS/campaigns, orphan media) via x-cron-secret",
  })
  async runSweeps(
    @Headers("x-cron-secret") cronSecretHeader?: string,
    @Headers("authorization") authorizationHeader?: string,
  ) {
    const expectedSecret = this.configService.get("CRON_SWEEP_SECRET", {
      infer: true,
    });
    if (!expectedSecret) {
      throw new ServiceUnavailableException({
        code: "CRON_SWEEP_DISABLED",
        message: "CRON_SWEEP_SECRET is not configured on this server",
      });
    }

    const bearerSecret = authorizationHeader?.startsWith("Bearer ")
      ? authorizationHeader.slice("Bearer ".length).trim()
      : undefined;
    const providedSecret = (cronSecretHeader ?? bearerSecret ?? "").trim();

    if (!providedSecret || !constantTimeMatches(providedSecret, expectedSecret)) {
      throw new UnauthorizedException({
        code: "INVALID_CRON_SECRET",
        message: "Invalid or missing cron sweep secret",
      });
    }

    if (this.sweepInFlight) {
      return {
        status: "skipped_already_running",
        timestamp: new Date().toISOString(),
      };
    }

    this.sweepInFlight = true;
    const startedAt = Date.now();

    const results: Record<string, unknown> = {};
    let hadError = false;

    const runStep = async (key: string, fn: () => Promise<unknown>) => {
      try {
        results[key] = { ok: true, data: await fn() };
      } catch (err) {
        hadError = true;
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.error(`Cron sweep step '${key}' failed: ${msg}`);
        results[key] = { ok: false, error: "step_failed" };
      }
    };

    try {
      await runStep("databasePing", async () => {
        await this.dbService.ping();
        return { up: true };
      });
      await runStep("reservations", () =>
        this.reservationService.sweepExpiredReservations(),
      );
      await runStep("emailOutbox", () =>
        this.notificationsService.sweepPendingEmailOutbox(),
      );
      await runStep("cmsScheduled", () =>
        this.cmsService.sweepScheduledPublications(),
      );
      await runStep("orphanedMedia", () =>
        this.mediaService.sweepOrphanedPendingMedia(),
      );
      await runStep("marketingCampaigns", async () => ({
        triggeredCount: await this.marketingService.sweepScheduledCampaigns(),
      }));
      await runStep("expiredIdempotencyRecords", async () => {
        const deleted = await this.dbService.db
          .delete(idempotencyRecords)
          .where(lte(idempotencyRecords.expiresAt, new Date()))
          .returning({ id: idempotencyRecords.id });
        return { deletedCount: deleted.length };
      });
    } finally {
      this.sweepInFlight = false;
    }

    return {
      status: hadError ? "partial_error" : "ok",
      durationMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
      steps: results,
    };
  }
}

