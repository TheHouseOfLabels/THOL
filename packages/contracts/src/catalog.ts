import { z } from "zod";
import { isSafeMediaUrl, PG_INT_MAX, SizeOptionSchema } from "./common";
import type { PublicAvailabilityStatus } from "./inventory";

export const ProductStatusSchema = z.enum(["active", "draft", "archived"]);
export type ProductStatus = z.infer<typeof ProductStatusSchema>;

export const VariantStatusSchema = z.enum([
  "active",
  "out_of_stock",
  "discontinued",
]);
export type VariantStatus = z.infer<typeof VariantStatusSchema>;

export const CategoryGroupSchema = z.enum(["silhouettes", "edits"]);
export type CategoryGroup = z.infer<typeof CategoryGroupSchema>;

export const MediaKindSchema = z.enum(["image", "video"]);
export type MediaKind = z.infer<typeof MediaKindSchema>;

export const MediaUploadStatusSchema = z.enum(["pending", "ready", "failed"]);
export type MediaUploadStatus = z.infer<typeof MediaUploadStatusSchema>;

export const AllowedMediaMimeTypeSchema = z.enum([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "video/mp4",
]);
export type AllowedMediaMimeType = z.infer<typeof AllowedMediaMimeTypeSchema>;

export const RedirectEntityTypeSchema = z.enum([
  "product",
  "category",
  "collection",
  "page",
]);
export type RedirectEntityType = z.infer<typeof RedirectEntityTypeSchema>;

export const CollectionSelectionModeSchema = z.enum(["manual", "automated"]);
export type CollectionSelectionMode = z.infer<
  typeof CollectionSelectionModeSchema
>;

export const ProductSortSchema = z.enum([
  "featured",
  "newest",
  "updated",
  "price_asc",
  "price_desc",
  "name_asc",
]);
export type ProductSortOption = z.infer<typeof ProductSortSchema>;

export const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const SafeCatalogUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine(isSafeMediaUrl, "URL must be a single-slash relative path (/...), https://, or localhost http://");

export const createCategorySchema = z.object({
  slug: z.string().trim().min(2).max(120).regex(slugRegex),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  imageUrl: SafeCatalogUrlSchema.nullable().optional(),
  parentId: z.string().uuid().nullable().optional(),
  groupType: CategoryGroupSchema.default("silhouettes"),
  displayOrder: z.number().int().min(0).max(PG_INT_MAX).default(0),
  isVisible: z.boolean().default(true),
  legacyTermId: z.string().trim().max(80).nullable().optional(),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = createCategorySchema.partial();
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;

export const reorderCategoriesSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        displayOrder: z.number().int().min(0).max(PG_INT_MAX),
      }),
    )
    .min(1)
    .max(200),
});
export type ReorderCategoriesInput = z.infer<typeof reorderCategoriesSchema>;

export const createCollectionSchema = z.object({
  slug: z.string().trim().min(2).max(120).regex(slugRegex),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  bannerImageUrl: SafeCatalogUrlSchema.nullable().optional(),
  thumbnailUrl: SafeCatalogUrlSchema.nullable().optional(),
  selectionMode: CollectionSelectionModeSchema.default("manual"),
  automationRules: z.record(z.unknown()).nullable().optional(),
  isFeatured: z.boolean().default(false),
  isPublished: z.boolean().default(false),
  displayOrder: z.number().int().min(0).max(PG_INT_MAX).default(0),
});
export type CreateCollectionInput = z.infer<typeof createCollectionSchema>;

export const updateCollectionSchema = createCollectionSchema.partial();
export type UpdateCollectionInput = z.infer<typeof updateCollectionSchema>;

export const assignCollectionProductsSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        sortOrder: z.number().int().min(0).max(PG_INT_MAX).default(0),
      }),
    )
    .max(500),
});
export type AssignCollectionProductsInput = z.infer<
  typeof assignCollectionProductsSchema
>;

export const createProductVariantSchema = z.object({
  sku: z.string().trim().min(2).max(80),
  size: SizeOptionSchema,
  colourName: z.string().trim().min(1).max(80),
  colourHex: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/)
    .nullable()
    .optional(),
  fabric: z.string().trim().max(120).nullable().optional(),
  style: z.string().trim().max(120).nullable().optional(),
  priceOverridePaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  variantImageId: z.string().uuid().nullable().optional(),
  isCustomTailoring: z.boolean().default(false),
  status: VariantStatusSchema.default("active"),
  displayOrder: z.number().int().min(0).max(PG_INT_MAX).default(0),
});
export type CreateProductVariantInput = z.infer<
  typeof createProductVariantSchema
>;

export const updateProductVariantSchema = createProductVariantSchema.partial();
export type UpdateProductVariantInput = z.infer<
  typeof updateProductVariantSchema
