import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AdminCreateRefundInput,
  adminCreateRefundSchema,
  type AdminPaymentsQueryInput,
  adminPaymentsQuerySchema,
  type AuthenticatedActorDto,
} from "@thol/contracts";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { RequireMfa } from "../../common/decorators/require-mfa.decorator";
import { RequirePermission } from "../../common/decorators/require-permission.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { PaymentsService } from "./payments.service";
import { RefundsService } from "./refunds.service";

@ApiTags("Admin Payments & Refunds")
@ApiBearerAuth()
@Controller("admin/payments")
export class AdminPaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly refundsService: RefundsService,
  ) {}

  @Get()
  @RequirePermission("payments", "view")
  @ApiOperation({ summary: "List payment transactions, gateway references, webhooks, and refunds" })
  listPayments(
    @Query(new ZodValidationPipe(adminPaymentsQuerySchema))
    query: AdminPaymentsQueryInput,
  ) {
    return this.paymentsService.listAdminPayments(query);
  }

  @Get("webhooks")
  @RequirePermission("payments", "view")
  @ApiOperation({ summary: "Inspect verified/deduplicated payment gateway webhook logs" })
  listWebhookLogs(@Query("limit") limit?: string) {
    const parsedLimit = limit ? Number(limit) : 50;
    return this.paymentsService.listAdminWebhookEvents(
      Number.isFinite(parsedLimit) ? parsedLimit : 50,
    );
  }

  @Post("webhooks/:webhookId/retry")
  @RequirePermission("payments", "approve")
  @RequireMfa()
  @ApiOperation({
    summary:
      "Safely replay a failed stored payment gateway webhook event (MFA aal2 gated)",
  })
  retryWebhookEvent(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("webhookId", new ParseUUIDPipe()) webhookId: string,
  ) {
    return this.paymentsService.retryAdminWebhookEvent(actor, webhookId);
  }

  @Post(":paymentId/refunds")
  @RequirePermission("payments", "refund")
  @RequireMfa()
  @ApiOperation({
    summary:
      "Initiate an idempotent full or partial refund (strictly MFA aal2 gated)",
  })
  createRefund(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("paymentId", new ParseUUIDPipe()) paymentId: string,
    @Body(new ZodValidationPipe(adminCreateRefundSchema))
    body: AdminCreateRefundInput,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.refundsService.createStaffRefund(
      actor,
      paymentId,
      body,
      idempotencyKey,
    );
  }
}
