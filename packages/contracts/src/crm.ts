import { z } from "zod";
import { PG_INT_MAX } from "./common";

export const CustomerSegmentRulesSchema = z.object({
  registeredWithinDays: z.number().int().min(1).max(3650).optional(),
  minOrders: z.number().int().min(0).max(10000).optional(),
  maxOrders: z.number().int().min(0).max(10000).optional(),
  minLifetimeSpendPaise: z.number().int().min(0).max(PG_INT_MAX).optional(),
  maxLifetimeSpendPaise: z.number().int().min(0).max(PG_INT_MAX).optional(),
  noPurchaseWithinDays: z.number().int().min(1).max(3650).optional(),
  abandonedCartHours: z.number().int().min(1).max(720).optional(),
  marketingOptInOnly: z.boolean().optional(),
  customerStatus: z.enum(["active", "vip", "flagged"]).optional(),
});
export type CustomerSegmentRules = z.infer<typeof CustomerSegmentRulesSchema>;

export const AdminCustomersQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(["active", "vip", "flagged"]).optional(),
  segmentSlug: z.string().trim().max(80).optional(),
  marketingOptIn: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) =>
      typeof v === "boolean" ? v : v === "true",
    )
    .optional(),
  sort: z
    .enum(["newest", "oldest", "spend_desc", "orders_desc", "last_order_desc"])
    .default("newest"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type AdminCustomersQueryInput = z.infer<
  typeof AdminCustomersQuerySchema
>;

export const UpdateAdminCustomerSchema = z.object({
  fullName: z.string().trim().min(1).max(160).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  status: z.enum(["active", "vip", "flagged"]).optional(),
  segmentTag: z.string().trim().max(60).nullable().optional(),
});
export type UpdateAdminCustomerInput = z.infer<
  typeof UpdateAdminCustomerSchema
>;

export const CreateCustomerNoteSchema = z.object({
  noteBody: z.string().trim().min(1).max(4000),
  isPinned: z.boolean().default(false),
});
export type CreateCustomerNoteInput = z.infer<typeof CreateCustomerNoteSchema>;

export const CreateCustomerSegmentSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9]+(?:[_-][a-z0-9]+)*$/),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(500),
  rules: CustomerSegmentRulesSchema,
  isActive: z.boolean().default(true),
});
export type CreateCustomerSegmentInput = z.infer<
  typeof CreateCustomerSegmentSchema
>;

export const UpdateCustomerSegmentSchema = CreateCustomerSegmentSchema.partial().omit({
  slug: true,
});
export type UpdateCustomerSegmentInput = z.infer<
  typeof UpdateCustomerSegmentSchema
>;

export interface CrmOverviewDto {
  totalRegisteredCustomers: number;
  newCustomers30d: number;
  returningCustomers: number;
  activeCustomers90d: number;
  customersWithNoPurchases: number;
  repeatPurchasingCustomers: number;
  marketingSubscribers: number;
  suppressedEmailCount: number;
}

export interface CrmCustomerSummaryDto {
  id: string;
  userId: string;
  reference: string;
  fullName: string;
  email: string;
  phone: string | null;
  status: "active" | "vip" | "flagged";
  segmentTag: string | null;
  totalOrdersCount: number;
  lifetimeSpendPaise: number;
  lifetimeSpendByCurrency?: Record<string, number>;
  averageOrderValuePaise: number;
  lastOrderAt: string | null;
  marketingEmailOptIn: boolean;
  transactionalEmailOptIn: boolean;
  privateAppointmentsOptIn: boolean;
  emailSuppressed: boolean;
  registeredAt: string;
}

export interface CrmCustomerNoteDto {
  id: string;
  customerId: string;
  authorLabel: string;
  noteBody: string;
  isPinned: boolean;
  createdAt: string;
}

export interface CrmCustomerAddressSummaryDto {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  city: string;
  state: string;
  pincode: string;
  isDefault: boolean;
}

export interface CrmCustomerOrderSummaryDto {
  id: string;
  orderNumber: string;
  orderStatus: string;
  paymentStatus: string;
  paymentMethod: string;
  currencyCode?: string;
  currencyMinorUnit?: number;
  totalPayablePaise: number;
  placedAt: string;
}

export interface CrmCustomerRefundSummaryDto {
  id: string;
  orderId: string;
  orderNumber: string;
  currencyCode?: string;
  currencyMinorUnit?: number;
  amountPaise: number;
  status: string;
  reason: string;
  createdAt: string;
}

export interface CrmCustomerReturnSummaryDto {
  id: string;
  returnCode: string;
  orderNumber: string;
  requestType: string;
  stage: string;
  createdAt: string;
}

export interface CrmCustomerWishlistSummaryDto {
  productId: string;
  productSlug: string;
  productName: string;
  currencyCode?: string;
  currencyMinorUnit?: number;
  pricePaise: number;
  addedAt: string;
}

export interface CrmCustomerSupportSummaryDto {
  id: string;
  conversationCode: string;
  subject: string;
  status: string;
  lastMessageAt: string;
}

export interface CrmCustomerProfileDto extends CrmCustomerSummaryDto {
  preferredSize: string | null;
  emailVerified: boolean;
  marketingUnsubscribedAt: string | null;
  emailSuppressionReason: string | null;
  cancelledOrdersCount: number;
  addresses: CrmCustomerAddressSummaryDto[];
  orders: CrmCustomerOrderSummaryDto[];
  refunds: CrmCustomerRefundSummaryDto[];
  returns: CrmCustomerReturnSummaryDto[];
  wishlist: CrmCustomerWishlistSummaryDto[];
  supportConversations: CrmCustomerSupportSummaryDto[];
  notes: CrmCustomerNoteDto[];
}

export interface CustomerSegmentDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  segmentType: "system" | "custom";
  rules: CustomerSegmentRules;
  isActive: boolean;
  memberCount: number;
  updatedAt: string;
}

