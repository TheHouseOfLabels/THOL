import type { CheckoutQuoteDto } from "@thol/contracts";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { customers, staffMembers } from "./auth-rbac.schema";
import { products, productVariants } from "./catalog.schema";
import {
  checkoutAttemptStatusEnum,
  fulfilmentStatusEnum,
  orderStatusEnum,
  paymentGatewayEnum,
  paymentMethodEnum,
  paymentStatusEnum,
  shippingMethodEnum,
  shippingStatusEnum,
  sizeOptionEnum,
  taxPricingModeEnum,
} from "./enums";
import { carts } from "./inventory.schema";

export const idempotencyRecords = pgTable(
  "idempotency_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    scope: varchar("scope", { length: 60 }).notNull(),
    ownerKey: varchar("owner_key", { length: 160 }).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    requestHash: char("request_hash", { length: 64 }).notNull(),
    responseStatus: integer("response_status").notNull().default(200),
    responseJson: jsonb("response_json").$type<Record<string, unknown> | null>(),
    resourceId: uuid("resource_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_idempotency_scope_owner_key").on(
      table.scope,
      table.ownerKey,
      table.idempotencyKey,
    ),
    index("idx_idempotency_expires").on(table.expiresAt),
  ],
);

export const checkoutQuotes = pgTable(
  "checkout_quotes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "cascade",
    }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    cartId: uuid("cart_id").references(() => carts.id, {
      onDelete: "set null",
    }),
    currencyCode: char("currency_code", { length: 3 })
      .notNull()
      .default("INR"),
    marketCode: char("market_code", { length: 2 }).notNull().default("IN"),
    currencyMinorUnit: smallint("currency_minor_unit").notNull().default(2),
    fxRateSnapshotToInr: numeric("fx_rate_snapshot_to_inr", {
      precision: 18,
      scale: 8,
    }),
    baseTotalInrPaise: bigint("base_total_inr_paise", { mode: "number" }),
    taxRegimeSnapshot: varchar("tax_regime_snapshot", { length: 32 }),
    dutiesModeSnapshot: varchar("duties_mode_snapshot", { length: 16 }),
    dutiesNoticeSnapshot: text("duties_notice_snapshot"),
    shippingSurchargeTotalMinor: bigint("shipping_surcharge_total_minor", {
      mode: "number",
    })
      .notNull()
      .default(0),
    returnWindowDaysSnapshot: integer("return_window_days_snapshot"),
    exchangeEnabledSnapshot: boolean("exchange_enabled_snapshot"),
    reverseShippingFeeMinorSnapshot: bigint(
      "reverse_shipping_fee_minor_snapshot",
      { mode: "number" },
    ),
    shippingMethod: shippingMethodEnum("shipping_method")
      .notNull()
      .default("standard"),
    paymentMethod: paymentMethodEnum("payment_method")
      .notNull()
      .default("upi"),
    couponCode: varchar("coupon_code", { length: 60 }),
    quotePayloadJson: jsonb("quote_payload_json")
      .$type<CheckoutQuoteDto>()
      .notNull(),
    subtotalPaise: bigint("subtotal_paise", { mode: "number" }).notNull(),
    discountPaise: bigint("discount_paise", { mode: "number" })
      .notNull()
      .default(0),
    taxPaise: bigint("tax_paise", { mode: "number" }).notNull().default(0),
    shippingPaise: bigint("shipping_paise", { mode: "number" })
      .notNull()
      .default(0),
    codFeePaise: bigint("cod_fee_paise", { mode: "number" })
      .notNull()
      .default(0),
    roundingAdjustmentPaise: integer("rounding_adjustment_paise")
      .notNull()
      .default(0),
    totalPayablePaise: bigint("total_payable_paise", {
      mode: "number",
    }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_checkout_quotes_cart_created").on(
      table.cartId,
      table.createdAt,
    ),
    index("idx_checkout_quotes_expires").on(table.expiresAt),
    check(
      "chk_checkout_quotes_owner_present",
      sql`${table.customerId} IS NOT NULL OR ${table.guestTokenHash} IS NOT NULL`,
    ),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderNumber: varchar("order_number", { length: 32 }).notNull(),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    cartId: uuid("cart_id").references(() => carts.id, {
      onDelete: "set null",
    }),
    quoteId: uuid("quote_id").references(() => checkoutQuotes.id, {
      onDelete: "set null",
    }),
    reservationGroupId: uuid("reservation_group_id"),
    customerName: varchar("customer_name", { length: 120 }).notNull(),
    customerEmail: varchar("customer_email", { length: 320 }).notNull(),
    customerPhone: varchar("customer_phone", { length: 30 }).notNull(),
    shippingMethod: shippingMethodEnum("shipping_method")
      .notNull()
      .default("standard"),
    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    paymentGateway: paymentGatewayEnum("payment_gateway").notNull(),
    couponCode: varchar("coupon_code", { length: 60 }),
    couponId: uuid("coupon_id"),
    subtotalPaise: bigint("subtotal_paise", { mode: "number" }).notNull(),
    discountPaise: bigint("discount_paise", { mode: "number" })
      .notNull()
      .default(0),
    taxPaise: bigint("tax_paise", { mode: "number" }).notNull().default(0),
    shippingPaise: bigint("shipping_paise", { mode: "number" })
      .notNull()
      .default(0),
    codFeePaise: bigint("cod_fee_paise", { mode: "number" })
      .notNull()
      .default(0),
    roundingAdjustmentPaise: integer("rounding_adjustment_paise")
      .notNull()
      .default(0),
    totalPayablePaise: bigint("total_payable_paise", {
      mode: "number",
    }).notNull(),
    refundedPaise: bigint("refunded_paise", { mode: "number" })
      .notNull()
      .default(0),
    currencyCode: char("currency_code", { length: 3 })
      .notNull()
      .default("INR"),
    marketCode: char("market_code", { length: 2 }).notNull().default("IN"),
    currencyMinorUnit: smallint("currency_minor_unit").notNull().default(2),
    fxRateSnapshotToInr: numeric("fx_rate_snapshot_to_inr", {
      precision: 18,
      scale: 8,
    }),
    baseTotalInrPaise: bigint("base_total_inr_paise", { mode: "number" }),
    taxRegimeSnapshot: varchar("tax_regime_snapshot", { length: 32 }),
    dutiesModeSnapshot: varchar("duties_mode_snapshot", { length: 16 }),
    dutiesNoticeSnapshot: text("duties_notice_snapshot"),
    shippingSurchargeTotalMinor: bigint("shipping_surcharge_total_minor", {
      mode: "number",
    })
      .notNull()
      .default(0),
    returnWindowDaysSnapshot: integer("return_window_days_snapshot"),
    exchangeEnabledSnapshot: boolean("exchange_enabled_snapshot"),
    reverseShippingFeeMinorSnapshot: bigint(
      "reverse_shipping_fee_minor_snapshot",
      { mode: "number" },
    ),
    taxPricingMode: taxPricingModeEnum("tax_pricing_mode")
      .notNull()
      .default("inclusive"),
    orderStatus: orderStatusEnum("order_status").notNull().default("pending"),
    paymentStatus: paymentStatusEnum("payment_status")
      .notNull()
      .default("pending"),
    fulfilmentStatus: fulfilmentStatusEnum("fulfilment_status")
      .notNull()
      .default("unfulfilled"),
    shippingStatus: shippingStatusEnum("shipping_status")
      .notNull()
      .default("not_shipped"),
    codCollectionStatus: varchar("cod_collection_status", { length: 40 }),
    courierPartner: varchar("courier_partner", { length: 120 }),
    trackingNumber: varchar("tracking_number", { length: 120 }),
    customerNotes: text("customer_notes"),
    placedAt: timestamp("placed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancellationReason: text("cancellation_reason"),
    refundPendingAfterCancel: boolean("refund_pending_after_cancel")
      .notNull()
      .default(false),
    refundPendingReason: text("refund_pending_reason"),
    rtoRestockedAt: timestamp("rto_restocked_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_orders_order_number").on(table.orderNumber),
    index("idx_orders_statuses").on(
      table.orderStatus,
      table.paymentStatus,
      table.fulfilmentStatus,
      table.placedAt,
    ),
    check(
      "chk_orders_owner_present",
      sql`${table.customerId} IS NOT NULL OR ${table.guestTokenHash} IS NOT NULL`,
    ),
    check(
      "chk_orders_amounts_nonneg",
      sql`${table.subtotalPaise} >= 0 AND ${table.discountPaise} >= 0 AND ${table.discountPaise} <= ${table.subtotalPaise} AND ${table.taxPaise} >= 0 AND ${table.shippingPaise} >= 0 AND ${table.codFeePaise} >= 0 AND ${table.totalPayablePaise} >= 0 AND ${table.refundedPaise} >= 0 AND ${table.refundedPaise} <= ${table.totalPayablePaise}`,
    ),
  ],
);

