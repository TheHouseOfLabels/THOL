import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import { PaymentGatewayProviderSchema } from "@thol/contracts";
import type { Request } from "express";
import { Public } from "../../common/decorators/public.decorator";
import { NotificationsService } from "../notifications/notifications.service";
import { PaymentsService } from "./payments.service";

@ApiTags("Payment Webhooks")
@SkipThrottle()
@Controller("webhooks")
export class WebhooksController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Post(":provider")
  @Public()
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Process signed gateway or Resend webhook events using raw request body HMAC verification and strict idempotency",
  })
  async receiveGatewayWebhook(
    @Param("provider") rawProvider: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Headers() headers: Record<string, string | string[] | undefined>,
  ) {
    const providerKey = rawProvider.trim().toLowerCase();
    if (!req.rawBody || req.rawBody.length === 0) {
      throw new BadRequestException({
        code: "MISSING_RAW_BODY",
        message: "Raw webhook request body is required for signature verification",
      });
    }
    const rawBody = req.rawBody;

    let parsedBody: Record<string, unknown>;
    if (
      typeof req.body === "object" &&
      req.body !== null &&
      !Array.isArray(req.body)
    ) {
      parsedBody = req.body as Record<string, unknown>;
    } else {
      try {
        const parsed = JSON.parse(rawBody.toString("utf8") || "{}") as unknown;
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          throw new Error("Webhook body must be a JSON object");
        }
        parsedBody = parsed as Record<string, unknown>;
      } catch {
        throw new BadRequestException({
          code: "INVALID_WEBHOOK_JSON",
          message: "Malformed JSON webhook payload",
        });
      }
    }

    if (providerKey === "resend") {
      return this.notificationsService.processResendWebhook(
        rawBody,
        parsedBody,
        headers,
      );
    }

    const parsedProvider = PaymentGatewayProviderSchema.safeParse(providerKey);
    if (!parsedProvider.success) {
      throw new BadRequestException({
        code: "UNKNOWN_WEBHOOK_PROVIDER",
        message: `Unsupported webhook provider '${rawProvider}'`,
      });
    }

    return this.paymentsService.processWebhook(
      parsedProvider.data,
      rawBody,
      parsedBody,
      headers,
    );
  }
}

