import { Body, Controller, Param, Post, Req, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type AuthenticatedActorDto,
  type RetryPaymentRequestInput,
  retryPaymentRequestSchema,
  type VerifyPaymentRequestInput,
  verifyPaymentRequestSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import { z } from "zod";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { PaymentsService } from "./payments.service";

const sandboxSimulateSchema = z.object({
  orderNumber: z.string().trim().min(3).max(40),
  paymentTransactionRef: z.string().trim().min(3).max(64).optional(),
  outcome: z.enum(["capture", "fail"]),
  maskedInstrument: z.string().trim().max(120).optional(),
});
type SandboxSimulateInput = z.infer<typeof sandboxSimulateSchema>;

@ApiTags("Store Payments")
@Controller("store")
export class StorePaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @Post("payments/verify")
  @OptionalAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Verify gateway payment signature, status, amount, and confirm order atomically" })
  async verifyPayment(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Body(new ZodValidationPipe(verifyPaymentRequestSchema))
    body: VerifyPaymentRequestInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.paymentsService.verifyClientPayment(owner, body);
  }

  @Post("payments/sandbox/simulate")
  @OptionalAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      "Execute server-signed sandbox payment outcome for non-production checkout flows",
  })
  async simulateSandboxPayment(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Body(new ZodValidationPipe(sandboxSimulateSchema))
    body: SandboxSimulateInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.paymentsService.simulateSandboxPaymentOutcome(owner, body);
  }

  @Post("orders/:orderRef/retry-payment")
  @OptionalAuth()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({ summary: "Initiate a fresh online payment attempt on an unpaid eligible order" })
  async retryPayment(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Param("orderRef") orderRef: string,
    @Body(new ZodValidationPipe(retryPaymentRequestSchema))
    body: RetryPaymentRequestInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.paymentsService.retryOrderPayment(owner, orderRef, body);
  }
}

