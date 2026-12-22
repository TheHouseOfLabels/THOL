import { z } from "zod";
import { guestCheckoutAddressSchema } from "./auth";
import {
  CheckoutPaymentMethod,
  CheckoutPaymentMethodSchema,
  OrderPublicDto,
  PaymentGatewayProvider,
  PaymentGatewayProviderSchema,
  ShippingMethod,
  ShippingMethodSchema,
} from "./orders";
import { TaxPricingMode } from "./settings";

export const checkoutQuoteRequestSchema = z.object({
  addressId: z.string().uuid().optional(),
  marketCountryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  browsingCountryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  shippingState: z.string().trim().max(100).optional(),
  shippingPincode: z
    .string()
    .trim()
    .max(24)
    .optional(),
  shippingMethod: ShippingMethodSchema.default("standard"),
  paymentMethod: CheckoutPaymentMethodSchema.default("upi"),
  couponCode: z.string().trim().max(60).nullable().optional(),
});
export type CheckoutQuoteRequestInput = z.infer<typeof checkoutQuoteRequestSchema>;

export const checkoutSubmitRequestSchema = z
  .object({
    quoteId: z.string().uuid().optional(),
    addressId: z.string().uuid().optional(),
    shippingAddress: guestCheckoutAddressSchema.optional(),
    customerEmail: z.string().trim().email().optional(),
    customerPhone: z
      .string()
      .trim()
      .regex(/^[+0-9\s-]{7,20}$/, "Valid mobile number required")
      .optional(),
    customerName: z.string().trim().min(2).max(120).optional(),
    shippingMethod: ShippingMethodSchema.default("standard"),
    paymentMethod: CheckoutPaymentMethodSchema.default("upi"),
    paymentGateway: PaymentGatewayProviderSchema.optional(),
    couponCode: z.string().trim().max(60).nullable().optional(),
    customerNotes: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.addressId && !data.shippingAddress && data.shippingMethod !== "atelier_pickup") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["shippingAddress"],
        message: "Select a saved delivery address or provide a shipping address",
      });
    }
    if (data.paymentMethod === "cod" && data.paymentGateway && data.paymentGateway !== "cod") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentGateway"],
        message: "COD orders cannot specify an online payment gateway",
      });
    }
  });
export type CheckoutSubmitRequestInput = z.infer<typeof checkoutSubmitRequestSchema>;

export interface CheckoutQuoteLineItemDto {
  cartItemId: string;
  productId: string;
  variantId: string;
  productName: string;
  productSlug: string;
  sku: string;
  size: string;
  colourName: string;
  fabric: string | null;
  isCustomTailoring: boolean;
  customMeasurements: string | null;
  quantity: number;
  unitPricePaise: number;
  lineSubtotalPaise: number;
  discountAllocationPaise: number;
  taxableAmountPaise: number;
  taxClassCode: string;
  hsnCode: string | null;
  gstRateBps: number;
  taxPricingMode: TaxPricingMode;
  taxAmountPaise: number;
  lineTotalPaise: number;
  returnEligible: boolean;
  codEligible: boolean;
  cancellationAllowed: boolean;
}

export interface CheckoutQuoteDto {
  quoteId: string;
  cartId: string;
  currencyCode: string;
  marketCode?: string;
  currencyMinorUnit?: number;
  locale?: string;
  dutiesMode?: "ddu" | "ddp" | "unconfigured";
  dutiesNoticeText?: string | null;
  shippingSurchargeTotalMinor?: number;
  marketChanged?: boolean;
  browsingCountryCode?: string | null;
  shippingMethod: ShippingMethod;
  paymentMethod: CheckoutPaymentMethod;
  couponCode: string | null;
  couponMessage: string | null;
  items: CheckoutQuoteLineItemDto[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  shippingPaise: number;
  codFeePaise: number;
  roundingAdjustmentPaise: number;
  totalPayablePaise: number;
  taxPricingMode: TaxPricingMode;
  hasCustomTailoring: boolean;
  codEligibility: {
    eligible: boolean;
    reason: string | null;
  };
  policyNotices: string[];
  expiresAt: string;
}

export interface GatewayPaymentInitiationSessionDto {
  provider: PaymentGatewayProvider;
  mode: "live" | "sandbox" | "cod";
  gatewayOrderId: string;
  amountPaise: number;
  currencyCode: string;
  currencyMinorUnit?: number;
  orderNumber: string;
  checkoutKeyOrAppId: string | null;
  paymentSessionId?: string | null;
  instructions: string;
}

export interface CheckoutSubmitResponseDto {
  idempotent: boolean;
  order: OrderPublicDto;
  paymentAttemptId: string;
  paymentTransactionRef: string;
  attemptNumber: number;
  reservationGroupId: string | null;
  reservationExpiresAt: string | null;
  gatewaySession: GatewayPaymentInitiationSessionDto;
}
