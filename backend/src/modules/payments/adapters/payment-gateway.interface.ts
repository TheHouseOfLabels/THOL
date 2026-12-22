import type { PaymentGatewayProvider } from "@thol/contracts";

export interface CreateGatewayOrderParams {
  orderId: string;
  orderNumber: string;
  amountPaise: number;
  currencyCode: string;
  currencyMinorUnit?: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  attemptNumber: number;
}

export interface CreateGatewayOrderResult {
  gatewayOrderId: string;
  mode: "live" | "sandbox" | "cod";
  checkoutKeyOrAppId: string | null;
  paymentSessionId?: string | null;
  instructions: string;
  rawResponse: Record<string, unknown>;
}

export interface VerifyClientPaymentParams {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  gatewaySignature: string;
}

export interface FetchGatewayPaymentParams {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  expectedAmountPaise: number;
  expectedCurrency: string;
  currencyMinorUnit?: number;
}

export interface FetchedGatewayPaymentResult {
  status: "captured" | "authorized" | "failed" | "pending";
  amountPaise: number;
  currencyCode: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  maskedInstrument: string | null;
  failureCode?: string | null;
  failureReason?: string | null;
  rawResponse: Record<string, unknown>;
}

export interface ParsedWebhookEvent {
  externalEventId: string;
  eventType:
    | "payment.captured"
    | "payment.failed"
    | "refund.processed"
    | "refund.failed"
    | "unknown";
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  gatewayRefundId: string | null;
  refundRef?: string | null;
  amountPaise: number | null;
  currencyCode: string | null;
  maskedInstrument: string | null;
  failureCode: string | null;
  failureReason: string | null;
}

export interface InitiateGatewayRefundParams {
  gatewayPaymentId: string;
  gatewayOrderId?: string;
  amountPaise: number;
  currencyCode?: string;
  currencyMinorUnit?: number;
  refundRef: string;
  reason: string;
}

export interface InitiateGatewayRefundResult {
  gatewayRefundId: string;
  status: "succeeded" | "processing" | "failed";
  failureReason?: string | null;
  rawResponse: Record<string, unknown>;
}

export interface PaymentGatewayAdapter {
  readonly provider: PaymentGatewayProvider;
  isConfigured(): boolean;
  createOrder(params: CreateGatewayOrderParams): Promise<CreateGatewayOrderResult>;
  verifyClientSignature(params: VerifyClientPaymentParams): boolean;
  fetchPaymentStatus(
    params: FetchGatewayPaymentParams,
  ): Promise<FetchedGatewayPaymentResult>;
  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): { valid: boolean; reason?: string };
  parseWebhookEvent(
    payload: Record<string, unknown>,
    headers?: Record<string, string | string[] | undefined>,
  ): ParsedWebhookEvent;
  initiateRefund(
    params: InitiateGatewayRefundParams,
  ): Promise<InitiateGatewayRefundResult>;
}

