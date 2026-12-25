import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import {
  type AdminEmailEventsQueryInput,
  AdminEmailEventsQuerySchema,
  type AuthenticatedActorDto,
} from "@thol/contracts";
import type { Request } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { Public } from "../../common/decorators/public.decorator";
import {
  RequirePermission,
  StaffOnly,
} from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { NotificationsService } from "./notifications.service";

@ApiTags("Admin Notifications")
@ApiBearerAuth()
@Controller("admin/notifications")
export class AdminNotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get("policy")
  @RequirePermission("orders", "view")
  @ApiOperation({ summary: "Inspect configured Resend email channel status (no SMS/WhatsApp)" })
  getChannelPolicy() {
    return this.notificationsService.getChannelPolicy();
  }

  @Get("counts")
  @StaffOnly()
  @ApiOperation({ summary: "Return permission-gated admin notification badge counts in a single SQL query" })
  getCounts(@CurrentActor() actor: AuthenticatedActorDto) {
    return this.notificationsService.getAdminNotificationCounts(actor);
  }

  @Get("emails")
  @RequirePermission("orders", "view")
  @ApiOperation({ summary: "List transactional email outbox events and Resend delivery statuses" })
  listEmailEvents(
    @Query(new ZodValidationPipe(AdminEmailEventsQuerySchema))
    query: AdminEmailEventsQueryInput,
  ) {
    return this.notificationsService.listAdminEmailEvents(query);
  }

  @Get("email-events")
  @RequirePermission("orders", "view")
  @ApiOperation({ summary: "List transactional email outbox events (filterable by status, page, and limit)" })
  listEmailEventsAlias(
    @Query(new ZodValidationPipe(AdminEmailEventsQuerySchema))
    query: AdminEmailEventsQueryInput,
  ) {
    return this.notificationsService.listAdminEmailEvents(query);
  }

  @Post("emails/:emailId/retry")
  @RequirePermission("orders", "edit")
  @ApiOperation({ summary: "Retry a failed or pending email outbox event" })
  retryEmailEvent(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("emailId", new ParseUUIDPipe()) emailId: string,
  ) {
    return this.notificationsService.retryAdminEmailEvent(actor, emailId);
  }
}

@ApiTags("Email Webhooks")
@SkipThrottle()
@Controller("webhooks/email")
export class ResendWebhooksController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Post("resend")
  @Public()
  @HttpCode(200)
  @ApiOperation({ summary: "Verify Svix HMAC webhook from Resend and update bounce/complaint/delivery telemetry" })
  receiveResendWebhook(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException({
        code: "MISSING_RAW_BODY",
        message: "Raw request body is required for Resend webhook signature verification",
      });
    }

    // Signature verification happens on rawBody inside the service BEFORE JSON.parse
    return this.notificationsService.processResendWebhook(
      req.rawBody,
      null,
      headers,
    );
  }
}

