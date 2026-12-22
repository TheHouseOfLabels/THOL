import { z } from "zod";
import { isSafeRegexPattern, PG_INT_MAX } from "./common";

export const IsoCountryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, "Use a 2-letter ISO-3166-1 country code (e.g. IN, US, CA, AU)");

export const IsoCurrencyCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter ISO-4217 currency code (e.g. INR, USD, CAD, AUD)");

export const MarketSettlementModeSchema = z.enum([
  "native_currency",
  "inr_equivalent",
]);
export type MarketSettlementMode = z.infer<typeof MarketSettlementModeSchema>;

export const MarketTaxRegimeSchema = z.enum([
  "domestic_gst",
  "export_zero_rated",
  "export_with_igst",
  "custom_market_tax",
  "unconfigured",
]);
export type MarketTaxRegime = z.infer<typeof MarketTaxRegimeSchema>;

export const MarketDutiesModeSchema = z.enum(["ddu", "ddp", "unconfigured"]);
export type MarketDutiesMode = z.infer<typeof MarketDutiesModeSchema>;

export const MarketShippingCalculationModeSchema = z.enum([
  "flat",
  "weight_tier",
  "flat_plus_surcharge",
]);
export type MarketShippingCalculationMode = z.infer<
  typeof MarketShippingCalculationModeSchema
>;

export const MarketShippingMethodSchema = z.enum(["standard", "expedited"]);
export type MarketShippingMethod = z.infer<typeof MarketShippingMethodSchema>;

export const createMarketSchema = z.object({
  countryCode: IsoCountryCodeSchema,
  countryName: z.string().trim().min(2).max(80),
  currencyCode: IsoCurrencyCodeSchema,
  currencyMinorUnit: z.number().int().min(0).max(3).default(2),
  locale: z
    .string()
    .trim()
    .regex(/^[a-z]{2}(?:-[A-Z]{2})?$/, "Use a BCP-47 locale like en-US, en-IN, en-CA")
    .default("en-US"),
  defaultVisibleForNewProducts: z.boolean().default(false),
  displayOrder: z.number().int().min(0).max(PG_INT_MAX).default(10),
  allowedPaymentMethods: z
    .array(z.string().trim().min(2).max(24))
    .min(1)
    .default(["card"]),
  codEnabled: z.boolean().default(false),
  codMaxOrderMinor: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  codFeeMinor: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  settlementMode: MarketSettlementModeSchema.default("native_currency"),
  postalCodeLabel: z.string().trim().min(2).max(40).default("Postal Code"),
  postalCodeRequired: z.boolean().default(true),
  postalCodeRegex: z
    .string()
    .trim()
    .max(160)
    .refine(isSafeRegexPattern, "Unsafe or invalid postalCodeRegex pattern")
    .nullable()
    .optional(),
  taxRegime: MarketTaxRegimeSchema.default("unconfigured"),
  dutiesMode: MarketDutiesModeSchema.default("unconfigured"),
  dutiesNoticeText: z.string().trim().max(600).nullable().optional(),
  shippingPolicyConfigured: z.boolean().default(false),
  shippingCalculationMode:
    MarketShippingCalculationModeSchema.default("flat_plus_surcharge"),
  returnPolicyConfigured: z.boolean().default(false),
  returnWindowDays: z.number().int().min(0).max(180).nullable().optional(),
  exchangeEnabled: z.boolean().default(false),
  reverseShippingFeeMinor: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  manualFxToInr: z.number().positive().max(10000).nullable().optional(),
});
export type CreateMarketInput = z.infer<typeof createMarketSchema>;

export const updateMarketSchema = createMarketSchema
  .omit({ countryCode: true })
  .partial()
  .extend({
    isActive: z.boolean().optional(),
  });
export type UpdateMarketInput = z.infer<typeof updateMarketSchema>;

