import { z } from "zod";
import { PG_INT_MAX, SizeOptionSchema } from "./common";

export const InventoryVerificationStatusSchema = z.enum([
  "unverified",
  "verified",
  "quarantined",
]);
export type InventoryVerificationStatus = z.infer<
  typeof InventoryVerificationStatusSchema
>;

export const InventoryMovementTypeSchema = z.enum([
  "opening_stock",
  "purchase_receipt",
  "manual_adjustment",
  "reservation",
  "reservation_release",
  "sale",
  "return_received",
  "return_restock",
  "damaged_stock",
  "stock_correction",
]);
export type InventoryMovementType = z.infer<typeof InventoryMovementTypeSchema>;

export const StockReservationStatusSchema = z.enum([
  "active",
  "released",
  "consumed",
  "expired",
  "failed",
]);
export type StockReservationStatus = z.infer<
  typeof StockReservationStatusSchema
>;

export const PublicAvailabilityStatusSchema = z.enum([
  "in_stock",
  "low_stock",
  "out_of_stock",
  "unavailable",
  "coming_soon",
]);
export type PublicAvailabilityStatus = z.infer<
  typeof PublicAvailabilityStatusSchema
>;

export const CartStatusSchema = z.enum([
  "active",
  "merged",
  "converted",
  "abandoned",
]);
export type CartStatus = z.infer<typeof CartStatusSchema>;

export const AdminInventoryFilterSchema = z.enum([
  "all",
  "low_stock",
  "out_of_stock",
  "unverified",
  "verified",
]);
export type AdminInventoryFilter = z.infer<typeof AdminInventoryFilterSchema>;

export const inventoryQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: AdminInventoryFilterSchema.default("all"),
  category: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});
export type InventoryQueryInput = z.infer<typeof inventoryQuerySchema>;

export const inventoryMovementsQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  variantId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  movementType: InventoryMovementTypeSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type InventoryMovementsQueryInput = z.infer<
  typeof inventoryMovementsQuerySchema
>;

export const inventoryReservationsQuerySchema = z.object({
  status: StockReservationStatusSchema.optional(),
  variantId: z.string().uuid().optional(),
  cartId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type InventoryReservationsQueryInput = z.infer<
  typeof inventoryReservationsQuerySchema
>;

export const AllowedAdminAdjustmentTypeSchema = z.enum([
  "manual_adjustment",
  "purchase_receipt",
  "damaged_stock",
  "stock_correction",
  "return_received",
  "return_restock",
]);
export type AllowedAdminAdjustmentType = z.infer<
  typeof AllowedAdminAdjustmentTypeSchema
>;

export const adjustInventorySchema = z
  .object({
    variantId: z.string().uuid(),
    movementType: AllowedAdminAdjustmentTypeSchema.default("manual_adjustment"),
    quantityDelta: z
      .number()
      .int()
      .min(-PG_INT_MAX)
      .max(PG_INT_MAX)
      .refine((v) => v !== 0, "quantityDelta must be non-zero"),
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
    referenceType: z.string().trim().max(60).nullable().optional(),
    referenceId: z.string().trim().max(120).nullable().optional(),
    inspectionApproved: z.boolean().optional(),
  })
  .strict();
export type AdjustInventoryInput = z.infer<typeof adjustInventorySchema>;

export const bulkAdjustInventorySchema = z
  .object({
    items: z
      .array(
        z
          .object({
            variantId: z.string().uuid().optional(),
            sku: z.string().trim().min(2).max(80).optional(),
            movementType: AllowedAdminAdjustmentTypeSchema.optional(),
            quantityDelta: z
              .number()
              .int()
              .refine((v) => v !== 0, "quantityDelta must be non-zero"),
            reason: z.string().trim().min(3).max(500).optional(),
            referenceType: z.string().trim().max(60).nullable().optional(),
            referenceId: z.string().trim().max(120).nullable().optional(),
            inspectionApproved: z.boolean().optional(),
          })
          .strict()
          .refine(
            (item) => Boolean(item.variantId || item.sku),
            "Either variantId or sku is required per line item",
          ),
      )
      .min(1)
      .max(200),
    defaultMovementType:
      AllowedAdminAdjustmentTypeSchema.default("manual_adjustment"),
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
  })
  .strict();
export type BulkAdjustInventoryInput = z.infer<
  typeof bulkAdjustInventorySchema
>;

export const openingStockImportSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            variantId: z.string().uuid().optional(),
            sku: z.string().trim().min(2).max(80).optional(),
            quantity: z.number().int().min(-PG_INT_MAX).max(PG_INT_MAX),
            lowStockThreshold: z.number().int().min(0).max(500).nullable().optional(),
            comingSoon: z.boolean().optional(),
            reason: z.string().trim().max(500).optional(),
          })
          .strict()
          .refine(
            (item) => Boolean(item.variantId || item.sku),
            "Either variantId or sku is required per line item",
          ),
      )
      .min(1)
      .max(500),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
    dryRun: z.boolean().default(false),
    reason: z
      .string()
      .trim()
      .min(3)
      .max(500)
      .default("Initial showroom opening stock import"),
  })
  .strict();
