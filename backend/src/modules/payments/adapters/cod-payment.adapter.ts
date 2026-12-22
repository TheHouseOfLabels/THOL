import { Injectable } from "@nestjs/common";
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

@Injectable()
export class CodPaymentAdapter implements PaymentGatewayAdapter {
  readonly provider = "cod" as const;

  isConfigured(): boolean {
    return true;
  }

  async createOrder(
    params: CreateGatewayOrderParams,
  ): Promise<CreateGatewayOrderResult> {
    return {
      gatewayOrderId: `COD-${params.orderNumber}`,
      mode: "cod",
      checkoutKeyOrAppId: null,
      instructions:
        "Pay in cash or UPI upon handover verification by courier.",
      rawResponse: {
        mode: "cod",
        orderNumber: params.orderNumber,
      },
    };
  }

  verifyClientSignature(_params: VerifyClientPaymentParams): boolean {
    return false;
  }

  async fetchPaymentStatus(
    params: FetchGatewayPaymentParams,
  ): Promise<FetchedGatewayPaymentResult> {
    return {
      status: "pending",
      amountPaise: params.expectedAmountPaise,
      currencyCode: params.expectedCurrency,
      gatewayOrderId: params.gatewayOrderId,
      gatewayPaymentId: params.gatewayPaymentId,
      maskedInstrument: "Cash / Courier UPI on Delivery",
      rawResponse: { mode: "cod" },
    };
  }

  verifyWebhookSignature(): { valid: boolean; reason?: string } {
    return { valid: false, reason: "COD does not accept gateway webhooks" };
  }

  parseWebhookEvent(): ParsedWebhookEvent {
    return {
      externalEventId: "",
      eventType: "unknown",
      gatewayOrderId: null,
      gatewayPaymentId: null,
      gatewayRefundId: null,
      amountPaise: null,
      currencyCode: null,
      maskedInstrument: null,
      failureCode: null,
      failureReason: null,
    };
  }

  async initiateRefund(
    params: InitiateGatewayRefundParams,
  ): Promise<InitiateGatewayRefundResult> {
    return {
      gatewayRefundId: `cod_manual_${params.refundRef}`,
      status: "processing",
      rawResponse: { note: "COD refunds require manual NEFT/UPI payout settlement" },
    };
  }
}

