import { z } from "zod";
import { PaginationQuerySchema, PG_INT_MAX, SizeOptionSchema } from "./common";
import { SafeHttpsUrlSchema, OptionalDateOrDatetimeSchema } from "./shipments";

export const ReturnRequestTypeSchema = z.enum(["return", "exchange"]);
export type ReturnRequestType = z.infer<typeof ReturnRequestTypeSchema>;

export const ReturnWorkflowStageSchema = z.enum([
  "return_requested",
  "under_review",
  "approved",
  "rejected",
  "reverse_shipment_recorded",
  "product_received",
  "inspection_pending",
  "inspection_approved",
  "inspection_rejected",
  "refund_pending",
  "closed",
]);
export type ReturnWorkflowStage = z.infer<typeof ReturnWorkflowStageSchema>;

export const ReturnInspectionStatusSchema = z.enum([
  "pending",
  "passed_resale_ready",
  "requires_dry_clean_repair",
  "damaged",
]);
export type ReturnInspectionStatus = z.infer<
  typeof ReturnInspectionStatusSchema
>;

export const createReturnRequestSchema = z.object({
  orderRef: z.string().trim().min(3).max(64),
  orderItemId: z.string().uuid(),
  requestType: ReturnRequestTypeSchema.default("return"),
  quantity: z.number().int().min(1).max(20).default(1),
  reason: z.string().trim().min(3).max(160),
  customerDescription: z.string().trim().min(5).max(2000),
  exchangePreferredSize: SizeOptionSchema.nullable().optional(),
});
export type CreateReturnRequestInput = z.infer<typeof createReturnRequestSchema>;

export const adminUpdateReturnStageSchema = z.object({
  stage: ReturnWorkflowStageSchema,
  customerNote: z.string().trim().max(500).nullable().optional(),
  internalNotes: z.string().trim().max(2000).nullable().optional(),
  reverseCourierName: z.string().trim().min(2).max(120).optional(),
  reverseTrackingNumber: z
    .string()
    .trim()
    .min(3)
    .max(120)
    .regex(
      /^[A-Za-z0-9._/-]+$/,
      "Reverse tracking ID may only contain letters, numbers, '.', '-', '_', or '/'",
    )
    .optional(),
  reverseTrackingUrl: SafeHttpsUrlSchema.optional(),
  reverseDispatchDate: OptionalDateOrDatetimeSchema,
  inspectionStatus: ReturnInspectionStatusSchema.optional(),
  inspectionNotes: z.string().trim().max(2000).nullable().optional(),
  reverseShippingFeePaise: z.number().int().min(0).max(PG_INT_MAX).optional(),
  refundAmountPaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  notifyCustomer: z.boolean().default(true),
});
export type AdminUpdateReturnStageInput = z.infer<
  typeof adminUpdateReturnStageSchema
>;

export const adminRestockReturnSchema = z.object({
  note: z.string().trim().max(500).optional(),
});
export type AdminRestockReturnInput = z.infer<typeof adminRestockReturnSchema>;

export const adminInitiateReturnRefundSchema = z.object({
  paymentTransactionId: z.string().uuid().optional(),
  amountPaise: z.number().int().min(1).max(PG_INT_MAX).optional(),
  reason: z.string().trim().min(3).max(400),
});
export type AdminInitiateReturnRefundInput = z.infer<
  typeof adminInitiateReturnRefundSchema
>;

export const adminCreateExchangeOrderSchema = z.object({
  exchangeVariantId: z.string().uuid().optional(),
  note: z.string().trim().max(500).optional(),
});
export type AdminCreateExchangeOrderInput = z.infer<
  typeof adminCreateExchangeOrderSchema
>;

export const AdminReturnsQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  stage: ReturnWorkflowStageSchema.optional(),
  requestType: ReturnRequestTypeSchema.optional(),
});
export type AdminReturnsQueryInput = z.infer<typeof AdminReturnsQuerySchema>;

export interface ReturnHistoryPublicDto {
  id: string;
  fromStage: ReturnWorkflowStage | null;
  toStage: ReturnWorkflowStage;
  customerNote: string | null;
  createdAt: string;
}

export interface ReturnHistoryAdminDto extends ReturnHistoryPublicDto {
  actorType: string;
  actorLabel: string | null;
  internalNote: string | null;
}

export interface ReturnRequestPublicDto {
  id: string;
  returnCode: string;
  orderId: string;
  orderNumber: string;
  orderItemId: string;
  productName: string;
  productImageUrl: string | null;
  sku: string;
  variantLabel: string;
  requestType: ReturnRequestType;
  quantity: number;
  stage: ReturnWorkflowStage;
  reason: string;
  customerDescription: string;
  exchangePreferredSize: string | null;
  reverseCourierName: string | null;
  reverseTrackingNumber: string | null;
  reverseTrackingUrl: string | null;
  reverseDispatchDate: string | null;
  inspectionStatus: ReturnInspectionStatus;
  reverseShippingFeePaise: number;
  refundAmountPaise: number | null;
  refundId: string | null;
  terminalOutcome?: "pending" | "refunded" | "exchanged" | "rejected";
  replacementOrderId?: string | null;
  currencyCode?: string;
  currencyMinorUnit?: number;
  history: ReturnHistoryPublicDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ReturnRequestAdminDto extends ReturnRequestPublicDto {
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  productId: string;
  variantId: string;
  inspectionNotes: string | null;
  inspectedByStaffId: string | null;
  inspectedAt: string | null;
  restocked: boolean;
  restockedAt: string | null;
  internalNotes: string | null;
  history: ReturnHistoryAdminDto[];
}

