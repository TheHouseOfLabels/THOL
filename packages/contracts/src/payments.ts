import { z } from "zod";
import { PaginationQuerySchema, PG_INT_MAX } from "./common";
import {
  CheckoutPaymentMethod,
  OrderStatus,
  PaymentGatewayProvider,
  PaymentGatewayProviderSchema,
  PaymentStatus,
} from "./orders";

export const PaymentTransactionStatusSchema = z.enum([
  "initiated",
  "pending",
  "authorized",
  "captured",
  "failed",
  "cancelled",
]);
export type PaymentTransactionStatus = z.infer<typeof PaymentTransactionStatusSchema>;

export const RefundStatusSchema = z.enum([
  "initiated",
  "processing",
  "succeeded",
  "failed",
]);
export type RefundStatus = z.infer<typeof RefundStatusSchema>;

export const WebhookProcessingStatusSchema = z.enum([
  "received",
  "processed",
  "ignored_duplicate",
  "failed",
]);
export type WebhookProcessingStatus = z.infer<typeof WebhookProcessingStatusSchema>;

export const verifyPaymentRequestSchema = z.object({
  orderNumber: z.string().trim().min(3).max(40),
  paymentTransactionRef: z.string().trim().min(3).max(64).optional(),
  provider: PaymentGatewayProviderSchema.optional(),
  gatewayOrderId: z.string().trim().min(2).max(120),
  gatewayPaymentId: z.string().trim().min(2).max(120),
  gatewaySignature: z.string().trim().min(4).max(256),
  maskedInstrument: z.string().trim().max(120).optional(),
});
export type VerifyPaymentRequestInput = z.infer<typeof verifyPaymentRequestSchema>;

export const retryPaymentRequestSchema = z.object({
  paymentMethod: z.enum(["upi", "card", "netbanking"]).optional(),
  paymentGateway: z.enum(["razorpay", "cashfree", "sandbox"]).optional(),
});
export type RetryPaymentRequestInput = z.infer<typeof retryPaymentRequestSchema>;

export const adminCreateRefundSchema = z.object({
  amountPaise: z.number().int().positive().max(PG_INT_MAX),
  reason: z.string().trim().min(3).max(500),
  returnRequestId: z.string().uuid().optional(),
});
export type AdminCreateRefundInput = z.infer<typeof adminCreateRefundSchema>;

export const adminPaymentsQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  status: PaymentTransactionStatusSchema.optional(),
  provider: PaymentGatewayProviderSchema.optional(),
});
export type AdminPaymentsQueryInput = z.infer<typeof adminPaymentsQuerySchema>;

export interface RefundDto {
  id: string;
  refundRef: string;
  paymentTransactionId: string;
  orderId: string;
  orderNumber?: string;
  amountPaise: number;
  currencyCode?: string;
  currencyMinorUnit?: number;
  refundType: "full" | "partial";
  reason: string;
  provider: PaymentGatewayProvider;
  gatewayRefundId: string | null;
  status: RefundStatus;
  initiatedByStaffId: string | null;
  initiatedByLabel: string | null;
  isAutoRecovery: boolean;
  failureReason: string | null;
  processedAt: string | null;
  createdAt: string;
}

export interface WebhookEventDto {
  id: string;
  provider: PaymentGatewayProvider | "resend";
  externalEventId: string;
  eventType: string;
  signatureVerified: boolean;
  processingStatus: WebhookProcessingStatus;
  orderId: string | null;
  paymentTransactionId: string | null;
  errorMessage: string | null;
  receivedAt: string;
  processedAt: string | null;
}

export interface PaymentTransactionDto {
  id: string;
  transactionRef: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  attemptNumber: number;
  provider: PaymentGatewayProvider;
  method: CheckoutPaymentMethod;
  amountPaise: number;
  currencyCode: string;
  currencyMinorUnit?: number;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  maskedInstrument: string | null;
  status: PaymentTransactionStatus;
  failureCode: string | null;
  failureReason: string | null;
  initiatedAt: string;
  completedAt: string | null;
  createdAt: string;
  refunds: RefundDto[];
  webhookEvents: WebhookEventDto[];
}

export interface PaymentVerificationResultDto {
  verified: boolean;
  idempotent: boolean;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  transactionStatus: PaymentTransactionStatus;
  autoRefundTriggered: boolean;
  autoRefundRef: string | null;
  message: string;
}