>;

export const createProductMediaSchema = z.object({
  variantId: z.string().uuid().nullable().optional(),
  storageBucket: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .default("public-catalog-media"),
  storagePath: z.string().trim().min(1).max(500),
  publicUrl: SafeCatalogUrlSchema,
  altText: z.string().trim().max(250).nullable().optional(),
  mediaKind: MediaKindSchema.default("image"),
  mimeType: AllowedMediaMimeTypeSchema.optional(),
  fileSizeBytes: z.number().int().positive().max(52_428_800).optional(),
  widthPx: z.number().int().positive().max(12000).nullable().optional(),
  heightPx: z.number().int().positive().max(12000).nullable().optional(),
  contentHash: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/i)
    .nullable()
    .optional(),
  assetVersion: z.number().int().min(1).default(1),
  versionTag: z.string().trim().max(40).default("v1"),
  isPrimary: z.boolean().default(false),
  displayOrder: z.number().int().min(0).default(0),
});
export type CreateProductMediaInput = z.infer<typeof createProductMediaSchema>;

export const requestMediaUploadUrlSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  replacingMediaId: z.string().uuid().nullable().optional(),
  filename: z.string().trim().min(1).max(200),
  mimeType: AllowedMediaMimeTypeSchema,
  sizeBytes: z.number().int().positive().max(52_428_800),
  altText: z.string().trim().max(250).nullable().optional(),
  isPrimary: z.boolean().default(false),
  bucket: z.literal("public-catalog-media").default("public-catalog-media"),
});
export type RequestMediaUploadUrlInput = z.infer<
  typeof requestMediaUploadUrlSchema
>;

export const completeMediaUploadSchema = z.object({
  mediaId: z.string().uuid(),
  altText: z.string().trim().max(250).nullable().optional(),
  isPrimary: z.boolean().optional(),
  widthPx: z.number().int().positive().max(12000).optional(),
  heightPx: z.number().int().positive().max(12000).optional(),
  sha256: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/i)
    .optional(),
  fileSizeBytes: z.number().int().positive().max(52_428_800).optional(),
  fileBase64: z.string().min(4).max(15_000_000).optional(),
});
export type CompleteMediaUploadInput = z.infer<
  typeof completeMediaUploadSchema
>;

export const reorderProductMediaSchema = z.object({
  mediaIds: z.array(z.string().uuid()).min(1).max(30),
});
export type ReorderProductMediaInput = z.infer<
  typeof reorderProductMediaSchema
>;

export const createProductBaseSchema = z.object({
  slug: z.string().trim().min(2).max(160).regex(slugRegex),
  skuBase: z.string().trim().min(2).max(80),
  name: z.string().trim().min(2).max(200),
  subtitle: z.string().trim().max(260).nullable().optional(),
  shortDescription: z.string().trim().max(600).nullable().optional(),
  description: z.string().trim().min(1).max(10000),
  brand: z.string().trim().min(1).max(120).default("The House Of Labels"),
  productType: z.string().trim().min(1).max(100).default("Couture"),
  mainCategoryId: z.string().uuid(),
  subcategoryId: z.string().uuid().nullable().optional(),
  additionalCategoryIds: z.array(z.string().uuid()).default([]),
  collectionIds: z.array(z.string().uuid()).default([]),
  taxClassId: z.string().uuid().nullable().optional(),
  status: ProductStatusSchema.default("draft"),
  sellingPricePaise: z.number().int().min(0).max(PG_INT_MAX),
  compareAtPricePaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  costPricePaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  fabric: z.string().trim().max(120).nullable().optional(),
  craftsmanshipNotes: z.string().trim().max(2000).nullable().optional(),
  blouseNote: z.string().trim().max(1000).nullable().optional(),
  stylingTip: z.string().trim().max(1000).nullable().optional(),
  componentsCount: z.string().trim().max(60).nullable().optional(),
  careInstructions: z.string().trim().max(1000).nullable().optional(),
  weightGrams: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  lengthCm: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  widthCm: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  heightCm: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  isCustomTailoringEnabled: z.boolean().default(false),
  customTailoringSurchargePaise: z.number().int().min(0).max(PG_INT_MAX).default(0),
  customTailoringLeadDays: z.number().int().positive().max(180).nullable().optional(),
  returnEligible: z.boolean().default(true),
  codEligible: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
  isBestseller: z.boolean().default(false),
  isNewArrival: z.boolean().default(false),
  hasLookbookReel: z.boolean().default(false),
  swatchGroupKey: z.string().trim().max(120).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(60)).default([]),
  seoTitle: z.string().trim().max(160).nullable().optional(),
  seoDescription: z.string().trim().max(320).nullable().optional(),
  socialImageUrl: SafeCatalogUrlSchema.nullable().optional(),
  legacyWooId: z.number().int().positive().max(PG_INT_MAX).nullable().optional(),
  legacySlug: z
    .string()
    .trim()
    .max(200)
    .regex(/^[a-zA-Z0-9/_-]+$/, "Invalid legacy slug characters")
    .nullable()
    .optional(),
  variants: z.array(createProductVariantSchema).max(100).optional(),
});

