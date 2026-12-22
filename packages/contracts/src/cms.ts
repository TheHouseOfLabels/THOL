import { z } from "zod";
import { isSafeCtaUrl, isSafeMediaUrl, PG_INT_MAX } from "./common";

export const CmsStatusSchema = z.enum([
  "draft",
  "scheduled",
  "published",
  "archived",
]);
export type CmsStatus = z.infer<typeof CmsStatusSchema>;

export const CmsPageTypeSchema = z.enum([
  "homepage",
  "editorial",
  "policy",
  "landing",
]);
export type CmsPageType = z.infer<typeof CmsPageTypeSchema>;

export const CmsSectionTypeSchema = z.enum([
  "announcement_bar",
  "hero",
  "image_banner",
  "product_carousel",
  "product_grid",
  "collection_grid",
  "editorial_image_text",
  "rich_text",
  "promotional_banner",
  "category_showcase",
  "new_arrivals",
  "featured_products",
  "bestsellers",
  "featured_collections",
  "festive_collection",
  "wedding_collection",
  "brand_story",
  "newsletter",
]);
export type CmsSectionType = z.infer<typeof CmsSectionTypeSchema>;

export const SafeCmsMediaUrlSchema = z
  .string()
  .trim()
  .max(512)
  .refine(
    isSafeMediaUrl,
    "URL must be a single-slash relative path (/...), https://, or http://localhost/",
  );

export const SafeCmsCtaUrlSchema = z
  .string()
  .trim()
  .max(512)
  .refine(
    isSafeCtaUrl,
    "CTA URL must be a single-slash relative path (/...), anchor (#...), or https:// URL",
  );

export const CreateCmsPageSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(140)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase kebab-case"),
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(2000).nullable().optional(),
  pageType: CmsPageTypeSchema.default("editorial"),
  seoTitle: z.string().trim().max(180).nullable().optional(),
  seoDescription: z.string().trim().max(320).nullable().optional(),
  socialImageUrl: SafeCmsMediaUrlSchema.nullable().optional(),
  draftBody: z.string().max(20000).nullable().optional(),
});
export type CreateCmsPageInput = z.infer<typeof CreateCmsPageSchema>;

export const UpdateCmsPageSchema = CreateCmsPageSchema.partial().omit({
  slug: true,
});
export type UpdateCmsPageInput = z.infer<typeof UpdateCmsPageSchema>;

export const CreateCmsSectionSchema = z.object({
  sectionKey: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(
      /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/,
      "Section key must be lowercase alphanumeric with hyphens/underscores",
    ),
  sectionType: CmsSectionTypeSchema,
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(2000).nullable().optional(),
  displayOrder: z.number().int().min(0).max(PG_INT_MAX).default(0),
  isEnabled: z.boolean().default(true),
  desktopImageUrl: SafeCmsMediaUrlSchema.nullable().optional(),
  mobileImageUrl: SafeCmsMediaUrlSchema.nullable().optional(),
  videoUrl: SafeCmsMediaUrlSchema.nullable().optional(),
  ctaLabel: z.string().trim().max(100).nullable().optional(),
  ctaUrl: SafeCmsCtaUrlSchema.nullable().optional(),
  configJson: z.record(z.unknown()).default({}),
  productIds: z.array(z.string().trim().min(1)).max(48).default([]),
  collectionIds: z.array(z.string().trim().min(1)).max(24).default([]),
});
export type CreateCmsSectionInput = z.infer<typeof CreateCmsSectionSchema>;

export const UpdateCmsSectionSchema = CreateCmsSectionSchema.partial().omit({
  sectionKey: true,
});
export type UpdateCmsSectionInput = z.infer<typeof UpdateCmsSectionSchema>;

export const ReorderCmsSectionsSchema = z.object({
  sectionIds: z.array(z.string().uuid()).min(1).max(100),
});
export type ReorderCmsSectionsInput = z.infer<typeof ReorderCmsSectionsSchema>;

export const PublishCmsPageSchema = z.object({
  note: z.string().trim().max(500).optional(),
});
export type PublishCmsPageInput = z.infer<typeof PublishCmsPageSchema>;