export type OpeningStockImportInput = z.infer<typeof openingStockImportSchema>;

export const verifyInventorySchema = z
  .object({
    items: z
      .array(
        z
          .object({
            variantId: z.string().uuid().optional(),
            sku: z.string().trim().min(2).max(80).optional(),
            confirmedOnHandQty: z.number().int().min(0).max(PG_INT_MAX).optional(),
          })
          .strict()
          .refine(
            (item) => Boolean(item.variantId || item.sku),
            "Either variantId or sku is required",
          ),
      )
      .min(1)
      .max(200),
    idempotencyKey: z.string().trim().min(8).max(160).optional(),
    notes: z
      .string()
      .trim()
      .min(3)
      .max(500)
      .default("Showroom physical stocktake verification completed"),
  })
  .strict();
export type VerifyInventoryInput = z.infer<typeof verifyInventorySchema>;

export const updateInventoryThresholdSchema = z
  .object({
    lowStockThreshold: z.number().int().min(0).max(500).nullable().optional(),
    isTracked: z.boolean().optional(),
    comingSoon: z.boolean().optional(),
  })
  .strict();
export type UpdateInventoryThresholdInput = z.infer<
  typeof updateInventoryThresholdSchema
>;

export const createReservationSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            variantId: z.string().uuid(),
            quantity: z.number().int().min(1).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(50),
    idempotencyKey: z.string().trim().min(8).max(160),
    customerId: z.string().uuid().nullable().optional(),
    cartId: z.string().uuid().nullable().optional(),
    checkoutReference: z.string().trim().max(120).nullable().optional(),
  })
  .strict();
export type CreateReservationInput = z.infer<typeof createReservationSchema>;

export const checkAvailabilitySchema = z
  .object({
    variantIds: z.array(z.string().uuid()).min(1).max(100),
  })
  .strict();
export type CheckAvailabilityInput = z.infer<typeof checkAvailabilitySchema>;

