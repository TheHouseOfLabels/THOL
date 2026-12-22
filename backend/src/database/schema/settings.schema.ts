import type { PrimaryPaymentGateway, RegionalShippingRule } from "@thol/contracts";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { staffMembers } from "./auth-rbac.schema";
import { taxPricingModeEnum } from "./enums";

export const taxClasses = pgTable(
  "tax_classes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    code: varchar("code", { length: 40 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    hsnCode: varchar("hsn_code", { length: 16 }),
    rateBps: integer("rate_bps").notNull(),
    thresholdRuleDescription: text("threshold_rule_description"),
    pricingMode: taxPricingModeEnum("pricing_mode")
      .notNull()
      .default("inclusive"),
    isVerifiedByCa: boolean("is_verified_by_ca").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_tax_classes_code").on(table.code),
    check(
      "chk_tax_classes_rate_bps_range",
      sql`${table.rateBps} >= 0 AND ${table.rateBps} <= 5000`,
    ),
  ],
);

export const storeSettings = pgTable(
  "store_settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    singletonKey: varchar("singleton_key", { length: 20 })
      .notNull()
      .default("default"),
    storeName: varchar("store_name", { length: 120 })
      .notNull()
      .default("The House Of Labels"),
    supportEmail: varchar("support_email", { length: 320 }),
    supportPhone: varchar("support_phone", { length: 30 }),
    currencyCode: char("currency_code", { length: 3 })
      .notNull()
      .default("INR"),
    timezone: varchar("timezone", { length: 60 })
      .notNull()
      .default("Asia/Kolkata"),
    lowStockThreshold: integer("low_stock_threshold").notNull().default(3),
    // D1-D8 configurable store policy fields (nullable until explicitly confirmed)
    gstin: varchar("gstin", { length: 20 }),
    taxPricingMode: taxPricingModeEnum("tax_pricing_mode")
      .notNull()
      .default("inclusive"),
    taxConfigured: boolean("tax_configured").notNull().default(false),
    shippingFeePaise: bigint("shipping_fee_paise", { mode: "number" }),
    freeShippingThresholdPaise: bigint("free_shipping_threshold_paise", {
      mode: "number",
    }),
    expeditedShippingFeePaise: bigint("expedited_shipping_fee_paise", {
      mode: "number",
    }),
    shippingPolicyConfigured: boolean("shipping_policy_configured")
      .notNull()
      .default(false),
    regionalShippingRules: jsonb("regional_shipping_rules").$type<
      RegionalShippingRule[] | null
    >(),
    codEnabled: boolean("cod_enabled").notNull().default(true),
    codMaxOrderPaise: bigint("cod_max_order_paise", { mode: "number" }),
    codFeePaise: bigint("cod_fee_paise", { mode: "number" }),
    codOtpRequired: boolean("cod_otp_required").notNull().default(false),
    customTailoringCancellationAllowed: boolean(
      "custom_tailoring_cancellation_allowed",
    ),
    customTailoringReturnEligible: boolean("custom_tailoring_return_eligible"),
    customTailoringCodEligible: boolean("custom_tailoring_cod_eligible"),
    allowPartialRefunds: boolean("allow_partial_refunds"),
    reservationTtlSeconds: integer("reservation_ttl_seconds")
      .notNull()
      .default(900),
    quoteTtlSeconds: integer("quote_ttl_seconds").notNull().default(900),
    primaryPaymentGateway: varchar("primary_payment_gateway", {
      length: 32,
    }).$type<PrimaryPaymentGateway | null>(),
    revealLowStockPublicly: boolean("reveal_low_stock_publicly")
      .notNull()
      .default(false),
    defaultTaxClassId: uuid("default_tax_class_id").references(
      () => taxClasses.id,
      { onDelete: "set null" },
    ),
    returnPolicyConfigured: boolean("return_policy_configured")
      .notNull()
      .default(false),
    defaultReturnWindowDays: integer("default_return_window_days"),
    exchangeEnabled: boolean("exchange_enabled").notNull().default(false),
    reverseShippingFeePaise: bigint("reverse_shipping_fee_paise", {
      mode: "number",
    }),
    returnsRequireInspectionApproval: boolean(
      "returns_require_inspection_approval",
    )
      .notNull()
      .default(true),
    emailNotificationsEnabled: boolean("email_notifications_enabled")
      .notNull()
      .default(true),
    smsNotificationsEnabled: boolean("sms_notifications_enabled")
      .notNull()
      .default(false),
    whatsappNotificationsEnabled: boolean("whatsapp_notifications_enabled")
      .notNull()
      .default(false),
    updatedByStaffId: uuid("updated_by_staff_id").references(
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
    uniqueIndex("uq_store_settings_singleton").on(table.singletonKey),
    check(
      "chk_store_settings_singleton",
      sql`${table.singletonKey} = 'default'`,
    ),
    check("chk_store_settings_currency_inr", sql`${table.currencyCode} = 'INR'`),
    check(
      "chk_store_settings_low_stock_nonneg",
      sql`${table.lowStockThreshold} >= 0`,
    ),
    check(
      "chk_store_settings_shipping_fee_nonneg",
      sql`${table.shippingFeePaise} IS NULL OR ${table.shippingFeePaise} >= 0`,
    ),
    check(
      "chk_store_settings_free_ship_nonneg",
      sql`${table.freeShippingThresholdPaise} IS NULL OR ${table.freeShippingThresholdPaise} >= 0`,
    ),
    check(
      "chk_store_settings_cod_max_nonneg",
      sql`${table.codMaxOrderPaise} IS NULL OR ${table.codMaxOrderPaise} >= 0`,
    ),
    check(
      "chk_store_settings_cod_fee_nonneg",
      sql`${table.codFeePaise} IS NULL OR ${table.codFeePaise} >= 0`,
    ),
    check(
      "chk_store_settings_res_ttl_range",
      sql`${table.reservationTtlSeconds} BETWEEN 60 AND 3600`,
    ),
  ],
);