export const createProductSchema = createProductBaseSchema.superRefine((v, ctx) => {
  if (
    v.compareAtPricePaise !== null &&
    v.compareAtPricePaise !== undefined &&
    v.compareAtPricePaise < v.sellingPricePaise
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["compareAtPricePaise"],
      message: "compareAtPricePaise must be greater than or equal to sellingPricePaise",
    });
  }
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = createProductBaseSchema
  .omit({ variants: true })
  .partial()
  .superRefine((v, ctx) => {
    if (
      v.sellingPricePaise !== undefined &&
      v.compareAtPricePaise !== null &&
      v.compareAtPricePaise !== undefined &&
      v.compareAtPricePaise < v.sellingPricePaise
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["compareAtPricePaise"],
        message: "compareAtPricePaise must be greater than or equal to sellingPricePaise",
      });
    }
  });
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const bulkProductStatusSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200),
  status: ProductStatusSchema,
});
export type BulkProductStatusInput = z.infer<typeof bulkProductStatusSchema>;

export const productListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  categories: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => {
      const list = Array.isArray(val) ? val : [val];
      return list
        .flatMap((entry) => entry.split(","))
        .map((s) => s.trim())
        .filter(Boolean);
    })
    .pipe(z.array(z.string().max(120)).max(20))
    .optional(),
  collection: z.string().trim().max(120).optional(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  status: ProductStatusSchema.optional(),
  size: SizeOptionSchema.optional(),
  sizes: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => {
      const list = Array.isArray(val) ? val : [val];
      return list
        .flatMap((entry) => entry.split(","))
        .map((s) => s.trim())
        .filter(Boolean);
    })
    .pipe(z.array(SizeOptionSchema).max(12))
    .optional(),
  inStockOnly: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .optional(),
  color: z.string().trim().max(80).optional(),
  colors: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => {
      const list = Array.isArray(val) ? val : [val];
      return list
        .flatMap((entry) => entry.split(","))
        .map((s) => s.trim())
        .filter(Boolean);
    })
    .pipe(z.array(z.string().max(80)).max(12))
    .optional(),
  fabric: z.string().trim().max(120).optional(),
  fabrics: z
    .union([z.string(), z.array(z.string())])
    .transform((val) => {
      const list = Array.isArray(val) ? val : [val];
      return list
        .flatMap((entry) => entry.split(","))
        .map((s) => s.trim())
        .filter(Boolean);
    })
    .pipe(z.array(z.string().max(120)).max(12))
    .optional(),
  minPricePaise: z.coerce.number().int().min(0).max(PG_INT_MAX).optional(),
  maxPricePaise: z.coerce.number().int().min(0).max(PG_INT_MAX).optional(),
  isFeatured: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .optional(),
  isNewArrival: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .optional(),
  sort: ProductSortSchema.default("featured"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
}).superRefine((v, ctx) => {
  if (
    v.minPricePaise !== undefined &&
    v.maxPricePaise !== undefined &&
    v.maxPricePaise < v.minPricePaise
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["maxPricePaise"],
      message: "maxPricePaise must be greater than or equal to minPricePaise",
    });
  }
});
export type ProductListQueryInput = z.infer<typeof productListQuerySchema>;

export const createStockAlertSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid(),
  email: z.string().trim().email().max(320),
});
export type CreateStockAlertInput = z.infer<typeof createStockAlertSchema>;

export interface StockAlertResponseDto {
  id: string;
  productId: string;
  variantId: string;
  email: string;
  status: "active" | "notified" | "cancelled";
  alreadySubscribed: boolean;
  message: string;
}

export interface ResponsiveVariantsDto {
  thumb320?: string;
  card640?: string;
  detail1200?: string;
  webpPrimary?: string;
}

export interface CategoryDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  parentId: string | null;
  groupType: CategoryGroup;
  displayOrder: number;
  isVisible: boolean;
  legacyTermId: string | null;
  activeProductCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  bannerImageUrl: string | null;
  thumbnailUrl: string | null;
  selectionMode: CollectionSelectionMode;
  automationRules: Record<string, unknown> | null;
  isFeatured: boolean;
  isPublished: boolean;
  displayOrder: number;
  productIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductMediaDto {
  id: string;
  productId: string;
  variantId: string | null;
  storageBucket: string;
  storagePath: string;
  publicUrl: string;
  altText: string | null;
  mediaKind: MediaKind;
  uploadStatus: MediaUploadStatus;
  mimeType: string | null;
  fileSizeBytes: number | null;
  widthPx: number | null;
  heightPx: number | null;
  contentHash: string | null;
  assetVersion: number;
  responsiveVariants: ResponsiveVariantsDto;
  versionTag: string;
  isPrimary: boolean;
  displayOrder: number;
}

