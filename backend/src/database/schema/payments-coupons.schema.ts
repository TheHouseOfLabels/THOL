import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { customers, staffMembers } from "./auth-rbac.schema";
import {
  couponDiscountTypeEnum,
  paymentGatewayEnum,
  paymentMethodEnum,
  paymentTransactionStatusEnum,
  refundStatusEnum,
  webhookProcessingStatusEnum,
} from "./enums";
import { orders } from "./orders.schema";

export const coupons = pgTable(
  "coupons",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: varchar("code", { length: 60 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    description: text("description"),
    discountType: couponDiscountTypeEnum("discount_type").notNull(),
    discountValue: bigint("discount_value", { mode: "number" }).notNull(),
    minOrderPaise: bigint("min_order_paise", { mode: "number" })
      .notNull()
      .default(0),
    maxDiscountPaise: bigint("max_discount_paise", { mode: "number" }),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    usageLimit: integer("usage_limit"),
    perCustomerLimit: integer("per_customer_limit"),
    timesUsed: integer("times_used").notNull().default(0),
    applicableProductIds: jsonb("applicable_product_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    applicableCategoryIds: jsonb("applicable_category_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    applicableCollectionIds: jsonb("applicable_collection_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    marketScope: varchar("market_scope", { length: 16 })
      .notNull()
      .default("all"),
    allowedCountryCodes: jsonb("allowed_country_codes")
      .$type<string[]>()
      .notNull()
      .default([]),
    currencyCode: char("currency_code", { length: 3 }),
    isActive: boolean("is_active").notNull().default(true),
    createdByStaffId: uuid("created_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_coupons_code").on(table.code),
    index("idx_coupons_active_expiry").on(table.isActive, table.expiresAt),
    check(
      "chk_coupons_usage_limits",
      sql`${table.timesUsed} >= 0 AND (${table.usageLimit} IS NULL OR (${table.usageLimit} > 0 AND ${table.timesUsed} <= ${table.usageLimit})) AND (${table.perCustomerLimit} IS NULL OR ${table.perCustomerLimit} > 0)`,
    ),
  ],
);

export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    couponId: uuid("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    customerEmail: varchar("customer_email", { length: 320 }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    discountAppliedPaise: bigint("discount_applied_paise", {
      mode: "number",
    }).notNull(),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_coupon_redemptions_coupon_order").on(
      table.couponId,
      table.orderId,
    ),
  ],
);

export const paymentTransactions = pgTable(
  "payment_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    transactionRef: varchar("transaction_ref", { length: 64 }).notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    attemptNumber: integer("attempt_number").notNull(),
    provider: paymentGatewayEnum("provider").notNull(),
    method: paymentMethodEnum("method").notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 })
      .notNull()
      .default("INR"),
    gatewayOrderId: varchar("gateway_order_id", { length: 120 }),
    gatewayPaymentId: varchar("gateway_payment_id", { length: 120 }),
    gatewaySignature: varchar("gateway_signature", { length: 256 }),
    maskedInstrument: varchar("masked_instrument", { length: 120 }),
    status: paymentTransactionStatusEnum("status")
      .notNull()
      .default("initiated"),
    idempotencyKey: varchar("idempotency_key", { length: 160 }),
    failureCode: varchar("failure_code", { length: 80 }),
    failureReason: text("failure_reason"),
    rawResponseSanitized: jsonb("raw_response_sanitized").$type<Record<
      string,
      unknown
    > | null>(),
    initiatedAt: timestamp("initiated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_payment_transactions_ref").on(table.transactionRef),
    uniqueIndex("uq_payment_transactions_order_attempt").on(
      table.orderId,
      table.attemptNumber,
    ),
    uniqueIndex("uq_payment_transactions_one_captured_per_order")
      .on(table.orderId)
      .where(sql`${table.status} IN ('authorized', 'captured')`),
    index("idx_payment_transactions_order").on(
      table.orderId,
      table.attemptNumber,
    ),
  ],
);

export const refunds = pgTable(
  "refunds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    refundRef: varchar("refund_ref", { length: 64 }).notNull(),
    paymentTransactionId: uuid("payment_transaction_id")
      .notNull()
      .references(() => paymentTransactions.id, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    returnRequestId: uuid("return_request_id"),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 })
      .notNull()
      .default("INR"),
    currencyMinorUnit: smallint("currency_minor_unit").notNull().default(2),
    refundType: varchar("refund_type", { length: 20 }).notNull(),
    reason: text("reason").notNull(),
    provider: paymentGatewayEnum("provider").notNull(),
    gatewayRefundId: varchar("gateway_refund_id", { length: 120 }),
    status: refundStatusEnum("status").notNull().default("initiated"),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    initiatedByStaffId: uuid("initiated_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    initiatedByLabel: varchar("initiated_by_label", { length: 120 }),
    isAutoRecovery: boolean("is_auto_recovery").notNull().default(false),
    failureReason: text("failure_reason"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_refunds_ref").on(table.refundRef),
    uniqueIndex("uq_refunds_idempotency").on(table.idempotencyKey),
    index("idx_refunds_order").on(table.orderId, table.createdAt),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: varchar("provider", { length: 32 })
      .$type<"razorpay" | "cashfree" | "sandbox" | "cod" | "resend">()
      .notNull(),
    externalEventId: varchar("external_event_id", { length: 160 }).notNull(),
    eventType: varchar("event_type", { length: 120 }).notNull(),
    signatureVerified: boolean("signature_verified").notNull().default(false),
    processingStatus: webhookProcessingStatusEnum("processing_status")
      .notNull()
      .default("received"),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    paymentTransactionId: uuid("payment_transaction_id").references(
      () => paymentTransactions.id,
      { onDelete: "set null" },
    ),
    payloadSha256: char("payload_sha256", { length: 64 }).notNull(),
    payloadJson: jsonb("payload_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    errorMessage: text("error_message"),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_webhook_events_provider_event").on(
      table.provider,
      table.externalEventId,
    ),
  ],
);

