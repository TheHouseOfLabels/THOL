import { Body, Controller, Headers, Post, Req, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  type AuthenticatedActorDto,
  type CheckoutQuoteRequestInput,
  checkoutQuoteRequestSchema,
  type CheckoutSubmitRequestInput,
  checkoutSubmitRequestSchema,
} from "@thol/contracts";
import type { Request, Response } from "express";
import { CurrentActor } from "../../common/decorators/current-actor.decorator";
import { OptionalAuth } from "../../common/decorators/optional-auth.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { StoreSessionService } from "../commerce/store-session.service";
import { CheckoutService } from "./checkout.service";

@ApiTags("Store Checkout")
@Controller("store/checkout")
export class StoreCheckoutController {
  constructor(
    private readonly checkoutService: CheckoutService,
    private readonly sessionService: StoreSessionService,
  ) {}

  @Post("quote")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @OptionalAuth()
  @ApiOperation({
    summary:
      "Compute authoritative pricing, coupon discounts, HSN/GST tax breakdown, shipping, and COD eligibility",
  })
  async generateQuote(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Body(new ZodValidationPipe(checkoutQuoteRequestSchema))
    body: CheckoutQuoteRequestInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.checkoutService.generateQuote(owner, body);
  }

  @Post("submit")
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @OptionalAuth()
  @ApiOperation({
    summary:
      "Submit idempotent checkout: revalidates cart/prices/policies, reserves inventory atomically, creates order snapshots & payment attempt",
  })
  async submitCheckout(
    @CurrentActor() actor: AuthenticatedActorDto | undefined,
    @Body(new ZodValidationPipe(checkoutSubmitRequestSchema))
    body: CheckoutSubmitRequestInput,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owner = await this.sessionService.resolveOptionalOwner(actor, req, res, {
      createGuestIfMissing: false,
    });
    return this.checkoutService.submitCheckout(
      owner,
      body,
      idempotencyKey,
      actor,
    );
  }
}

