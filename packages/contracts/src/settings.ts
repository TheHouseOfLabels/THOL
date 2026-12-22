import { z } from "zod";
import { BaseCurrencySchema, PG_INT_MAX, PHONE_REGEX } from "./common";

export const TaxPricingModeSchema = z.enum(["inclusive", "exclusive"]);
export type TaxPricingMode = z.infer<typeof TaxPricingModeSchema>;

export const createTaxClassSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Z0-9_]+$/, "Uppercase letters, digits, and underscores only"),
  name: z.string().trim().min(2).max(120),
  hsnCode: z.string().trim().min(4).max(16).nullable().optional(),
  rateBps: z.number().int().min(0).max(5000),
  thresholdRuleDescription: z.string().trim().max(500).nullable().optional(),
  pricingMode: TaxPricingModeSchema.default("inclusive"),
  isVerifiedByCa: z.boolean().default(false),
  isActive: z.boolean().default(true),
});
export type CreateTaxClassInput = z.infer<typeof createTaxClassSchema>;

export const updateTaxClassSchema = createTaxClassSchema.partial();
export type UpdateTaxClassInput = z.infer<typeof updateTaxClassSchema>;

export const PrimaryPaymentGatewaySchema = z.enum(["razorpay", "cashfree"]);
export type PrimaryPaymentGateway = z.infer<typeof PrimaryPaymentGatewaySchema>;

export const regionalShippingRuleSchema = z.object({
  states: z.array(z.string().trim().min(2).max(80)).min(1),
  shippingFeePaise: z.number().int().min(0).max(PG_INT_MAX),
  freeShippingThresholdPaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  expeditedShippingFeePaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
});
export type RegionalShippingRule = z.infer<typeof regionalShippingRuleSchema>;

export const updateStoreSettingsSchema = z.object({
  storeName: z.string().trim().min(2).max(120).optional(),
  supportEmail: z.string().trim().email().nullable().optional(),
  supportPhone: z.string().trim().regex(PHONE_REGEX, "Valid phone number required").nullable().optional(),
  currencyCode: BaseCurrencySchema.optional(),
  timezone: z.string().trim().min(3).max(60).optional(),
  lowStockThreshold: z.number().int().min(0).max(500).optional(),
  gstin: z.string().trim().max(20).nullable().optional(),
  taxPricingMode: TaxPricingModeSchema.optional(),
  taxConfigured: z.boolean().optional(),
  shippingFeePaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  freeShippingThresholdPaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  expeditedShippingFeePaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  shippingPolicyConfigured: z.boolean().optional(),
  regionalShippingRules: z.array(regionalShippingRuleSchema).nullable().optional(),
  codEnabled: z.boolean().optional(),
  codMaxOrderPaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  codFeePaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  codOtpRequired: z.boolean().optional(),
  customTailoringCancellationAllowed: z.boolean().nullable().optional(),
  customTailoringReturnEligible: z.boolean().nullable().optional(),
  customTailoringCodEligible: z.boolean().nullable().optional(),
  allowPartialRefunds: z.boolean().nullable().optional(),
  reservationTtlSeconds: z.number().int().min(60).max(3600).optional(),
  quoteTtlSeconds: z.number().int().min(60).max(3600).optional(),
  primaryPaymentGateway: PrimaryPaymentGatewaySchema.nullable().optional(),
  revealLowStockPublicly: z.boolean().optional(),
  defaultTaxClassId: z.string().uuid().nullable().optional(),
  returnPolicyConfigured: z.boolean().optional(),
  defaultReturnWindowDays: z.number().int().min(0).max(90).nullable().optional(),
  exchangeEnabled: z.boolean().optional(),
  reverseShippingFeePaise: z.number().int().min(0).max(PG_INT_MAX).nullable().optional(),
  returnsRequireInspectionApproval: z.boolean().optional(),
  emailNotificationsEnabled: z.boolean().optional(),
  smsNotificationsEnabled: z.boolean().optional(),
  whatsappNotificationsEnabled: z.boolean().optional(),
});
export type UpdateStoreSettingsInput = z.infer<typeof updateStoreSettingsSchema>;

export interface TaxClassDto {
  id: string;
  code: string;
  name: string;
  hsnCode: string | null;
  rateBps: number;
  thresholdRuleDescription: string | null;
  pricingMode: TaxPricingMode;
  isVerifiedByCa: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettingsDto {
  id: string;
  storeName: string;
  supportEmail: string | null;
  supportPhone: string | null;
  currencyCode: "INR";
  timezone: string;
  lowStockThreshold: number;
  gstin: string | null;
  taxPricingMode: TaxPricingMode;
  taxConfigured: boolean;
  shippingFeePaise: number | null;
  freeShippingThresholdPaise: number | null;
  expeditedShippingFeePaise: number | null;
  shippingPolicyConfigured: boolean;
  regionalShippingRules: RegionalShippingRule[] | null;
  codEnabled: boolean;
  codMaxOrderPaise: number | null;
  codFeePaise: number | null;
  codOtpRequired: boolean;
  customTailoringCancellationAllowed: boolean | null;
  customTailoringReturnEligible: boolean | null;
  customTailoringCodEligible: boolean | null;
  allowPartialRefunds: boolean | null;
  reservationTtlSeconds: number;
  quoteTtlSeconds: number;
  primaryPaymentGateway: PrimaryPaymentGateway | null;
  revealLowStockPublicly: boolean;
  defaultTaxClassId: string | null;
  returnPolicyConfigured: boolean;
  defaultReturnWindowDays: number | null;
  exchangeEnabled: boolean;
  reverseShippingFeePaise: number | null;
  returnsRequireInspectionApproval: boolean;
  emailNotificationsEnabled: boolean;
  smsNotificationsEnabled: boolean;
  whatsappNotificationsEnabled: boolean;
  updatedByStaffId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicDeliveryPolicyDto {
  currencyCode: "INR";
  shippingPolicyConfigured: boolean;
  shippingFeePaise: number | null;
  freeShippingThresholdPaise: number | null;
  expeditedShippingFeePaise: number | null;
  regionalStatesCovered: string[];
  codEnabled: boolean;
  codMaxOrderPaise: number | null;
  codFeePaise: number | null;
  returnPolicyConfigured: boolean;
  defaultReturnWindowDays: number | null;
  exchangeEnabled: boolean;
  customTailoringReturnEligible: boolean | null;
  customTailoringCodEligible: boolean | null;
}

