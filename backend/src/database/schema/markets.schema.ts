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
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { products } from "./catalog.schema";

export const markets = pgTable(
  "markets",
  {
    countryCode: char("country_code", { length: 2 }).primaryKey(),
    countryName: varchar("country_name", { length: 80 }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull(),
    currencyMinorUnit: smallint("currency_minor_unit").notNull().default(2),
    locale: varchar("locale", { length: 16 }).notNull().default("en-US"),
    isActive: boolean("is_active").notNull().default(false),
    isDefault: boolean("is_default").notNull().default(false),
    defaultVisibleForNewProducts: boolean("default_visible_for_new_products")
      .notNull()
      .default(false),
    displayOrder: integer("display_order").notNull().default(0),
    allowedPaymentMethods: jsonb("allowed_payment_methods")
      .$type<string[]>()
      .notNull()
      .default(["card"]),
    codEnabled: boolean("cod_enabled").notNull().default(false),
    codMaxOrderMinor: bigint("cod_max_order_minor", { mode: "number" }),
    codFeeMinor: bigint("cod_fee_minor", { mode: "number" }),
    settlementMode: varchar("settlement_mode", { length: 32 })
      .notNull()
      .default("native_currency"),
    postalCodeLabel: varchar("postal_code_label", { length: 40 })
      .notNull()
      .default("Postal Code"),
    postalCodeRequired: boolean("postal_code_required").notNull().default(true),
    postalCodeRegex: varchar("postal_code_regex", { length: 160 }),
    taxRegime: varchar("tax_regime", { length: 32 })
      .notNull()
      .default("unconfigured"),
    dutiesMode: varchar("duties_mode", { length: 16 })
      .notNull()
      .default("unconfigured"),
    dutiesNoticeText: text("duties_notice_text"),
    shippingPolicyConfigured: boolean("shipping_policy_configured")
      .notNull()
      .default(false),
    shippingCalculationMode: varchar("shipping_calculation_mode", {
      length: 24,
    })
      .notNull()
      .default("flat_plus_surcharge"),
    returnPolicyConfigured: boolean("return_policy_configured")
      .notNull()
      .default(false),
    returnWindowDays: integer("return_window_days"),
    exchangeEnabled: boolean("exchange_enabled").notNull().default(false),
    reverseShippingFeeMinor: bigint("reverse_shipping_fee_minor", {
      mode: "number",
    }),
    manualFxToInr: numeric("manual_fx_to_inr", { precision: 18, scale: 8 }),
    manualFxUpdatedAt: timestamp("manual_fx_updated_at", {
      withTimezone: true,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_markets_single_default")
      .on(table.isDefault)
      .where(sql`${table.isDefault} = true`),
    index("idx_markets_active_order").on(table.isActive, table.displayOrder),
    check("chk_markets_minor_unit", sql`${table.currencyMinorUnit} BETWEEN 0 AND 3`),
  ],
);

export const marketShippingRates = pgTable(
  "market_shipping_rates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    countryCode: char("country_code", { length: 2 })
      .notNull()
      .references(() => markets.countryCode, { onDelete: "cascade" }),
    method: varchar("method", { length: 20 }).notNull(),
    label: varchar("label", { length: 80 }),
    regionCodes: jsonb("region_codes").$type<string[] | null>(),
    minWeightGrams: integer("min_weight_grams"),
    maxWeightGrams: integer("max_weight_grams"),
    feeMinor: bigint("fee_minor", { mode: "number" }).notNull(),
    freeShippingThresholdMinor: bigint("free_shipping_threshold_minor", {
      mode: "number",
    }),
    estimatedTransitLabel: varchar("estimated_transit_label", { length: 120 }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_msr_market_method_active").on(
      table.countryCode,
      table.method,
      table.isActive,
    ),
  ],
);

export const productMarketPrices = pgTable(
  "product_market_prices",
  {
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    countryCode: char("country_code", { length: 2 })
      .notNull()
      .references(() => markets.countryCode, { onDelete: "cascade" }),
    isVisible: boolean("is_visible").notNull().default(false),
    sellingPriceMinor: bigint("selling_price_minor", { mode: "number" }),
    compareAtPriceMinor: bigint("compare_at_price_minor", { mode: "number" }),
    shippingSurchargeMinor: bigint("shipping_surcharge_minor", {
      mode: "number",
    })
      .notNull()
      .default(0),
    customTailoringSurchargeMinor: bigint("custom_tailoring_surcharge_minor", {
      mode: "number",
    })
      .notNull()
      .default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.countryCode] }),
    index("idx_pmp_market_visible_price")
      .on(table.countryCode, table.sellingPriceMinor)
      .where(sql`${table.isVisible} = true`),
    check(
      "chk_pmp_visible_requires_price",
      sql`NOT ${table.isVisible} OR ${table.sellingPriceMinor} IS NOT NULL`,
    ),
  ],
);