export const ScheduleCmsPageSchema = z.object({
  scheduledPublishAt: z.string().datetime(),
  note: z.string().trim().max(500).optional(),
});
export type ScheduleCmsPageInput = z.infer<typeof ScheduleCmsPageSchema>;

export const CreateCmsPreviewTokenSchema = z.object({
  ttlSeconds: z.number().int().min(60).max(86400).optional(),
});
export type CreateCmsPreviewTokenInput = z.infer<
  typeof CreateCmsPreviewTokenSchema
>;

export const RegisterCmsAssetSchema = z.object({
  storagePath: z.string().trim().min(1).max(512),
  publicUrl: SafeCmsMediaUrlSchema,
  mimeType: z.string().trim().min(3).max(80),
  byteSize: z.number().int().min(1).max(52_428_800),
  width: z.number().int().min(1).max(20_000).nullable().optional(),
  height: z.number().int().min(1).max(20_000).nullable().optional(),
  altText: z.string().trim().max(240).nullable().optional(),
  contentSha256: z.string().trim().length(64),
});
export type RegisterCmsAssetInput = z.infer<typeof RegisterCmsAssetSchema>;

export interface CmsSectionPublicDto {
  id: string;
  sectionKey: string;
  sectionType: CmsSectionType;
  title: string;
  subtitle: string | null;
  displayOrder: number;
  desktopImageUrl: string | null;
  mobileImageUrl: string | null;
  videoUrl: string | null;
  ctaLabel: string | null;
  ctaUrl: string | null;
  config: Record<string, unknown>;
  productIds: string[];
  collectionIds: string[];
}

export interface CmsSectionAdminDto extends CmsSectionPublicDto {
  pageId: string;
  isEnabled: boolean;
  status: CmsStatus;
  draftConfig: Record<string, unknown>;
  scheduledPublishAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
}

export interface CmsPagePublicDto {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  pageType: CmsPageType;
  seoTitle: string | null;
  seoDescription: string | null;
  socialImageUrl: string | null;
  bodyText: string | null;
  publishedVersion: number | null;
  publishedAt: string | null;
  isPreview: boolean;
  sections: CmsSectionPublicDto[];
}

export interface CmsPageAdminDto {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  pageType: CmsPageType;
  status: CmsStatus;
  seoTitle: string | null;
  seoDescription: string | null;
  socialImageUrl: string | null;
  draftBody: string | null;
  publishedBody: string | null;
  version: number;
  publishedVersion: number | null;
  scheduledPublishAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  updatedAt: string;
  sections: CmsSectionAdminDto[];
}

export interface CmsPublishHistoryDto {
  id: string;
  pageId: string;
  version: number;
  action: string;
  note: string | null;
  actorLabel: string | null;
  createdAt: string;
}

export interface CmsPreviewTokenDto {
  token: string;
  pageId: string;
  slug: string;
  expiresAt: string;
  previewPath: string;
}

export interface CmsAssetDto {
  id: string;
  storagePath: string;
  publicUrl: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  altText: string | null;
  contentSha256: string;
  createdAt: string;
}

export const AllowedCmsImageMimeTypeSchema = z.enum([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);
export type AllowedCmsImageMimeType = z.infer<
  typeof AllowedCmsImageMimeTypeSchema
>;

export const RequestCmsAssetUploadUrlSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  mimeType: AllowedCmsImageMimeTypeSchema,
  sizeBytes: z.number().int().positive().max(15_728_640),
  altText: z.string().trim().max(240).nullable().optional(),
});
export type RequestCmsAssetUploadUrlInput = z.infer<
  typeof RequestCmsAssetUploadUrlSchema
>;

export const CompleteCmsAssetUploadSchema = z.object({
  uploadToken: z.string().trim().min(16).max(1024),
  altText: z.string().trim().max(240).nullable().optional(),
});
export type CompleteCmsAssetUploadInput = z.infer<
  typeof CompleteCmsAssetUploadSchema
>;

export interface CmsAssetUploadSessionDto {
  assetId: string;
  storagePath: string;
  uploadUrl: string;
  uploadMethod: "PUT";
  requiredHeaders: Record<string, string>;
  expiresInSeconds: number;
  uploadToken: string;
  publicUrl: string;
}


