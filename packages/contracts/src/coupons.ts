import { z } from "zod";
import { PaginationQuerySchema, PG_INT_MAX } from "./common";

export const CouponDiscountTypeSchema = z.enum(["percentage", "fixed"]);
export type CouponDiscountType = z.infer<typeof CouponDiscountTypeSchema>;

export const createCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .regex(/^[A-Za-z0-9_-]+$/, "Coupon code may only contain letters, digits, hyphens, and underscores")
      .transform((val) => val.toUpperCase()),
    name: z.string().trim().min(2).max(160),
    description: z.string().trim().max(500).nullable().optional(),
    discountType: CouponDiscountTypeSchema,
    /**
     * For 'percentage': whole percent 1..90 (e.g. 10 = 10% off).
     * For 'fixed': integer minor units (paise), > 0 (e.g. 150000 = ₹1,500 off).
     */
    discountValue: z.number().int().positive().max(PG_INT_MAX),
    minOrderPaise: z.number().int().min(0).max(PG_INT_MAX).default(0),
    maxDiscountPaise: z.number().int().positive().max(PG_INT_MAX).nullable().optional(),
    startsAt: z.string().datetime().nullable().optional(),
    expiresAt: z.string().datetime().nullable().optional(),
    usageLimit: z.number().int().positive().max(PG_INT_MAX).nullable().optional(),
    perCustomerLimit: z.number().int().positive().max(PG_INT_MAX).nullable().optional(),
    applicableProductIds: z.array(z.string().uuid()).default([]),
    applicableCategoryIds: z.array(z.string().uuid()).default([]),
    applicableCollectionIds: z.array(z.string().uuid()).default([]),
    marketScope: z.enum(["all", "selected"]).default("all"),
    allowedCountryCodes: z
      .array(
        z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{2}$/),
      )
      .default([]),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/)
      .nullable()
      .optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.discountType === "percentage" && data.discountValue > 90) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountValue"],
        message: "Percentage coupon discount cannot exceed 90%",
      });
    }
    if (data.startsAt && data.expiresAt && new Date(data.startsAt) >= new Date(data.expiresAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["expiresAt"],
        message: "Coupon expiry date must be after start date",
      });
    }
  });
export type CreateCouponInput = z.infer<typeof createCouponSchema>;

export const updateCouponSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    discountType: CouponDiscountTypeSchema.optional(),
    discountValue: z.number().int().positive().max(PG_INT_MAX).optional(),
    minOrderPaise: z.number().int().min(0).max(PG_INT_MAX).optional(),
    maxDiscountPaise: z.number().int().positive().max(PG_INT_MAX).nullable().optional(),
    startsAt: z.string().datetime().nullable().optional(),
    expiresAt: z.string().datetime().nullable().optional(),
    usageLimit: z.number().int().positive().max(PG_INT_MAX).nullable().optional(),
    perCustomerLimit: z.number().int().positive().max(PG_INT_MAX).nullable().optional(),
    applicableProductIds: z.array(z.string().uuid()).optional(),
    applicableCategoryIds: z.array(z.string().uuid()).optional(),
    applicableCollectionIds: z.array(z.string().uuid()).optional(),
    marketScope: z.enum(["all", "selected"]).optional(),
    allowedCountryCodes: z
      .array(
        z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{2}$/),
      )
      .optional(),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/)
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.discountType === "percentage" &&
      data.discountValue !== undefined &&
      data.discountValue > 90
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountValue"],
        message: "Percentage coupon discount cannot exceed 90%",
      });
    }
    if (
      data.startsAt &&
      data.expiresAt &&
      new Date(data.startsAt) >= new Date(data.expiresAt)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["expiresAt"],
        message: "Coupon expiry date must be after start date",
      });
    }
  });
export type UpdateCouponInput = z.infer<typeof updateCouponSchema>;

export const adminCouponsQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  active: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});
export type AdminCouponsQueryInput = z.infer<typeof adminCouponsQuerySchema>;

export const validateCouponSchema = z.object({
  code: z.string().trim().min(1).max(60),
});
export type ValidateCouponInput = z.infer<typeof validateCouponSchema>;

export interface CouponAdminDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderPaise: number;
  maxDiscountPaise: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  timesUsed: number;
  applicableProductIds: string[];
  applicableCategoryIds: string[];
  applicableCollectionIds: string[];
  marketScope: "all" | "selected";
  allowedCountryCodes: string[];
  currencyCode: string | null;
  isActive: boolean;
  createdByStaffId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CouponValidationResultDto {
  valid: boolean;
  code: string;
  discountType: CouponDiscountType | null;
  discountPaise: number;
  eligibleSubtotalPaise: number;
  message: string;
}

