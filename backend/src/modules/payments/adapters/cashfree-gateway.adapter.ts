import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { majorToMinor, minorToMajor } from "@thol/contracts";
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

function safeCompareString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function inferCurrencyMinorUnit(currencyCode: string | null): number {
  const code = (currencyCode ?? "INR").toUpperCase();
  if (code === "JPY" || code === "KRW" || code === "VND") return 0;
  if (code === "KWD" || code === "BHD" || code === "OMR") return 3;
  return 2;
}

@Injectable()
export class CashfreeGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = "cashfree" as const;
  private readonly logger = new Logger(CashfreeGatewayAdapter.name);

  constructor(private readonly configService: ConfigService<BackendEnv, true>) {}

  private getConfig() {
    return {
      clientId: this.configService.get("CASHFREE_CLIENT_ID", { infer: true }),
      clientSecret: this.configService.get("CASHFREE_CLIENT_SECRET", {
        infer: true,
      }),
      webhookSecret: this.configService.get("CASHFREE_WEBHOOK_SECRET", {
        infer: true,
      }),
      apiEnv: this.configService.get("CASHFREE_API_ENV", { infer: true }),
    };
  }

  private getBaseUrl(): string {
    return this.getConfig().apiEnv === "production"
      ? "https://api.cashfree.com/pg"
      : "https://sandbox.cashfree.com/pg";
  }

  isConfigured(): boolean {
    const cfg = this.getConfig();
    return Boolean(cfg.clientId && cfg.clientSecret);
  }

  private getHeaders() {
    const cfg = this.getConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      throw new ServiceUnavailableException({
        code: "PAYMENT_GATEWAY_NOT_CONFIGURED",
        message:
          "Cashfree merchant credentials (CASHFREE_CLIENT_ID / CASHFREE_CLIENT_SECRET) are not configured",
      });
    }
    return {
      "x-client-id": cfg.clientId,
      "x-client-secret": cfg.clientSecret,
      "x-api-version": "2023-08-01",
      "Content-Type": "application/json",
    };
  }

  async createOrder(
    params: CreateGatewayOrderParams,
  ): Promise<CreateGatewayOrderResult> {
    const cfg = this.getConfig();
    const headers = this.getHeaders();
    const cfOrderId = `${params.orderNumber}-A${params.attemptNumber}`;
    const minorUnit = params.currencyMinorUnit ?? 2;
    const orderAmountMajor = Number(
      minorToMajor(params.amountPaise, minorUnit).toFixed(minorUnit),
    );

    const response = await fetch(`${this.getBaseUrl()}/orders`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        order_id: cfOrderId,
        order_amount: orderAmountMajor,
        order_currency: params.currencyCode,
        customer_details: {
          customer_id: params.orderId,
          customer_name: params.customerName,
          customer_email: params.customerEmail,
          customer_phone: params.customerPhone.replace(/\D/g, "").slice(-10),
        },
      }),
    });

    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok || typeof data.order_id !== "string") {
      this.logger.warn(
        `Cashfree createOrder failed (${response.status}): ${JSON.stringify(data).slice(0, 300)}`,
      );
      throw new ServiceUnavailableException({
        code: "CASHFREE_ORDER_FAILED",
        message: "Failed to initiate Cashfree order",
      });
    }

    const paymentSessionId =
      typeof data.payment_session_id === "string"
        ? data.payment_session_id
        : null;

    return {
      gatewayOrderId: String(data.order_id),
      mode: cfg.apiEnv === "production" ? "live" : "sandbox",
      checkoutKeyOrAppId: cfg.clientId ?? null,
      paymentSessionId,
      instructions:
        "Complete payment via Cashfree Dropin/Checkout using payment_session_id",
      rawResponse: {
        cf_order_id: data.cf_order_id ?? null,
        order_id: data.order_id,
        order_status: data.order_status ?? null,
        payment_session_id: paymentSessionId,
      },
    };
  }

  verifyClientSignature(params: VerifyClientPaymentParams): boolean {
    const { clientSecret } = this.getConfig();
    if (!clientSecret) return false;
    if (
      !params.gatewayOrderId ||
      !params.gatewayPaymentId ||
      params.gatewayOrderId.includes("|") ||
      params.gatewayPaymentId.includes("|")
    ) {
      return false;
    }
    const expected = createHmac("sha256", clientSecret)
      .update(`${params.gatewayOrderId}|${params.gatewayPaymentId}`)
      .digest("base64");
    return safeCompareString(expected, params.gatewaySignature);
  }

  async fetchPaymentStatus(
    params: FetchGatewayPaymentParams,
  ): Promise<FetchedGatewayPaymentResult> {
    const headers = this.getHeaders();
    const response = await fetch(
      `${this.getBaseUrl()}/orders/${encodeURIComponent(params.gatewayOrderId)}/payments`,
      { headers, signal: AbortSignal.timeout(10_000) },
    );
    const list = (await response.json().catch(() => [])) as Array<
      Record<string, unknown>
    >;

    if (!response.ok || !Array.isArray(list)) {
      throw new ServiceUnavailableException({
        code: "CASHFREE_FETCH_FAILED",
        message: "Unable to verify Cashfree payment status with gateway",
      });
    }

    const match = list.find(
      (p) => String(p.cf_payment_id ?? "") === params.gatewayPaymentId,
    );
    if (!match) {
      throw new BadRequestException({
        code: "PAYMENT_ATTEMPT_NOT_FOUND",
        message:
          "No matching Cashfree payment record found for the provided gatewayPaymentId",
      });
    }

    const rawStatus = String(match.payment_status ?? "").toUpperCase();
    const status =
      rawStatus === "SUCCESS"
        ? "captured"
        : rawStatus === "FAILED" ||
            rawStatus === "USER_DROPPED" ||
            rawStatus === "VOID"
          ? "failed"
          : "pending";
    const amtMajor = Number(match.payment_amount);
    const minorUnit = params.currencyMinorUnit ?? 2;

    return {
      status,
      amountPaise: Number.isFinite(amtMajor)
        ? majorToMinor(amtMajor, minorUnit)
        : -1,
      currencyCode: String(match.payment_currency ?? "").toUpperCase(),
      gatewayOrderId: params.gatewayOrderId,
      gatewayPaymentId: String(match.cf_payment_id ?? params.gatewayPaymentId),
      maskedInstrument:
        typeof match.payment_group === "string"
          ? match.payment_group.toUpperCase()
          : null,
      failureReason:
        typeof match.payment_message === "string" ? match.payment_message : null,
      rawResponse: {
        cf_payment_id: match.cf_payment_id ?? null,
        payment_status: match.payment_status ?? null,
        payment_amount: match.payment_amount ?? null,
      },
    };
  }

  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): { valid: boolean; reason?: string } {
    const cfg = this.getConfig();
    const secret = cfg.webhookSecret ?? cfg.clientSecret;
    if (!secret) {
      return { valid: false, reason: "CASHFREE_WEBHOOK_SECRET not configured" };
    }
    const sigHdr = headers["x-webhook-signature"];
    const tsHdr = headers["x-webhook-timestamp"];
    const sig = Array.isArray(sigHdr) ? sigHdr[0] : sigHdr;
    const ts = Array.isArray(tsHdr) ? tsHdr[0] : tsHdr;
    if (!sig || !ts) {
      return {
        valid: false,
        reason: "Missing x-webhook-signature or x-webhook-timestamp headers",
      };
    }

    const numericTs = Number(ts);
    if (!Number.isFinite(numericTs) || numericTs <= 0) {
      return {
        valid: false,
        reason: "Invalid x-webhook-timestamp header",
      };
    }
    const tsMs = numericTs < 1e12 ? numericTs * 1000 : numericTs;
    if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      return {
        valid: false,
        reason: "Webhook timestamp outside allowed 5-minute replay window",
      };
    }

    const signedPayload = `${ts}${rawBody.toString("utf8")}`;
    const expected = createHmac("sha256", secret)
      .update(signedPayload)
      .digest("base64");

    const ok = safeCompareString(expected, sig);
    return {
      valid: ok,
      reason: ok ? undefined : "Invalid Cashfree webhook signature",
    };
  }

  parseWebhookEvent(payload: Record<string, unknown>): ParsedWebhookEvent {
    const rawType = String(payload.type ?? "");
    const data = (payload.data as Record<string, unknown> | undefined) ?? {};
    const order = (data.order as Record<string, unknown> | undefined) ?? {};
    const payment = (data.payment as Record<string, unknown> | undefined) ?? {};
    const refund = (data.refund as Record<string, unknown> | undefined) ?? {};

    let eventType: ParsedWebhookEvent["eventType"] = "unknown";
    if (rawType === "PAYMENT_SUCCESS_WEBHOOK") {
      eventType = "payment.captured";
    } else if (
      rawType === "PAYMENT_FAILED_WEBHOOK" ||
      rawType === "PAYMENT_USER_DROPPED_WEBHOOK"
    ) {
      eventType = "payment.failed";
    } else if (rawType === "REFUND_STATUS_WEBHOOK") {
      const refStatus = String(refund.refund_status ?? "").toUpperCase();
      eventType =
        refStatus === "SUCCESS"
          ? "refund.processed"
          : refStatus === "CANCELLED"
            ? "refund.failed"
            : "unknown";
    }

    const currencyCode =
      typeof order.order_currency === "string"
        ? order.order_currency.toUpperCase()
        : null;
    const minorUnit = inferCurrencyMinorUnit(currencyCode);
    const amtMajor =
      typeof payment.payment_amount === "number"
        ? payment.payment_amount
        : typeof refund.refund_amount === "number"
          ? refund.refund_amount
          : null;

    const idempotencyKey =
      (payload.event_time as string | undefined) ?? "";
    const externalEventId = String(
      payload.event_id ??
        `${rawType}:${payment.cf_payment_id ?? refund.cf_refund_id ?? order.order_id ?? idempotencyKey}`,
    );

    return {
      externalEventId,
      eventType,
      gatewayOrderId:
        typeof order.order_id === "string" ? order.order_id : null,
      gatewayPaymentId:
        payment.cf_payment_id !== undefined ? String(payment.cf_payment_id) : null,
      gatewayRefundId:
        refund.cf_refund_id !== undefined ? String(refund.cf_refund_id) : null,
      refundRef:
        typeof refund.refund_id === "string" ? refund.refund_id : null,
      amountPaise: amtMajor !== null ? majorToMinor(amtMajor, minorUnit) : null,
      currencyCode,
      maskedInstrument:
        typeof payment.payment_group === "string"
          ? payment.payment_group.toUpperCase()
          : null,
      failureCode: null,
      failureReason:
        typeof payment.payment_message === "string"
          ? payment.payment_message
          : null,
    };
  }

  async initiateRefund(
    params: InitiateGatewayRefundParams,
  ): Promise<InitiateGatewayRefundResult> {
    const headers = this.getHeaders();
    const orderId =
      params.gatewayOrderId ||
      params.gatewayPaymentId.split(":")[0] ||
      params.gatewayPaymentId;
    const minorUnit = params.currencyMinorUnit ?? inferCurrencyMinorUnit(params.currencyCode ?? null);
    const refundAmountMajor = Number(
      minorToMajor(params.amountPaise, minorUnit).toFixed(minorUnit),
    );
    const response = await fetch(
      `${this.getBaseUrl()}/orders/${encodeURIComponent(orderId)}/refunds`,
      {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          refund_amount: refundAmountMajor,
          refund_id: params.refundRef,
          refund_note: params.reason,
        }),
      },
    );
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      this.logger.warn(
        `Cashfree initiateRefund failed (${response.status}): ${JSON.stringify(data).slice(0, 300)}`,
      );
      return {
        gatewayRefundId: "",
        status: "failed",
        failureReason: "Cashfree refund request failed",
        rawResponse: {
          httpStatus: response.status,
          code: typeof data.code === "string" ? data.code : null,
        },
      };
    }

    const st = String(data.refund_status ?? "PENDING").toUpperCase();
    return {
      gatewayRefundId: String(data.cf_refund_id ?? params.refundRef),
      status: st === "SUCCESS" ? "succeeded" : st === "CANCELLED" ? "failed" : "processing",
      rawResponse: {
        cf_refund_id: data.cf_refund_id ?? null,
        refund_status: data.refund_status ?? null,
      },
    };
  }
}

