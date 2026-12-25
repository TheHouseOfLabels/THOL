import { z } from "zod";
import { isSafeMediaUrl, PHONE_REGEX } from "./common";

export const CampaignTypeSchema = z.enum([
  "new_collection",
  "festive_promotion",
  "seasonal_sale",
  "special_offer",
  "new_arrivals",
  "brand_announcement",
  "back_in_stock",
]);
export type CampaignType = z.infer<typeof CampaignTypeSchema>;

export const CampaignStatusSchema = z.enum([
  "draft",
  "scheduled",
  "sending",
  "sent",
  "paused",
  "cancelled",
  "failed",
]);
export type CampaignStatus = z.infer<typeof CampaignStatusSchema>;

export const SafeCampaignUrlSchema = z
  .string()
  .trim()
  .max(512)
  .refine(
    isSafeMediaUrl,
    "Campaign URL must be a single-slash relative path (/...) or https:// URL",
  );

export const CreateMarketingCampaignSchema = z.object({
  name: z.string().trim().min(2).max(160),
  campaignType: CampaignTypeSchema,
  subject: z.string().trim().min(2).max(240),
  previewText: z.string().trim().max(240).nullable().optional(),
  headline: z.string().trim().min(2).max(200),
  bodyText: z.string().trim().min(5).max(12000),
  heroImageUrl: SafeCampaignUrlSchema.nullable().optional(),
  ctaLabel: z.string().trim().max(80).nullable().optional(),
  ctaUrl: SafeCampaignUrlSchema.nullable().optional(),
  targetSegmentSlug: z.string().trim().max(80).nullable().optional(),
  customRecipientEmails: z
    .array(z.string().trim().email())
    .max(500)
    .default([]),
});
export type CreateMarketingCampaignInput = z.infer<
  typeof CreateMarketingCampaignSchema
>;

export const UpdateMarketingCampaignSchema =
  CreateMarketingCampaignSchema.partial();
export type UpdateMarketingCampaignInput = z.infer<
  typeof UpdateMarketingCampaignSchema
>;

export const ScheduleCampaignSchema = z.object({
  scheduledFor: z.string().datetime(),
});
export type ScheduleCampaignInput = z.infer<typeof ScheduleCampaignSchema>;

export const SendTestCampaignSchema = z.object({
  recipientEmails: z.array(z.string().trim().email()).min(1).max(10),
});
export type SendTestCampaignInput = z.infer<typeof SendTestCampaignSchema>;

export const NewsletterSubscribeSchema = z.object({
  email: z.string().trim().email(),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Enter a valid contact number")
    .optional(),
  fullName: z.string().trim().max(160).optional(),
  consentPromotionalEmail: z.literal(true),
  source: z.string().trim().max(60).default("storefront_footer"),
});
export type NewsletterSubscribeInput = z.infer<
  typeof NewsletterSubscribeSchema
>;

export interface CampaignSendingGateDto {
  readyToSend: boolean;
  resendApiConfigured: boolean;
  sendingDomainVerified: boolean;
  webhookSecretConfigured: boolean;
  smsCampaignsEnabled: false;
  whatsappCampaignsEnabled: false;
  blockers: string[];
  testAllowlistConfigured: boolean;
  privacyProtectionNote: string;
}

export interface MarketingCampaignDto {
  id: string;
  campaignCode: string;
  name: string;
  campaignType: CampaignType;
  status: CampaignStatus;
  subject: string;
  previewText: string | null;
  headline: string;
  bodyText: string;
  heroImageUrl: string | null;
  ctaLabel: string | null;
  ctaUrl: string | null;
  targetSegmentSlug: string | null;
  customRecipientEmails: string[];
  scheduledFor: string | null;
  sendStartedAt: string | null;
  sendCompletedAt: string | null;
  totalTargeted: number;
  totalSent: number;
  totalDelivered: number;
  totalBounced: number;
  totalComplained: number;
  totalOpened: number;
  totalClicked: number;
  totalUnsubscribed: number;
  totalSkippedSuppressed: number;
  totalFailed: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailSuppressionDto {
  id: string;
  email: string;
  reason: "unsubscribed" | "hard_bounce" | "spam_complaint" | "manual_block";
  source: string;
  createdAt: string;
}

export interface CampaignPreviewDto {
  subject: string;
  previewText: string | null;
  html: string;
  text: string;
  eligibleRecipientsCount: number;
  skippedSuppressedCount: number;
  skippedReasons?: Record<string, number>;
}

export const AdminNewsletterLeadsQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  source: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type AdminNewsletterLeadsQueryInput = z.infer<
  typeof AdminNewsletterLeadsQuerySchema
>;

export interface NewsletterLeadDto {
  id: string;
  email: string;
  phone: string | null;
  fullName: string | null;
  source: string;
  consentPromotionalEmail: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NewsletterLeadsSummaryDto {
  totalLeads: number;
  withPhoneCount: number;
  popupLeadsCount: number;
  footerLeadsCount: number;
}