export const orderAddresses = pgTable(
  "order_addresses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    addressType: varchar("address_type", { length: 40 })
      .notNull()
      .default("Home"),
    recipientName: varchar("recipient_name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 30 }).notNull(),
    email: varchar("email", { length: 320 }),
    line1: varchar("line1", { length: 200 }).notNull(),
    line2: varchar("line2", { length: 200 }),
    landmark: varchar("landmark", { length: 200 }),
    city: varchar("city", { length: 100 }).notNull(),
    state: varchar("state", { length: 100 }).notNull(),
    pincode: varchar("pincode", { length: 24 }).notNull(),
    countryCode: char("country_code", { length: 2 }).notNull().default("IN"),
    country: varchar("country", { length: 80 }).notNull().default("India"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("uq_order_addresses_order").on(table.orderId)],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    productName: varchar("product_name", { length: 200 }).notNull(),
    productSlug: varchar("product_slug", { length: 160 }).notNull(),
    productImageUrl: text("product_image_url"),
    sku: varchar("sku", { length: 80 }).notNull(),
    selectedSize: sizeOptionEnum("selected_size").notNull(),
    selectedColour: varchar("selected_colour", { length: 80 }).notNull(),
    selectedFabric: varchar("selected_fabric", { length: 120 }),
    isCustomTailoring: boolean("is_custom_tailoring").notNull().default(false),
    customMeasurements: text("custom_measurements"),
    quantity: integer("quantity").notNull(),
    unitPricePaise: bigint("unit_price_paise", { mode: "number" }).notNull(),
    lineSubtotalPaise: bigint("line_subtotal_paise", {
      mode: "number",
    }).notNull(),
    discountAllocationPaise: bigint("discount_allocation_paise", {
      mode: "number",
    })
      .notNull()
      .default(0),
    taxableAmountPaise: bigint("taxable_amount_paise", {
      mode: "number",
    }).notNull(),
    taxClassCode: varchar("tax_class_code", { length: 40 }),
    hsnCode: varchar("hsn_code", { length: 16 }),
    gstRateBps: integer("gst_rate_bps").notNull().default(0),
    taxPricingMode: taxPricingModeEnum("tax_pricing_mode")
      .notNull()
      .default("inclusive"),
    taxAmountPaise: bigint("tax_amount_paise", { mode: "number" })
      .notNull()
      .default(0),
    lineTotalPaise: bigint("line_total_paise", { mode: "number" }).notNull(),
    returnEligibleSnapshot: boolean("return_eligible_snapshot")
      .notNull()
      .default(true),
    codEligibleSnapshot: boolean("cod_eligible_snapshot")
      .notNull()
      .default(true),
    cancellationAllowedSnapshot: boolean("cancellation_allowed_snapshot")
      .notNull()
      .default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("idx_order_items_order").on(table.orderId)],
);

