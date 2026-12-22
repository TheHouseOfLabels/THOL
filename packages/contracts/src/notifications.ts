import { z } from "zod";
import { PaginationQuerySchema } from "./common";

export const EmailTemplateKeySchema = z.enum([
  "welcome_registered",
  "order_placed",
  "payment_successful",
  "cod_order_confirmed",
  "order_processing",
  "order_packed",
  "order_shipped",
  "courier_tracking_info",
  "shipment_tracking_updated",
  "order_delivered",
  "order_cancelled",
  "refund_initiated",
  "refund_completed",
  "return_request_received",
  "return_decision",
  "account_security",
  "support_reply",
  "back_in_stock",
]);
export type EmailTemplateKey = z.infer<typeof EmailTemplateKeySchema>;

export const EmailChannelCategorySchema = z.enum(["transactional", "marketing"]);
export type EmailChannelCategory = z.infer<typeof EmailChannelCategorySchema>;

export const EmailDeliveryStatusSchema = z.enum([
  "pending",
  "queued",
  "sent",
  "delivered",
  "bounced",
  "complained",
  "failed",
  "suppressed",
]);
export type EmailDeliveryStatus = z.infer<typeof EmailDeliveryStatusSchema>;

export const AdminEmailEventsQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  status: EmailDeliveryStatusSchema.optional(),
  templateKey: EmailTemplateKeySchema.optional(),
  orderId: z.string().uuid().optional(),
});
export type AdminEmailEventsQueryInput = z.infer<typeof AdminEmailEventsQuerySchema>;

export const updateEmailPreferencesSchema = z.object({
  marketingEmailOptIn: z.boolean().optional(),
  privateAppointmentsOptIn: z.boolean().optional(),
});
export type UpdateEmailPreferencesInput = z.infer<typeof updateEmailPreferencesSchema>;

export interface EmailEventDto {
  id: string;
  idempotencyKey: string;
  templateKey: EmailTemplateKey;
  category: EmailChannelCategory;
  recipientEmail: string;
  recipientName: string | null;
  customerId: string | null;
  orderId: string | null;
  shipmentId: string | null;
  returnRequestId: string | null;
  supportConversationId: string | null;
  subject: string;
  status: EmailDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  resendMessageId: string | null;
  lastError: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  bouncedAt: string | null;
  complainedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationChannelPolicyDto {
  emailProvider: "resend";
  emailConfigured: boolean;
  sendingDomainVerified: boolean;
  smsEnabled: false;
  whatsappEnabled: false;
  reasonSmsWhatsappDisabled: string;
}

export interface AdminNotificationCountsDto {
  pendingOrders: number;
  openReturns: number;
  openSupport: number;
  lowStock: number;
  outOfStock: number;
  failedEmails: number;
  latestPendingOrder: { orderNumber: string; customerName: string } | null;
  latestOpenReturn: { returnCode: string; stage: string } | null;
  latestOpenSupport: { subject: string; customerName: string } | null;
}