export const upsertMarketShippingRateSchema = z
  .object({
    id: z.string().uuid().optional(),
    method: MarketShippingMethodSchema,
    label: z.string().trim().max(80).nullable().optional(),
    regionCodes: z.array(z.string().trim().min(1).max(20)).nullable().optional(),
    minWeightGrams: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
    maxWeightGrams: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
    feeMinor: z.number().int().min(0).max(PG_INT_MAX),
    freeShippingThresholdMinor: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
    estimatedTransitLabel: z.string().trim().max(120).nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (
      v.minWeightGrams !== null &&
      v.minWeightGrams !== undefined &&
      v.maxWeightGrams !== null &&
      v.maxWeightGrams !== undefined &&
      v.maxWeightGrams < v.minWeightGrams
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxWeightGrams"],
        message: "maxWeightGrams must be >= minWeightGrams",
      });
    }
  });
export type UpsertMarketShippingRateInput = z.infer<
  typeof upsertMarketShippingRateSchema
>;

export const upsertProductMarketPriceRowSchema = z
  .object({
    countryCode: IsoCountryCodeSchema,
    isVisible: z.boolean().default(false),
    sellingPriceMinor: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
    compareAtPriceMinor: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
    shippingSurchargeMinor: z.number().int().min(0).max(PG_INT_MAX).default(0),
    customTailoringSurchargeMinor: z.number().int().min(0).max(PG_INT_MAX).default(0),
  })
  .superRefine((v, ctx) => {
    if (
      v.isVisible &&
      (v.sellingPriceMinor === null || v.sellingPriceMinor === undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sellingPriceMinor"],
        message:
          "A custom selling price is required before showing a product in this country.",
      });
    }
    if (
      v.compareAtPriceMinor !== null &&
      v.compareAtPriceMinor !== undefined &&
      (v.sellingPriceMinor === null ||
        v.sellingPriceMinor === undefined ||
        v.compareAtPriceMinor < v.sellingPriceMinor)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["compareAtPriceMinor"],
        message: "Compare-at price must be greater than or equal to selling price.",
      });
    }
  });
export type UpsertProductMarketPriceRowInput = z.infer<
  typeof upsertProductMarketPriceRowSchema
>;

export const saveProductMarketPricesSchema = z.object({
  entries: z.array(upsertProductMarketPriceRowSchema).min(1).max(100),
});
export type SaveProductMarketPricesInput = z.infer<
  typeof saveProductMarketPricesSchema
>;

export const bulkMarketPriceImportRowSchema = z
  .object({
    skuBase: z.string().trim().min(1).max(80).optional(),
    slug: z.string().trim().min(1).max(160).optional(),
    countryCode: IsoCountryCodeSchema,
    isVisible: z.boolean(),
    sellingPriceMinor: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
    compareAtPriceMinor: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
    shippingSurchargeMinor: z.number().int().min(0).max(PG_INT_MAX).default(0),
    customTailoringSurchargeMinor: z.number().int().min(0).max(PG_INT_MAX).default(0),
  })
  .superRefine((v, ctx) => {
    if (!v.skuBase && !v.slug) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["skuBase"],
        message: "Provide either skuBase or slug for every row.",
      });
    }
    if (
      v.isVisible &&
      (v.sellingPriceMinor === null || v.sellingPriceMinor === undefined)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sellingPriceMinor"],
        message:
          "A custom selling price is required before showing a product in this country.",
      });
    }
    if (
      v.compareAtPriceMinor !== null &&
      v.compareAtPriceMinor !== undefined &&
      (v.sellingPriceMinor === null ||
        v.sellingPriceMinor === undefined ||
        v.compareAtPriceMinor < v.sellingPriceMinor)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["compareAtPriceMinor"],
        message: "Compare-at price must be greater than or equal to selling price.",
      });
    }
  });

export const bulkImportProductMarketPricesSchema = z.object({
  dryRun: z.boolean().default(true),
  rows: z.array(bulkMarketPriceImportRowSchema).min(1).max(2000),
});
export type BulkImportProductMarketPricesInput = z.infer<
  typeof bulkImportProductMarketPricesSchema
>;

