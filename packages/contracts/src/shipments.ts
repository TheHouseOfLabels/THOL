import { z } from "zod";
import { PaginationQuerySchema } from "./common";

export const ManualShipmentStatusSchema = z.enum([
  "not_dispatched",
  "ready_for_dispatch",
  "shipped",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "returned_to_origin",
]);
export type ManualShipmentStatus = z.infer<typeof ManualShipmentStatusSchema>;

export const SafeHttpsUrlSchema = z
  .string()
  .trim()
  .min(10, "Tracking URL must be a valid HTTPS link")
  .max(512, "Tracking URL is too long")
  .refine((val) => {
    try {
      const parsed = new URL(val);
      return (
        parsed.protocol === "https:" &&
        Boolean(parsed.hostname) &&
        !parsed.username &&
        !parsed.password
      );
    } catch {
      return false;
    }
  }, "Tracking URL must use https:// without embedded credentials");

const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

function isValidStrictDateOrDatetime(val: string): boolean {
  const s = val.trim();
  const dateOnly = ISO_DATE_ONLY_RE.exec(s);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    return (
      d.getUTCFullYear() === year &&
      d.getUTCMonth() === month - 1 &&
      d.getUTCDate() === day
    );
  }
  if (!ISO_DATETIME_RE.test(s)) return false;
  return Number.isFinite(Date.parse(s));
}

export const OptionalDateOrDatetimeSchema = z
  .string()
  .trim()
  .refine(
    (val) => isValidStrictDateOrDatetime(val),
    "Must be a valid ISO date (YYYY-MM-DD) or timestamp",
  )
  .nullable()
  .optional();

export const createShipmentSchema = z.object({
  courierCompanyName: z.string().trim().min(2).max(120),
  trackingNumber: z
    .string()
    .trim()
    .min(3)
    .max(120)
    .regex(
      /^[A-Za-z0-9._/-]+$/,
      "Tracking number may only contain letters, numbers, '.', '-', '_', or '/'",
    ),
  trackingUrl: SafeHttpsUrlSchema,
  dispatchDate: z
    .string()
    .trim()
    .refine(isValidStrictDateOrDatetime, "Valid ISO dispatch date is required"),
  estimatedDeliveryDate: OptionalDateOrDatetimeSchema,
  status: ManualShipmentStatusSchema.default("shipped"),
  itemIds: z.array(z.string().uuid()).max(100).nullable().optional(),
  customerNote: z.string().trim().max(500).nullable().optional(),
  internalNotes: z.string().trim().max(2000).nullable().optional(),
  notifyCustomer: z.boolean().default(true),
});
export type CreateShipmentInput = z.infer<typeof createShipmentSchema>;

export const updateShipmentSchema = z.object({
  courierCompanyName: z.string().trim().min(2).max(120).optional(),
  trackingNumber: z
    .string()
    .trim()
    .min(3)
    .max(120)
    .regex(
      /^[A-Za-z0-9._/-]+$/,
      "Tracking number may only contain letters, numbers, '.', '-', '_', or '/'",
    )
    .optional(),
  trackingUrl: SafeHttpsUrlSchema.optional(),
  dispatchDate: z
    .string()
    .trim()
    .refine(isValidStrictDateOrDatetime, "Valid ISO dispatch date is required")
    .optional(),
  estimatedDeliveryDate: OptionalDateOrDatetimeSchema,
  itemIds: z.array(z.string().uuid()).max(100).nullable().optional(),
  internalNotes: z.string().trim().max(2000).nullable().optional(),
  notifyCustomer: z.boolean().default(true),
});
export type UpdateShipmentInput = z.infer<typeof updateShipmentSchema>;

export const updateShipmentStatusSchema = z.object({
  status: ManualShipmentStatusSchema,
  location: z.string().trim().max(160).nullable().optional(),
  customerNote: z.string().trim().max(500).nullable().optional(),
  internalNote: z.string().trim().max(2000).nullable().optional(),
  deliveredAt: OptionalDateOrDatetimeSchema,
  notifyCustomer: z.boolean().default(true),
});
export type UpdateShipmentStatusInput = z.infer<typeof updateShipmentStatusSchema>;

export const AdminShipmentsQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  status: ManualShipmentStatusSchema.optional(),
  orderId: z.string().uuid().optional(),
});
export type AdminShipmentsQueryInput = z.infer<typeof AdminShipmentsQuerySchema>;

export interface ShipmentEventPublicDto {
  id: string;
  fromStatus: ManualShipmentStatus | null;
  toStatus: ManualShipmentStatus;
  location: string | null;
  customerNote: string | null;
  eventAt: string;
  createdAt: string;
}

export interface ShipmentEventAdminDto extends ShipmentEventPublicDto {
  internalNote: string | null;
  changesJson: Record<string, unknown> | null;
  actorStaffId: string | null;
  actorLabel: string | null;
}

export interface ShipmentPublicDto {
  id: string;
  shipmentCode: string;
  orderId: string;
  orderNumber: string;
  courierCompanyName: string;
  trackingNumber: string;
  trackingUrl: string;
  status: ManualShipmentStatus;
  dispatchDate: string | null;
  estimatedDeliveryDate: string | null;
  deliveredAt: string | null;
  itemIds: string[] | null;
  history: ShipmentEventPublicDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ShipmentAdminDto extends ShipmentPublicDto {
  customerName: string;
  customerEmail: string;
  destination: string;
  internalNotes: string | null;
  createdByStaffId: string | null;
  createdByLabel: string | null;
  updatedByStaffId: string | null;
  updatedByLabel: string | null;
  history: ShipmentEventAdminDto[];
}

