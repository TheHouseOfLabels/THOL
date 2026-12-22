import { z } from "zod";
import { type AddressType } from "./auth";
import { BaseCurrencyCode, PaginationQuerySchema } from "./common";
import { TaxPricingMode } from "./settings";
import type { ShipmentAdminDto, ShipmentPublicDto } from "./shipments";

export const OrderStatusSchema = z.enum([
  "pending",
  "confirmed",
  "processing",
  "completed",
  "cancelled",
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PaymentStatusSchema = z.enum([
  "pending",
  "initiated",
  "successful",
  "failed",
  "partially_refunded",
  "refunded",
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const FulfilmentStatusSchema = z.enum([
  "unfulfilled",
  "processing",
  "packed",
  "fulfilled",
]);
export type FulfilmentStatus = z.infer<typeof FulfilmentStatusSchema>;

export const ShippingStatusSchema = z.enum([
  "not_shipped",
  "ready_for_pickup",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "returned_to_origin",
]);
export type ShippingStatus = z.infer<typeof ShippingStatusSchema>;

export const ShippingMethodSchema = z.enum([
  "standard",
  "expedited",
  "atelier_pickup",
]);
export type ShippingMethod = z.infer<typeof ShippingMethodSchema>;

export const CheckoutPaymentMethodSchema = z.enum([
  "upi",
  "card",
  "netbanking",
  "cod",
]);
export type CheckoutPaymentMethod = z.infer<typeof CheckoutPaymentMethodSchema>;

export const PaymentGatewayProviderSchema = z.enum([
  "razorpay",
  "cashfree",
  "sandbox",
  "cod",
]);
export type PaymentGatewayProvider = z.infer<typeof PaymentGatewayProviderSchema>;

export const AdminOrderTransitionSchema = z.object({
  orderStatus: OrderStatusSchema.optional(),
  fulfilmentStatus: FulfilmentStatusSchema.optional(),
  shippingStatus: ShippingStatusSchema.optional(),
  codCollectionStatus: z
    .enum(["pending_collection", "collected", "not_applicable"])
    .optional(),
  note: z.string().trim().max(500).optional(),
});
export type AdminOrderTransitionInput = z.infer<typeof AdminOrderTransitionSchema>;

export const AdminOrderNoteSchema = z.object({
  note: z.string().trim().min(1).max(1000),
  isInternal: z.boolean().default(true),
});
export type AdminOrderNoteInput = z.infer<typeof AdminOrderNoteSchema>;

export const AdminCancelOrderSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type AdminCancelOrderInput = z.infer<typeof AdminCancelOrderSchema>;

export const CustomerCancelOrderSchema = z.object({
  reason: z.string().trim().min(3).max(300).default("Cancelled by customer"),
});
export type CustomerCancelOrderInput = z.infer<typeof CustomerCancelOrderSchema>;

export const AdminRtoCloseoutSchema = z.object({
  restockItems: z.boolean().default(false),
  inspectionPassed: z.boolean().default(false),
  note: z.string().trim().min(3).max(500).default("RTO parcel received & closed out"),
});
export type AdminRtoCloseoutInput = z.infer<typeof AdminRtoCloseoutSchema>;

export const AdminOrdersQuerySchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(120).optional(),
  orderStatus: OrderStatusSchema.optional(),
  paymentStatus: PaymentStatusSchema.optional(),
  fulfilmentStatus: FulfilmentStatusSchema.optional(),
  shippingStatus: ShippingStatusSchema.optional(),
  paymentMethod: CheckoutPaymentMethodSchema.optional(),
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
});
export type AdminOrdersQueryInput = z.infer<typeof AdminOrdersQuerySchema>;

export interface OrderAddressSnapshotDto {
  id: string;
  addressType: AddressType | string;
  recipientName: string;
  phone: string;
  email: string | null;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  countryCode?: string;
  country: string;
}

export interface OrderItemCustomizationDto {
  id: string;
  mode: string;
  measurementsJson: Record<string, string | number | null> | null;
  specialInstructions: string | null;
  surchargePaise: number;
  leadDays: number | null;
  returnEligibleSnapshot: boolean | null;
  cancellationAllowedSnapshot: boolean | null;
  codEligibleSnapshot: boolean | null;
}

export interface OrderItemSnapshotDto {
  id: string;
  productId: string;
  variantId: string;
  productName: string;
  productSlug: string;
  productImageUrl: string | null;
  sku: string;
  selectedSize: string;
  selectedColour: string;
  selectedFabric: string | null;
  isCustomTailoring: boolean;
  customMeasurements: string | null;
  quantity: number;
  unitPricePaise: number;
  lineSubtotalPaise: number;
  discountAllocationPaise: number;
  taxableAmountPaise: number;
  taxClassCode: string | null;
  hsnCode: string | null;
  gstRateBps: number;
  taxPricingMode: TaxPricingMode;
  taxAmountPaise: number;
  lineTotalPaise: number;
  returnEligibleSnapshot: boolean;
  codEligibleSnapshot: boolean;
  cancellationAllowedSnapshot: boolean;
  customization: OrderItemCustomizationDto | null;
}

export interface OrderStatusHistoryDto {
  id: string;
  fromOrderStatus: OrderStatus | null;
  toOrderStatus: OrderStatus | null;
  fromPaymentStatus: PaymentStatus | null;
  toPaymentStatus: PaymentStatus | null;
  fromFulfilmentStatus: FulfilmentStatus | null;
  toFulfilmentStatus: FulfilmentStatus | null;
  fromShippingStatus: ShippingStatus | null;
  toShippingStatus: ShippingStatus | null;
  label: string;
  note: string | null;
  actorType: string;
  actorLabel: string | null;
  createdAt: string;
}

export interface OrderNoteDto {
  id: string;
  note: string;
  authorStaffId: string | null;
  authorName: string | null;
  isInternal: boolean;
  createdAt: string;
}

export interface OrderPublicDto {
  id: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingMethod: ShippingMethod;
  paymentMethod: CheckoutPaymentMethod;
  paymentGateway: PaymentGatewayProvider;
  couponCode: string | null;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  shippingPaise: number;
  codFeePaise: number;
  roundingAdjustmentPaise: number;
  totalPayablePaise: number;
  refundedPaise: number;
  currencyCode: string;
  marketCode?: string;
  currencyMinorUnit?: number;
  dutiesModeSnapshot?: string | null;
  dutiesNoticeSnapshot?: string | null;
  shippingSurchargeTotalMinor?: number;
  returnWindowDaysSnapshot?: number | null;
  exchangeEnabledSnapshot?: boolean | null;
  reverseShippingFeeMinorSnapshot?: number | null;
  taxPricingMode: TaxPricingMode;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  shippingStatus: ShippingStatus;
  codCollectionStatus: string | null;
  courierPartner: string | null;
  trackingNumber: string | null;
  trackingUrl?: string | null;
  dispatchedAt?: string | null;
  estimatedDeliveryDate?: string | null;
  shipments?: ShipmentPublicDto[];
  customerNotes: string | null;
  canCancel: boolean;
  canRetryPayment: boolean;
  placedAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  refundPendingAfterCancel?: boolean;
  refundPendingReason?: string | null;
  rtoRestockedAt?: string | null;
  completedAt: string | null;
  address: OrderAddressSnapshotDto | null;
  items: OrderItemSnapshotDto[];
  timeline: OrderStatusHistoryDto[];
}

export interface OrderAdminDto extends Omit<OrderPublicDto, "shipments"> {
  customerId: string | null;
  quoteId: string | null;
  reservationGroupId: string | null;
  shipments?: ShipmentAdminDto[];
  internalNotes: OrderNoteDto[];
}

export interface OrderInvoiceDto {
  orderNumber: string;
  placedAt: string;
  sellerName: string;
  sellerGstin: string | null;
  sellerSupportEmail: string | null;
  sellerSupportPhone: string | null;
  taxPricingMode: TaxPricingMode;
  currencyCode: string;
  marketCode?: string;
  currencyMinorUnit?: number;
  dutiesModeSnapshot?: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  billingShippingAddress: OrderAddressSnapshotDto | null;
  paymentMethod: CheckoutPaymentMethod;
  paymentStatus: PaymentStatus;
  items: Array<{
    productName: string;
    sku: string;
    selectedSize: string;
    selectedColour: string;
    hsnCode: string | null;
    taxClassCode: string | null;
    gstRateBps: number;
    quantity: number;
    unitPricePaise: number;
    discountAllocationPaise: number;
    taxableAmountPaise: number;
    taxAmountPaise: number;
    lineTotalPaise: number;
  }>;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  shippingPaise: number;
  codFeePaise: number;
  roundingAdjustmentPaise: number;
  totalPayablePaise: number;
  refundedPaise: number;
}
