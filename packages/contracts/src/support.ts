import { z } from "zod";
import { PaginationQuerySchema } from "./common";

export const SupportConversationStatusSchema = z.enum([
  "open",
  "unassigned",
  "pending",
  "resolved",
  "archived",
]);
export type SupportConversationStatus = z.infer<
  typeof SupportConversationStatusSchema
>;

export const SupportMessageSenderTypeSchema = z.enum([
  "customer",
  "staff",
  "internal_note",
  "system",
]);
export type SupportMessageSenderType = z.infer<
  typeof SupportMessageSenderTypeSchema
>;

export const SupportMessageVisibilitySchema = z.enum([
  "customer_visible",
  "internal_only",
]);
export type SupportMessageVisibility = z.infer<
  typeof SupportMessageVisibilitySchema
>;

export const createSupportConversationSchema = z.object({
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(2).max(4000),
  orderNumber: z.string().trim().max(32).optional(),
  channel: z
    .enum(["concierge_email", "website_chat", "account_ticket"])
    .default("account_ticket"),
  customerName: z.string().trim().min(2).max(120).optional(),
  customerEmail: z.string().trim().email().optional(),
});
export type CreateSupportConversationInput = z.infer<
  typeof createSupportConversationSchema
>;

export const createCustomerSupportMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});
export type CreateCustomerSupportMessageInput = z.infer<
  typeof createCustomerSupportMessageSchema
>;

export const adminReplySupportSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  visibility: SupportMessageVisibilitySchema.default("customer_visible"),
  notifyCustomerByEmail: z.boolean().default(true),
});
export type AdminReplySupportInput = z.infer<typeof adminReplySupportSchema>;

export const adminUpdateConversationSchema = z.object({
  status: SupportConversationStatusSchema.optional(),
  assignedStaffId: z.string().uuid().nullable().optional(),
});
export type AdminUpdateConversationInput = z.infer<
  typeof adminUpdateConversationSchema
>;

export const AdminSupportQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  status: SupportConversationStatusSchema.optional(),
  assignedToMe: z
    .union([z.boolean(), z.string()])
    .transform((v) => v === true || v === "true")
    .optional(),
});
export type AdminSupportQueryInput = z.infer<typeof AdminSupportQuerySchema>;

export interface SupportMessagePublicDto {
  id: string;
  conversationId: string;
  senderType: Exclude<SupportMessageSenderType, "internal_note">;
  visibility: "customer_visible";
  senderName: string;
  body: string;
  createdAt: string;
}

export interface SupportMessageAdminDto {
  id: string;
  conversationId: string;
  senderType: SupportMessageSenderType;
  visibility: SupportMessageVisibility;
  senderUserId: string | null;
  senderStaffId: string | null;
  senderName: string;
  body: string;
  attachmentPath: string | null;
  createdAt: string;
}

export interface SupportConversationPublicDto {
  id: string;
  conversationCode: string;
  orderNumber: string | null;
  channel: string;
  subject: string;
  status: SupportConversationStatus;
  unreadByCustomer: boolean;
  lastMessagePreview: string | null;
  lastMessageAt: string;
  messages: SupportMessagePublicDto[];
  createdAt: string;
  updatedAt: string;
}

export interface SupportConversationAdminDto {
  id: string;
  conversationCode: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string;
  orderId: string | null;
  orderNumber: string | null;
  channel: string;
  subject: string;
  status: SupportConversationStatus;
  assignedStaffId: string | null;
  assignedStaffName: string | null;
  unreadByStaff: boolean;
  unreadByCustomer: boolean;
  lastMessagePreview: string | null;
  lastMessageAt: string;
  messages: SupportMessageAdminDto[];
  createdAt: string;
  updatedAt: string;
}

