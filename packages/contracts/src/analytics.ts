import { z } from "zod";

const ISO_DATE_OR_DT_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

export const AnalyticsQuerySchema = z.object({
  from: z
    .string()
    .trim()
    .refine((v) => ISO_DATE_OR_DT_RE.test(v) && Number.isFinite(Date.parse(v)), "Invalid ISO date")
    .optional(),
  to: z
    .string()
    .trim()
    .refine((v) => ISO_DATE_OR_DT_RE.test(v) && Number.isFinite(Date.parse(v)), "Invalid ISO date")
    .optional(),
  currencyCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  paymentMethod: z.enum(["all", "prepaid", "cod", "upi", "card", "netbanking"]).default("all"),
  categoryId: z.string().uuid().optional(),
  collectionId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type AnalyticsQueryInput = z.infer<typeof AnalyticsQuerySchema>;

export interface SalesAnalyticsSummaryDto {
  timezone: string;
  currency: string;
  availableCurrencies?: string[];
  fromDate: string;
  toDate: string;
  grossOrderValuePaise: number;
  capturedRevenuePaise: number;
  netRevenueAfterRefundsPaise: number;
  prepaidCapturedPaise: number;
  codPlacedValuePaise: number;
  codCollectedPaise: number;
  discountsPaise: number;
  refundsPaise: number;
  taxesPaise: number;
  shippingChargesPaise: number;
  totalOrdersCount: number;
  qualifyingOrdersCount: number;
  cancelledOrdersCount: number;
  averageOrderValuePaise: number;
  definitionsNote: string;
}

export interface SalesTimeSeriesPointDto {
  bucketDate: string;
  grossOrderValuePaise: number;
  capturedRevenuePaise: number;
  refundsPaise: number;
  orderCount: number;
}

export interface OrderAnalyticsBreakdownDto {
  totalOrders: number;
  pendingOrders: number;
  confirmedOrders: number;
  processingOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  shippedOrders: number;
  deliveredOrders: number;
  returnedOrders: number;
}

export interface ProductPerformanceRowDto {
  productId: string;
  skuBase: string;
  productName: string;
  categoryName: string;
  unitsSold: number;
  grossRevenuePaise: number;
  availableStock: number;
  reservedStock: number;
  status: string;
}

export interface CategorySalesBreakdownDto {
  categoryId: string;
  categoryName: string;
  unitsSold: number;
  grossRevenuePaise: number;
}

export interface CollectionSalesBreakdownDto {
  collectionId: string;
  collectionName: string;
  unitsSold: number;
  grossRevenuePaise: number;
}

export interface VariantPerformanceRowDto {
  variantId: string;
  sku: string;
  productName: string;
  size: string;
  color: string;
  unitsSold: number;
  grossRevenuePaise: number;
  availableStock: number;
  reservedStock: number;
}

export interface CustomerAnalyticsSummaryDto {
  newCustomers: number;
  returningCustomers: number;
  totalPurchasingCustomers: number;
  repeatPurchaseRatePct: number;
  averageCustomerSpendPaise: number;
  averageLifetimeValuePaise: number;
  segments: Array<{
    slug: string;
    name: string;
    memberCount: number;
  }>;
}

export interface InventoryAnalyticsSummaryDto {
  totalSkus: number;
  availableUnits: number;
  reservedUnits: number;
  lowStockVariantsCount: number;
  outOfStockVariantsCount: number;
  unverifiedVariantsCount: number;
  adjustmentsInRangeCount: number;
  recentMovements: Array<{
    id: string;
    sku: string;
    movementType: string;
    quantityDelta: number;
    resultingOnHand: number;
    reason: string;
    createdAt: string;
  }>;
}

export interface AnalyticsDashboardDto {
  sales: SalesAnalyticsSummaryDto;
  timeSeries: SalesTimeSeriesPointDto[];
  orders: OrderAnalyticsBreakdownDto;
  categories: CategorySalesBreakdownDto[];
  collections: CollectionSalesBreakdownDto[];
  customers: CustomerAnalyticsSummaryDto;
  inventory: InventoryAnalyticsSummaryDto;
}