export interface MarketShippingRateDto {
  id: string;
  countryCode: string;
  method: MarketShippingMethod;
  label: string | null;
  regionCodes: string[] | null;
  minWeightGrams: number | null;
  maxWeightGrams: number | null;
  feeMinor: number;
  freeShippingThresholdMinor: number | null;
  estimatedTransitLabel: string | null;
  isActive: boolean;
}

export interface MarketPublicDto {
  countryCode: string;
  countryName: string;
  currencyCode: string;
  currencyMinorUnit: number;
  locale: string;
  isDefault: boolean;
  codEnabled: boolean;
  allowedPaymentMethods: string[];
  postalCodeLabel: string;
  postalCodeRequired: boolean;
  postalCodeRegex: string | null;
  dutiesMode: MarketDutiesMode;
  dutiesNoticeText: string | null;
  shippingPolicyConfigured: boolean;
  returnPolicyConfigured: boolean;
  returnWindowDays: number | null;
  exchangeEnabled: boolean;
  shippingRates: MarketShippingRateDto[];
}

export interface MarketAdminDto extends MarketPublicDto {
  isActive: boolean;
  defaultVisibleForNewProducts: boolean;
  displayOrder: number;
  codMaxOrderMinor: number | null;
  codFeeMinor: number | null;
  settlementMode: MarketSettlementMode;
  taxRegime: MarketTaxRegime;
  shippingCalculationMode: MarketShippingCalculationMode;
  reverseShippingFeeMinor: number | null;
  manualFxToInr: number | null;
  manualFxUpdatedAt: string | null;
  activationBlockers: string[];
  visibleProductsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MarketDetectResponseDto {
  detectedCountryCode: string | null;
  matchedMarket: MarketPublicDto;
  isExactMatch: boolean;
  source: "query" | "cookie" | "cf_header" | "default";
}

export interface ProductMarketPriceAdminRowDto {
  countryCode: string;
  countryName: string;
  currencyCode: string;
  currencyMinorUnit: number;
  locale: string;
  isActiveMarket: boolean;
  isDefaultMarket: boolean;
  manualFxToInr: number | null;
  isVisible: boolean;
  sellingPriceMinor: number | null;
  compareAtPriceMinor: number | null;
  shippingSurchargeMinor: number;
  customTailoringSurchargeMinor: number;
  standardShippingFeeMinor: number | null;
  freeShippingThresholdMinor: number | null;
}

export interface BulkMarketPriceImportReportDto {
  dryRun: boolean;
  totalRows: number;
  validCount: number;
  appliedCount: number;
  errorCount: number;
  errors: Array<{
    rowIndex: number;
    identifier: string;
    countryCode: string;
    message: string;
  }>;
}

/**
 * Validate a postal/ZIP code safely against a market's configuration.
 * Never throws on malformed regex strings.
 */
export function validatePostalCodeForMarket(
  postalCode: string,
  market: {
    countryCode: string;
    postalCodeLabel?: string;
    postalCodeRequired?: boolean;
    postalCodeRegex?: string | null;
  },
): { valid: boolean; message?: string } {
  const clean = postalCode.trim();
  const label = market.postalCodeLabel || "Postal code";
  const required = market.postalCodeRequired ?? true;

  if (!clean) {
    if (!required) return { valid: true };
    return { valid: false, message: `${label} is required.` };
  }
  if (clean.length > 24) {
    return { valid: false, message: `${label} must be 24 characters or fewer.` };
  }
  if (market.postalCodeRegex && isSafeRegexPattern(market.postalCodeRegex)) {
    try {
      const anchored =
        market.postalCodeRegex.startsWith("^") && market.postalCodeRegex.endsWith("$")
          ? market.postalCodeRegex
          : `^(?:${market.postalCodeRegex})$`;
      const re = new RegExp(anchored);
      if (!re.test(clean)) {
        return {
          valid: false,
          message: `Enter a valid ${label} for ${market.countryCode}.`,
        };
      }
    } catch {
      // ignore invalid admin regex safely
    }
  }
  return { valid: true };
}

