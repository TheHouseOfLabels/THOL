import { z } from "zod";
import {
  AalLevelSchema,
  ActorKindSchema,
  isSafeAuthRedirectUrl,
  PHONE_REGEX,
  SizeOptionSchema,
} from "./common";
import { AdminRoleSchema, PermissionKey } from "./rbac";

export const CustomerStatusSchema = z.enum(["active", "vip", "flagged"]);
export type CustomerStatus = z.infer<typeof CustomerStatusSchema>;

export const customerRegisterSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Valid contact phone number required")
    .optional(),
  marketingEmailOptIn: z.boolean().optional(),
  redirectTo: z
    .string()
    .trim()
    .refine(isSafeAuthRedirectUrl, "Redirect URL must be a valid https:// (or localhost) URL")
    .optional(),
});
export type CustomerRegisterInput = z.infer<typeof customerRegisterSchema>;

export const customerLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});
export type CustomerLoginInput = z.infer<typeof customerLoginSchema>;

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email(),
  redirectTo: z
    .string()
    .trim()
    .refine(isSafeAuthRedirectUrl, "Redirect URL must be a valid https:// (or localhost) URL")
    .optional(),
});
export type PasswordResetRequestInput = z.infer<typeof passwordResetRequestSchema>;

export const passwordUpdateSchema = z.object({
  newPassword: z.string().min(8).max(128),
});
export type PasswordUpdateInput = z.infer<typeof passwordUpdateSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(1).max(4096),
});
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

export const logoutSchema = z.object({
  refreshToken: z.string().trim().min(1).max(4096).optional(),
});
export type LogoutInput = z.infer<typeof logoutSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const resendVerificationSchema = z.object({
  email: z.string().trim().email(),
  redirectTo: z
    .string()
    .trim()
    .refine(isSafeAuthRedirectUrl, "Redirect URL must be a valid https:// (or localhost) URL")
    .optional(),
});
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;

export const syncProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Valid contact phone number required")
    .nullable()
    .optional(),
  preferredSize: SizeOptionSchema.nullable().optional(),
  marketingEmailOptIn: z.boolean().optional(),
  privateAppointmentsOptIn: z.boolean().optional(),
  transactionalEmailOptIn: z.boolean().optional(),
  whatsappOrderUpdates: z.boolean().optional(),
});
export type SyncProfileInput = z.infer<typeof syncProfileSchema>;

export const updateProfileSchema = syncProfileSchema.extend({});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const AddressTypeSchema = z.enum(["Home", "Work", "Other"]);
export type AddressType = z.infer<typeof AddressTypeSchema>;

export const createAddressSchema = z.object({
  label: AddressTypeSchema.default("Home"),
  recipientName: z.string().trim().min(2).max(120),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Valid contact mobile number required"),
  email: z.string().trim().email().nullable().optional(),
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).nullable().optional(),
  landmark: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  pincode: z
    .string()
    .trim()
    .max(24, "Postal code must be 24 characters or fewer")
    .default(""),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Use 2-letter ISO country code")
    .default("IN"),
  country: z.string().trim().min(2).max(80).default("India"),
  isDefault: z.boolean().default(false),
});
export type CreateAddressInput = z.infer<typeof createAddressSchema>;

export const updateAddressSchema = createAddressSchema.partial();
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;

export const guestCheckoutAddressSchema = z.object({
  addressType: AddressTypeSchema.default("Home"),
  recipientName: z.string().trim().min(2).max(120),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Valid contact mobile number required"),
  email: z.string().trim().email(),
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).nullable().optional(),
  landmark: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  pincode: z
    .string()
    .trim()
    .max(24, "Postal code must be 24 characters or fewer")
    .default(""),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Use 2-letter ISO country code")
    .default("IN"),
  country: z.string().trim().min(2).max(80).default("India"),
});
export type GuestCheckoutAddressInput = z.infer<typeof guestCheckoutAddressSchema>;

export interface UserProfileDto {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  preferredSize: string | null;
  marketingEmailOptIn: boolean;
  privateAppointmentsOptIn: boolean;
  transactionalEmailOptIn: boolean;
  marketingUnsubscribedAt: string | null;
  emailSuppressed: boolean;
  whatsappOrderUpdates: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerSummaryDto {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
  status: CustomerStatus;
  segmentTag: string | null;
  totalOrdersCount: number;
  lifetimeSpendPaise: number;
  lastOrderAt: string | null;
  createdAt: string;
}

export interface CustomerAddressDto {
  id: string;
  customerId: string;
  label: AddressType;
  recipientName: string;
  phone: string;
  email: string | null;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  countryCode: string;
  country: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export const deleteAccountRequestSchema = z.object({
  confirmation: z.literal("DELETE MY ACCOUNT"),
  reason: z.string().trim().max(500).optional(),
});
export type DeleteAccountRequestInput = z.infer<typeof deleteAccountRequestSchema>;

export interface CustomerDataExportDto {
  exportedAt: string;
  profile: UserProfileDto | null;
  addresses: CustomerAddressDto[];
  orders: Array<{
    orderNumber: string;
    placedAt: string;
    orderStatus: string;
    paymentStatus: string;
    currencyCode: string;
    totalPayablePaise: number;
  }>;
  returns: Array<{
    returnCode: string;
    orderNumber: string;
    requestType: string;
    stage: string;
    createdAt: string;
  }>;
  supportConversations: Array<{
    conversationCode: string;
    subject: string;
    status: string;
    createdAt: string;
  }>;
}

export const AuthenticatedActorSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().email(),
  actorKind: ActorKindSchema,
  aal: AalLevelSchema,
  emailVerified: z.boolean(),
  customerId: z.string().uuid().nullable(),
  staffId: z.string().uuid().nullable(),
  staffRole: AdminRoleSchema.nullable(),
  isStaffActive: z.boolean(),
  mfaRequired: z.boolean(),
  mfaEnforcementMode: z.enum(["strict", "off"]).optional(),
  permissions: z.array(z.string()),
});

export interface AuthenticatedActorDto {
  userId: string;
  email: string;
  actorKind: z.infer<typeof ActorKindSchema>;
  aal: z.infer<typeof AalLevelSchema>;
  emailVerified: boolean;
  customerId: string | null;
  staffId: string | null;
  staffRole: z.infer<typeof AdminRoleSchema> | null;
  isStaffActive: boolean;
  mfaRequired: boolean;
  mfaEnforcementMode?: "strict" | "off";
  permissions: PermissionKey[];
}