export const addCartItemSchema = z
  .object({
    productId: z.string().uuid().optional(),
    slug: z.string().trim().min(2).max(160).optional(),
    variantId: z.string().uuid().optional(),
    size: SizeOptionSchema.optional(),
    quantity: z.number().int().min(1).max(10).default(1),
    customMeasurements: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .refine(
    (data) => Boolean(data.variantId || data.productId || data.slug),
    "variantId, productId, or slug is required",
  );
export type AddCartItemInput = z.infer<typeof addCartItemSchema>;

export const updateCartItemSchema = z
  .object({
    quantity: z.number().int().min(0).max(10),
    customMeasurements: z.string().trim().max(500).nullable().optional(),
  })
  .strict();
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>;

export const mergeCartSchema = z
  .object({
    guestToken: z.string().trim().min(16).max(256).optional(),
  })
  .strict();
export type MergeCartInput = z.infer<typeof mergeCartSchema>;

export const addWishlistItemSchema = z
  .object({
    productId: z.string().uuid().optional(),
    slug: z.string().trim().min(2).max(160).optional(),
  })
  .strict()
  .refine(
    (data) => Boolean(data.productId || data.slug),
    "productId or slug is required",
  );
export type AddWishlistItemInput = z.infer<typeof addWishlistItemSchema>;

export const moveWishlistToCartSchema = z
  .object({
    variantId: z.string().uuid().optional(),
    size: SizeOptionSchema.optional(),
    quantity: z.number().int().min(1).max(10).default(1),
    customMeasurements: z.string().trim().max(500).nullable().optional(),
  })
  .strict();
export type MoveWishlistToCartInput = z.infer<
  typeof moveWishlistToCartSchema
>;

export interface PublicVariantAvailabilityDto {
  variantId: string;
  productId: string;
  sku: string;
  size: string;
  colourName: string;
  availabilityStatus: PublicAvailabilityStatus;
  purchasable: boolean;
}

export interface PublicProductAvailabilityDto {
  productId: string;
  slug: string;
  availabilityStatus: PublicAvailabilityStatus;
  purchasable: boolean;
  variants: PublicVariantAvailabilityDto[];
}

export interface InventoryBalanceAdminDto {
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  productStatus: "active" | "draft" | "archived";
  primaryImageUrl: string | null;
  sku: string;
  size: string;
  colourName: string;
  colourHex: string | null;
  fabric: string | null;
  variantStatus: "active" | "out_of_stock" | "discontinued";
  unitPricePaise: number;
  onHandQty: number;
  reservedQty: number;
  availableQty: number;
  soldQty: number;
  returnedQty: number;
  lowStockThreshold: number | null;
  effectiveThreshold: number;
  verificationStatus: InventoryVerificationStatus;
  isTracked: boolean;
  comingSoon: boolean;
  publicAvailability: PublicAvailabilityStatus;
  verifiedAt: string | null;
  verifiedByStaffId: string | null;
  version: number;
  lastStockUpdateAt: string;
  updatedAt: string;
}

export interface InventoryOverviewSummaryDto {
  totalSkus: number;
  verifiedSkus: number;
  unverifiedSkus: number;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  totalSold: number;
  totalReturned: number;
  lowStockCount: number;
  outOfStockCount: number;
  retailValuationPaise: number;
}

export interface InventoryMovementAdminDto {
  id: string;
  productId: string;
  productName: string;
  variantId: string;
  sku: string;
  variantLabel: string;
  movementType: InventoryMovementType;
  quantityChange: number;
  previousBalance: number;
  resultingBalance: number;
  previousOnHand: number;
  resultingOnHand: number;
  previousReserved: number;
  resultingReserved: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  idempotencyKey: string;
  inspectionApproved: boolean | null;
  actorType: string;
  actorStaffId: string | null;
  actorLabel: string | null;
  createdAt: string;
}

export interface OpeningStockImportErrorDto {
  rowIndex: number;
  identifier: string;
  code:
    | "DUPLICATE_SKU"
    | "INVALID_VARIANT"
    | "NEGATIVE_QUANTITY"
    | "ALREADY_VERIFIED"
    | "BELOW_RESERVED";
  message: string;
}

export interface OpeningStockImportReportDto {
  dryRun: boolean;
  idempotencyKey: string;
  totalRows: number;
  appliedCount: number;
  skippedCount: number;
  duplicateSkus: string[];
  invalidSkus: string[];
  errors: OpeningStockImportErrorDto[];
  importedItems: Array<{
    variantId: string;
    sku: string;
    onHandQty: number;
    verificationStatus: InventoryVerificationStatus;
  }>;
}

export interface StockReservationAdminDto {
  id: string;
  reservationGroupId: string;
  variantId: string;
  sku: string;
  productId: string;
  productName: string;
  quantity: number;
  customerId: string | null;
  cartId: string | null;
  checkoutReference: string | null;
  idempotencyKey: string;
  status: StockReservationStatus;
  failureReason: string | null;
  expiresAt: string;
  createdAt: string;
  releasedAt: string | null;
  consumedAt: string | null;
}

export interface StoreCartItemDto {
  id: string;
  productId: string;
  variantId: string;
  slug: string;
  sku: string;
  name: string;
  imageUrl: string | null;
  size: string;
  colourName: string;
  colourHex: string | null;
  fabric: string | null;
  quantity: number;
  customMeasurements: string | null;
  unitPricePaise: number;
  compareAtPricePaise: number | null;
  lineTotalPaise: number;
  shippingSurchargeMinor?: number;
  availableInMarket?: boolean;
  availabilityStatus: PublicAvailabilityStatus;
  purchasable: boolean;
  availabilityMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoreCartDto {
  ownerKind: "customer" | "guest";
  currencyCode: string;
  marketCode?: string;
  currencyMinorUnit?: number;
  locale?: string;
  items: StoreCartItemDto[];
  itemCount: number;
  subtotalPaise: number;
  unavailableItemsCount: number;
  hasUnavailableItems: boolean;
  updatedAt: string | null;
}

export interface StoreWishlistItemDto {
  id: string;
  productId: string;
  slug: string;
  skuBase: string;
  name: string;
  imageUrl: string | null;
  fabric: string | null;
  colourName: string;
  colourHex: string | null;
  sellingPricePaise: number;
  compareAtPricePaise: number | null;
  currencyCode?: string;
  marketCode?: string;
  currencyMinorUnit?: number;
  locale?: string;
  availableInMarket?: boolean;
  sizes: string[];
  defaultVariantId: string | null;
  availabilityStatus: PublicAvailabilityStatus;
  purchasable: boolean;
  addedAt: string;
}

export interface StoreWishlistDto {
  ownerKind: "customer" | "guest";
  items: StoreWishlistItemDto[];
  totalCount: number;
}

export const BackInStockAlertStatusSchema = z.enum([
  "active",
  "notified",
  "cancelled",
]);
export type BackInStockAlertStatus = z.infer<
  typeof BackInStockAlertStatusSchema
>;

export const AdminBackInStockAlertsQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: BackInStockAlertStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type AdminBackInStockAlertsQueryInput = z.infer<
  typeof AdminBackInStockAlertsQuerySchema
>;

export const NotifyBackInStockAlertsSchema = z
  .object({
    alertIds: z.array(z.string().uuid()).min(1).max(200).optional(),
    variantId: z.string().uuid().optional(),
    notifyAllReady: z.boolean().optional(),
  })
  .strict()
  .refine(
    (v) => Boolean(v.alertIds?.length || v.variantId || v.notifyAllReady),
    "Provide alertIds, variantId, or notifyAllReady: true",
  );
export type NotifyBackInStockAlertsInput = z.infer<
  typeof NotifyBackInStockAlertsSchema
>;

export interface BackInStockAlertAdminDto {
  id: string;
  productId: string;
  productSlug: string;
  productName: string;
  variantId: string;
  sku: string;
  size: string;
  colourName: string;
  email: string;
  status: BackInStockAlertStatus;
  availableQty: number;
  verificationStatus: InventoryVerificationStatus;
  publicAvailability: PublicAvailabilityStatus;
  purchasable: boolean;
  createdAt: string;
  notifiedAt: string | null;
  updatedAt: string;
}

export interface BackInStockAlertsSummaryDto {
  activeCount: number;
  readyToNotifyCount: number;
  notifiedCount: number;
  cancelledCount: number;
}

export interface NotifyBackInStockAlertsResponseDto {
  notifiedCount: number;
  skippedNotPurchasableCount: number;
  alertIds: string[];
  emailChannelReady: boolean;
  message: string;
}

