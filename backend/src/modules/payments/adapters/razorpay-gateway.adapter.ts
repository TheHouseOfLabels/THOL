import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, timingSafeEqual } from "node:crypto";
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

function maskVpa(vpa: string): string {
  const trimmed = vpa.trim();
  const atIdx = trimmed.indexOf("@");
  if (atIdx <= 0) return "***";
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx);
  const prefix = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1);
  return `${prefix}***${domain}`;
}

@Injectable()
export class RazorpayGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = "razorpay" as const;
  private readonly logger = new Logger(RazorpayGatewayAdapter.name);

  constructor(private readonly configService: ConfigService<BackendEnv, true>) {}

  private getCredentials() {
    const keyId = this.configService.get("RAZORPAY_KEY_ID", { infer: true });
    const keySecret = this.configService.get("RAZORPAY_KEY_SECRET", { infer: true });
    const webhookSecret = this.configService.get("RAZORPAY_WEBHOOK_SECRET", {
      infer: true,
    });
    return { keyId, keySecret, webhookSecret };
  }

  isConfigured(): boolean {
    const { keyId, keySecret } = this.getCredentials();
    return Boolean(keyId && keySecret);
  }

  private getAuthHeader(): string {
    const { keyId, keySecret } = this.getCredentials();
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException({
        code: "PAYMENT_GATEWAY_NOT_CONFIGURED",
        message:
          "Razorpay merchant credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured",
      });
    }
    return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  }

  async createOrder(
    params: CreateGatewayOrderParams,
  ): Promise<CreateGatewayOrderResult> {
    const { keyId } = this.getCredentials();
    const auth = this.getAuthHeader();

    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: auth,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        amount: params.amountPaise,
        currency: params.currencyCode,
        receipt: `${params.orderNumber}-A${params.attemptNumber}`,
        notes: {
          order_id: params.orderId,
          order_number: params.orderNumber,
        },
      }),
    });

    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok || typeof data.id !== "string") {
      this.logger.warn(
        `Razorpay createOrder failed (${response.status}): ${JSON.stringify(data).slice(0, 300)}`,
      );
      throw new ServiceUnavailableException({
        code: "RAZORPAY_ORDER_FAILED",
        message: "Failed to initiate Razorpay order",
      });
    }

    return {
      gatewayOrderId: data.id,
      mode: "live",
      checkoutKeyOrAppId: keyId ?? null,
      instructions: "Complete payment via Razorpay Checkout using gatewayOrderId",
      rawResponse: {
        id: data.id,
        status: data.status ?? null,
        amount: data.amount ?? params.amountPaise,
      },
    };
  }

  verifyClientSignature(params: VerifyClientPaymentParams): boolean {
    const { keySecret } = this.getCredentials();
    if (!keySecret) return false;
    if (
      !params.gatewayOrderId ||
      !params.gatewayPaymentId ||
      params.gatewayOrderId.includes("|") ||
      params.gatewayPaymentId.includes("|")
    ) {
      return false;
    }

    const expected = createHmac("sha256", keySecret)
      .update(`${params.gatewayOrderId}|${params.gatewayPaymentId}`)
      .digest("hex");

    return safeCompareHex(expected, params.gatewaySignature);
  }

  async fetchPaymentStatus(
    params: FetchGatewayPaymentParams,
  ): Promise<FetchedGatewayPaymentResult> {
    const auth = this.getAuthHeader();
    const response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.gatewayPaymentId)}`,
      {
        headers: { Authorization: auth },
        signal: AbortSignal.timeout(10_000),
      },
    );
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: "RAZORPAY_FETCH_FAILED",
        message: "Unable to verify Razorpay payment status with gateway",
      });
    }

    const rawStatus = String(data.status ?? "pending").toLowerCase();
    const status =
      rawStatus === "captured"
        ? "captured"
        : rawStatus === "authorized"
          ? "authorized"
          : rawStatus === "failed"
            ? "failed"
            : "pending";

    const method = typeof data.method === "string" ? data.method.toUpperCase() : "ONLINE";
    const detail =
      typeof data.vpa === "string"
        ? maskVpa(data.vpa)
        : typeof data.card_id === "string"
          ? `Card ••••`
          : typeof data.bank === "string"
            ? data.bank
            : null;

    return {
      status,
      amountPaise: Number(data.amount ?? 0),
      currencyCode: String(
        data.currency ?? params.expectedCurrency,
      ).toUpperCase(),
      gatewayOrderId: String(data.order_id ?? params.gatewayOrderId),
      gatewayPaymentId: String(data.id ?? params.gatewayPaymentId),
      maskedInstrument: detail ? `${method} (${detail})` : method,
      failureCode: typeof data.error_code === "string" ? data.error_code : null,
      failureReason:
        typeof data.error_description === "string" ? data.error_description : null,
      rawResponse: {
        id: data.id ?? null,
        status: data.status ?? null,
        method: data.method ?? null,
        amount: data.amount ?? null,
      },
    };
  }

  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): { valid: boolean; reason?: string } {
    const { webhookSecret } = this.getCredentials();
    if (!webhookSecret) {
      return { valid: false, reason: "RAZORPAY_WEBHOOK_SECRET not configured" };
    }
    const headerVal = headers["x-razorpay-signature"];
    const sig = Array.isArray(headerVal) ? headerVal[0] : headerVal;
    if (!sig) {
      return { valid: false, reason: "Missing x-razorpay-signature header" };
    }
    const expected = createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    const valid = safeCompareHex(expected, sig);
    return {
      valid,
      reason: valid ? undefined : "Invalid Razorpay HMAC webhook signature",
    };
  }

  parseWebhookEvent(
    payload: Record<string, unknown>,
    headers?: Record<string, string | string[] | undefined>,
  ): ParsedWebhookEvent {
    const eventRaw = String(payload.event ?? "");
    const payloadObj = (payload.payload as Record<string, unknown> | undefined) ?? {};
    const paymentEntity =
      ((payloadObj.payment as { entity?: Record<string, unknown> } | undefined)?.entity) ??
      {};
    const refundEntity =
      ((payloadObj.refund as { entity?: Record<string, unknown> } | undefined)?.entity) ??
      {};

    let eventType: ParsedWebhookEvent["eventType"] = "unknown";
    if (eventRaw === "payment.captured" || eventRaw === "order.paid") {
      eventType = "payment.captured";
    } else if (eventRaw === "payment.failed") {
      eventType = "payment.failed";
    } else if (eventRaw === "refund.processed") {
      eventType = "refund.processed";
    } else if (eventRaw === "refund.failed") {
      eventType = "refund.failed";
    }

    const headerEventIdRaw = headers?.["x-razorpay-event-id"];
    const headerEventId = Array.isArray(headerEventIdRaw)
      ? headerEventIdRaw[0]
      : headerEventIdRaw;
    const entityId = String(paymentEntity.id ?? refundEntity.id ?? "");
    const externalEventId = String(
      (headerEventId && headerEventId.trim()) ||
        payload.id ||
        `${eventRaw}:${entityId || createHmac("sha256", "evt").update(JSON.stringify(payload)).digest("hex").slice(0, 16)}`,
    );

    return {
      externalEventId,
      eventType,
      gatewayOrderId:
        typeof paymentEntity.order_id === "string" ? paymentEntity.order_id : null,
      gatewayPaymentId:
        typeof paymentEntity.id === "string"
          ? paymentEntity.id
          : typeof refundEntity.payment_id === "string"
            ? refundEntity.payment_id
            : null,
      gatewayRefundId:
        typeof refundEntity.id === "string" ? refundEntity.id : null,
      refundRef:
        typeof (refundEntity.notes as Record<string, unknown> | undefined)
          ?.refund_ref === "string"
          ? String(
              (refundEntity.notes as Record<string, unknown>).refund_ref,
            )
          : null,
      amountPaise:
        typeof paymentEntity.amount === "number"
          ? paymentEntity.amount
          : typeof refundEntity.amount === "number"
            ? refundEntity.amount
            : null,
      currencyCode:
        typeof paymentEntity.currency === "string"
          ? paymentEntity.currency.toUpperCase()
          : typeof refundEntity.currency === "string"
            ? refundEntity.currency.toUpperCase()
            : null,
      maskedInstrument:
        typeof paymentEntity.method === "string"
          ? paymentEntity.method.toUpperCase()
          : null,
      failureCode:
        typeof paymentEntity.error_code === "string" ? paymentEntity.error_code : null,
      failureReason:
        typeof paymentEntity.error_description === "string"
          ? paymentEntity.error_description
          : null,
    };
  }

  async initiateRefund(
    params: InitiateGatewayRefundParams,
  ): Promise<InitiateGatewayRefundResult> {
    const auth = this.getAuthHeader();
    const response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.gatewayPaymentId)}/refund`,
      {
        method: "POST",
        headers: {
          Authorization: auth,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          amount: params.amountPaise,
          notes: {
            refund_ref: params.refundRef,
            reason: params.reason,
          },
        }),
      },
    );

    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok || typeof data.id !== "string") {
      this.logger.warn(
        `Razorpay initiateRefund failed (${response.status}): ${JSON.stringify(data).slice(0, 300)}`,
      );
      const errObj = data.error as { code?: unknown } | undefined;
      return {
        gatewayRefundId: "",
        status: "failed",
        failureReason: "Razorpay refund API rejected request",
        rawResponse: {
          httpStatus: response.status,
          errorCode: typeof errObj?.code === "string" ? errObj.code : null,
        },
      };
    }

    const st = String(data.status ?? "processed").toLowerCase();
    return {
      gatewayRefundId: data.id,
      status: st === "processed" ? "succeeded" : st === "failed" ? "failed" : "processing",
      rawResponse: { id: data.id, status: data.status ?? null },
    };
  }
}