export interface ProductVariantDto {
  id: string;
  productId: string;
  sku: string;
  size: string;
  colourName: string;
  colourHex: string | null;
  fabric: string | null;
  style: string | null;
  priceOverridePaise: number | null;
  variantImageId: string | null;
  isCustomTailoring: boolean;
  status: VariantStatus;
  displayOrder: number;
  availabilityStatus?: PublicAvailabilityStatus;
  purchasable?: boolean;
  ratingAvg?: number | null;
  reviewCount?: number;
}

export interface ProductSwatchSiblingDto {
  slug: string;
  colourName: string;
  colourHex: string | null;
}

/**
 * Public catalog representation of a product.
 * Intentionally excludes internal `costPricePaise`, `legacyWooId`, and audit fields.
 */
export interface ProductPublicDto {
  id: string;
  slug: string;
  skuBase: string;
  name: string;
  subtitle: string | null;
  shortDescription: string | null;
  description: string;
  brand: string;
  productType: string;
  mainCategoryId: string;
  mainCategorySlug: string;
  mainCategoryName: string;
  subcategoryId: string | null;
  categorySlugs: string[];
  categoryNames: string[];
  collectionSlugs: string[];
  sellingPricePaise: number;
  compareAtPricePaise: number | null;
  marketCode?: string;
  currencyCode?: string;
  currencyMinorUnit?: number;
  locale?: string;
  shippingSurchargeMinor?: number;
  availableInMarket?: boolean;
  standardShippingFeeMinor?: number | null;
  freeShippingThresholdMinor?: number | null;
  dutiesMode?: "ddu" | "ddp" | "unconfigured";
  dutiesNoticeText?: string | null;
  fabric: string | null;
  craftsmanshipNotes: string | null;
  blouseNote: string | null;
  stylingTip: string | null;
  componentsCount: string | null;
  careInstructions: string | null;
  isCustomTailoringEnabled: boolean;
  customTailoringSurchargePaise: number;
  customTailoringLeadDays: number | null;
  isFeatured: boolean;
  isBestseller: boolean;
  isNewArrival: boolean;
  hasLookbookReel: boolean;
  swatchGroupKey: string | null;
  swatches: ProductSwatchSiblingDto[];
  tags: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  socialImageUrl: string | null;
  variants: ProductVariantDto[];
  media: ProductMediaDto[];
  availabilityStatus?: PublicAvailabilityStatus;
  purchasable?: boolean;
  ratingAvg?: number | null;
  reviewCount?: number;
}

/**
 * Administrative representation including restricted fields (`costPricePaise` gated by permission, `status`, audit timestamps).
 */
export interface ProductAdminDto extends ProductPublicDto {
  taxClassId: string | null;
  status: ProductStatus;
  returnEligible: boolean;
  codEligible: boolean;
  costPricePaise?: number | null;
  additionalCategoryIds: string[];
  collectionIds: string[];
  weightGrams: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  legacyWooId: number | null;
  legacySlug: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RedirectResolveResponseDto {
  legacyPath: string;
  targetPath: string;
  statusCode: number;
  entityType: RedirectEntityType;
  entityId: string | null;
}

export const createLegacyRedirectSchema = z.object({
  legacyPath: z
    .string()
    .trim()
    .min(2)
    .max(500)
    .refine(
      (v) => v.startsWith("/") && !v.startsWith("//") && !v.includes("\\"),
      "Legacy path must be a single-slash relative path",
    ),
  targetPath: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(
      (v) => v.startsWith("/") && !v.startsWith("//") && !v.includes("\\"),
      "Target path must be a single-slash relative path",
    ),
  statusCode: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]).default(301),
  entityType: RedirectEntityTypeSchema.default("page"),
  entityId: z.string().uuid().nullable().optional(),
});
export type CreateLegacyRedirectInput = z.infer<typeof createLegacyRedirectSchema>;

export interface LegacyRedirectDto extends RedirectResolveResponseDto {
  id: string;
  createdAt: string;
}

export interface MediaUploadSessionDto {
  mediaId: string;
  storageBucket: string;
  storagePath: string;
  assetVersion: number;
  uploadUrl: string;
  uploadMethod: "PUT";
  requiredHeaders: Record<string, string>;
  expiresInSeconds: number;
  publicUrl: string;
}
