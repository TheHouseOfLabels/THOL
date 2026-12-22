import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { BackendEnv } from "../../../config/env.schema";
import type {
  CreateGatewayOrderParams,
  CreateGatewayOrderResult,
  FetchedGatewayPaymentResult,
  FetchGatewayPaymentParams,
  InitiateGatewayRefundParams,
  InitiateGatewayRefundResult,
  ParsedWebhookEvent,
  PaymentGatewayAdapter,
  VerifyClientPaymentParams,
} from "./payment-gateway.interface";

function safeCompareHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase(), "utf8");
  const bufB = Buffer.from(b.toLowerCase(), "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Cryptographic HMAC-SHA256 sandbox payment adapter enabled strictly in non-production
 * when `ALLOW_SANDBOX_PAYMENT_GATEWAY=true` so tests and local checkout flows can verify
 * signatures, webhook deduplication, retries, late captures, and refunds end-to-end.
 */
@Injectable()
export class SandboxGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = "sandbox" as const;

  constructor(private readonly configService: ConfigService<BackendEnv, true>) {}

  isConfigured(): boolean {
    const nodeEnv = this.configService.get("NODE_ENV", { infer: true });
    const allowed = this.configService.get("ALLOW_SANDBOX_PAYMENT_GATEWAY", {
      infer: true,
    });
    return nodeEnv !== "production" && allowed;
  }

  private assertEnabled(): void {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException({
        code: "SANDBOX_GATEWAY_DISABLED",
        message: "Sandbox payment adapter is disabled in this environment",
      });
    }
  }

  signClientPayment(gatewayOrderId: string, gatewayPaymentId: string): string {
    const secret = this.configService.get("SANDBOX_PAYMENT_SECRET", {
      infer: true,
    });
    return createHmac("sha256", secret)
      .update(`${gatewayOrderId}|${gatewayPaymentId}`)
      .digest("hex");
  }

  signWebhookBody(rawBody: Buffer | string): string {
    const secret = this.configService.get("SANDBOX_WEBHOOK_SECRET", {
      infer: true,
    });
    return createHmac("sha256", secret).update(rawBody).digest("hex");
  }

  async createOrder(
    params: CreateGatewayOrderParams,
  ): Promise<CreateGatewayOrderResult> {
    this.assertEnabled();
    const gatewayOrderId = `sbx_ord_${params.orderNumber}_a${params.attemptNumber}_${randomUUID().slice(0, 6)}`;
    return {
      gatewayOrderId,
      mode: "sandbox",
      checkoutKeyOrAppId: "sandbox_test_mode",
      instructions:
        "Non-production cryptographic sandbox payment session. Complete via gateway verify or sandbox simulator.",
      rawResponse: {
        gatewayOrderId,
        amountPaise: params.amountPaise,
        currencyCode: params.currencyCode,
      },
    };
  }

  verifyClientSignature(params: VerifyClientPaymentParams): boolean {
    if (!this.isConfigured()) return false;
    const expected = this.signClientPayment(
      params.gatewayOrderId,
      params.gatewayPaymentId,
    );
    return safeCompareHex(expected, params.gatewaySignature);
  }

  async fetchPaymentStatus(
    params: FetchGatewayPaymentParams,
  ): Promise<FetchedGatewayPaymentResult> {
    this.assertEnabled();
    return {
      status: "captured",
      amountPaise: params.expectedAmountPaise,
      currencyCode: params.expectedCurrency,
      gatewayOrderId: params.gatewayOrderId,
      gatewayPaymentId: params.gatewayPaymentId,
      maskedInstrument: "Sandbox UPI (verified@sandbox)",
      rawResponse: {
        gatewayOrderId: params.gatewayOrderId,
        gatewayPaymentId: params.gatewayPaymentId,
        amountPaise: params.expectedAmountPaise,
        status: "captured",
      },
    };
  }

  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): { valid: boolean; reason?: string } {
    if (!this.isConfigured()) {
      return { valid: false, reason: "Sandbox webhook disabled" };
    }
    const hdr = headers["x-sandbox-signature"];
    const sig = Array.isArray(hdr) ? hdr[0] : hdr;
    if (!sig) {
      return { valid: false, reason: "Missing x-sandbox-signature header" };
    }
    const expected = this.signWebhookBody(rawBody);
    const valid = safeCompareHex(expected, sig);
    return {
      valid,
      reason: valid ? undefined : "Invalid sandbox webhook HMAC signature",
    };
  }

  parseWebhookEvent(payload: Record<string, unknown>): ParsedWebhookEvent {
    const rawEvent = String(payload.event ?? "unknown");
    let eventType: ParsedWebhookEvent["eventType"] = "unknown";
    if (rawEvent === "payment.captured") eventType = "payment.captured";
    else if (rawEvent === "payment.failed") eventType = "payment.failed";
    else if (rawEvent === "refund.processed") eventType = "refund.processed";
    else if (rawEvent === "refund.failed") eventType = "refund.failed";

    return {
      externalEventId: String(payload.id ?? payload.eventId ?? ""),
      eventType,
      gatewayOrderId:
        typeof payload.gatewayOrderId === "string" ? payload.gatewayOrderId : null,
      gatewayPaymentId:
        typeof payload.gatewayPaymentId === "string"
          ? payload.gatewayPaymentId
          : null,
      gatewayRefundId:
        typeof payload.gatewayRefundId === "string" ? payload.gatewayRefundId : null,
      refundRef:
        typeof payload.refundRef === "string" ? payload.refundRef : null,
      amountPaise:
        typeof payload.amountPaise === "number" ? payload.amountPaise : null,
      currencyCode:
        typeof payload.currencyCode === "string"
          ? payload.currencyCode.toUpperCase()
          : null,
      maskedInstrument:
        typeof payload.maskedInstrument === "string"
          ? payload.maskedInstrument
          : "Sandbox Payment",
      failureCode:
        typeof payload.failureCode === "string" ? payload.failureCode : null,
      failureReason:
        typeof payload.failureReason === "string" ? payload.failureReason : null,
    };
  }

  async initiateRefund(
    params: InitiateGatewayRefundParams,
  ): Promise<InitiateGatewayRefundResult> {
    this.assertEnabled();
    const gatewayRefundId = `sbx_rfnd_${randomUUID().slice(0, 10)}`;
    return {
      gatewayRefundId,
      status: "succeeded",
      rawResponse: {
        gatewayRefundId,
        gatewayPaymentId: params.gatewayPaymentId,
        amountPaise: params.amountPaise,
      },
    };
  }
}