export const orderItemCustomizations = pgTable(
  "order_item_customizations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderItemId: uuid("order_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "cascade" }),
    mode: varchar("mode", { length: 40 })
      .notNull()
      .default("custom_measurements"),
    measurementsJson: jsonb("measurements_json").$type<Record<
      string,
      string | number | null
    > | null>(),
    specialInstructions: text("special_instructions"),
    surchargePaise: bigint("surcharge_paise", { mode: "number" })
      .notNull()
      .default(0),
    leadDays: integer("lead_days"),
    returnEligibleSnapshot: boolean("return_eligible_snapshot"),
    cancellationAllowedSnapshot: boolean("cancellation_allowed_snapshot"),
    codEligibleSnapshot: boolean("cod_eligible_snapshot"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_order_item_customizations_item").on(table.orderItemId),
  ],
);

export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromOrderStatus: orderStatusEnum("from_order_status"),
    toOrderStatus: orderStatusEnum("to_order_status"),
    fromPaymentStatus: paymentStatusEnum("from_payment_status"),
    toPaymentStatus: paymentStatusEnum("to_payment_status"),
    fromFulfilmentStatus: fulfilmentStatusEnum("from_fulfilment_status"),
    toFulfilmentStatus: fulfilmentStatusEnum("to_fulfilment_status"),
    fromShippingStatus: shippingStatusEnum("from_shipping_status"),
    toShippingStatus: shippingStatusEnum("to_shipping_status"),
    label: varchar("label", { length: 160 }).notNull(),
    note: text("note"),
    actorType: varchar("actor_type", { length: 30 })
      .notNull()
      .default("system"),
    actorStaffId: uuid("actor_staff_id").references(() => staffMembers.id, {
      onDelete: "set null",
    }),
    actorLabel: varchar("actor_label", { length: 160 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_order_status_history_order_created").on(
      table.orderId,
      table.createdAt,
    ),
  ],
);

export const orderNotes = pgTable(
  "order_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    note: text("note").notNull(),
    authorStaffId: uuid("author_staff_id").references(() => staffMembers.id, {
      onDelete: "set null",
    }),
    authorName: varchar("author_name", { length: 120 }),
    isInternal: boolean("is_internal").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_order_notes_order_created").on(table.orderId, table.createdAt),
  ],
);

export const checkoutAttempts = pgTable(
  "checkout_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    ownerKey: varchar("owner_key", { length: 160 }).notNull(),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    cartId: uuid("cart_id").references(() => carts.id, {
      onDelete: "set null",
    }),
    quoteId: uuid("quote_id").references(() => checkoutQuotes.id, {
      onDelete: "set null",
    }),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    reservationGroupId: uuid("reservation_group_id"),
    status: checkoutAttemptStatusEnum("status").notNull().default("initiated"),
    failureCode: varchar("failure_code", { length: 80 }),
    failureMessage: text("failure_message"),
    requestHash: char("request_hash", { length: 64 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_checkout_attempts_owner_idem").on(
      table.ownerKey,
      table.idempotencyKey,
    ),
  ],
);

