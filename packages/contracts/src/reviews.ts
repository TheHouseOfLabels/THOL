import { z } from "zod";
import { isSafeMediaUrl } from "./common";

export const ReviewStatusSchema = z.enum([
  "pending",
  "approved",
  "rejected",
  "hidden",
]);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

export const SubmitProductReviewSchema = z.object({
  productId: z.string().uuid(),
  orderItemId: z.string().uuid().optional(),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(5).max(4000),
  displayName: z.string().trim().min(1).max(120).optional(),
  mediaUrls: z
    .array(
      z.object({
        storagePath: z.string().trim().min(1).max(512),
        publicUrl: z
          .string()
          .trim()
          .max(512)
          .refine(isSafeMediaUrl, "Media URL must be a safe single-slash path or https:// URL"),
        mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
        byteSize: z.number().int().min(1).max(5_242_880),
        contentSha256: z.string().trim().length(64),
      }),
    )
    .max(4)
    .default([]),
});
export type SubmitProductReviewInput = z.infer<
  typeof SubmitProductReviewSchema
>;

export const AdminReviewsQuerySchema = z.object({
  status: ReviewStatusSchema.optional(),
  flagged: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => (typeof v === "boolean" ? v : v === "true"))
    .optional(),
  productId: z.string().uuid().optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type AdminReviewsQueryInput = z.infer<typeof AdminReviewsQuerySchema>;

export const AdminModerateReviewSchema = z.object({
  status: ReviewStatusSchema.optional(),
  isFlagged: z.boolean().optional(),
  flagReason: z.string().trim().max(500).nullable().optional(),
  staffReply: z.string().trim().max(2000).nullable().optional(),
  moderationNote: z.string().trim().max(1000).nullable().optional(),
});
export type AdminModerateReviewInput = z.infer<
  typeof AdminModerateReviewSchema
>;

export interface ReviewMediaDto {
  id: string;
  publicUrl: string;
  mimeType: string;
  displayOrder: number;
}

export interface ProductReviewPublicDto {
  id: string;
  productId: string;
  reviewerDisplayName: string;
  rating: number;
  title: string;
  body: string;
  isVerifiedPurchase: boolean;
  status: ReviewStatus;
  staffReply: string | null;
  staffRepliedAt: string | null;
  media: ReviewMediaDto[];
  createdAt: string;
}

export interface ProductReviewAdminDto extends ProductReviewPublicDto {
  productName: string;
  productSlug: string;
  productImageUrl: string | null;
  customerId: string;
  customerEmail: string;
  orderId: string | null;
  orderNumber: string | null;
  orderItemId: string | null;
  isFlagged: boolean;
  flagReason: string | null;
  moderationNote: string | null;
  moderatedAt: string | null;
  staffReplyByLabel: string | null;
}

export interface ProductRatingSummaryDto {
  productId: string;
  averageRating: number | null;
  totalReviews: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  recentReviews: ProductReviewPublicDto[];
}

export interface ReviewEligibleItemDto {
  orderId: string;
  orderNumber: string;
  orderItemId: string;
  productId: string;
  productSlug: string;
  productName: string;
  productImageUrl: string | null;
  deliveredOrPlacedAt: string;
  alreadyReviewed: boolean;
}

