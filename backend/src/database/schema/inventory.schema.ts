import { sql, type SQL } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { customers, staffMembers } from "./auth-rbac.schema";
import { products, productVariants } from "./catalog.schema";
import {
  cartStatusEnum,
  inventoryMovementTypeEnum,
  inventoryVerificationStatusEnum,
  stockReservationStatusEnum,
} from "./enums";

export const inventoryBalances = pgTable(
  "inventory_balances",
  {
    variantId: uuid("variant_id")
      .primaryKey()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    onHandQty: integer("on_hand_qty").notNull().default(0),
    reservedQty: integer("reserved_qty").notNull().default(0),
    availableQty: integer("available_qty")
      .generatedAlwaysAs((): SQL => sql`on_hand_qty - reserved_qty`)
      .notNull(),
    soldQty: integer("sold_qty").notNull().default(0),
    returnedQty: integer("returned_qty").notNull().default(0),
    lowStockThreshold: integer("low_stock_threshold"),
    verificationStatus: inventoryVerificationStatusEnum("verification_status")
      .notNull()
      .default("unverified"),
    isTracked: boolean("is_tracked").notNull().default(true),
    comingSoon: boolean("coming_soon").notNull().default(false),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedByStaffId: uuid("verified_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    version: integer("version").notNull().default(1),
    lastStockUpdateAt: timestamp("last_stock_update_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_inventory_balances_product").on(table.productId),
    index("idx_inventory_balances_verification").on(
      table.verificationStatus,
      table.availableQty,
    ),
    check("chk_inventory_on_hand_nonneg", sql`${table.onHandQty} >= 0`),
    check("chk_inventory_reserved_nonneg", sql`${table.reservedQty} >= 0`),
    check(
      "chk_inventory_reserved_lte_on_hand",
      sql`${table.reservedQty} <= ${table.onHandQty}`,
    ),
    check("chk_inventory_sold_nonneg", sql`${table.soldQty} >= 0`),
    check("chk_inventory_returned_nonneg", sql`${table.returnedQty} >= 0`),
    check(
      "chk_inventory_threshold_nonneg",
      sql`${table.lowStockThreshold} IS NULL OR ${table.lowStockThreshold} >= 0`,
    ),
    check("chk_inventory_version_pos", sql`${table.version} >= 1`),
  ],
);

export const inventoryMovements = pgTable(
  "inventory_movements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    movementType: inventoryMovementTypeEnum("movement_type").notNull(),
    quantityChange: integer("quantity_change").notNull(),
    previousBalance: integer("previous_balance").notNull(),
    resultingBalance: integer("resulting_balance").notNull(),
    previousOnHand: integer("previous_on_hand").notNull(),
    resultingOnHand: integer("resulting_on_hand").notNull(),
    previousReserved: integer("previous_reserved").notNull(),
    resultingReserved: integer("resulting_reserved").notNull(),
    reason: text("reason").notNull(),
    referenceType: varchar("reference_type", { length: 60 }),
    referenceId: varchar("reference_id", { length: 120 }),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    inspectionApproved: boolean("inspection_approved"),
    actorType: varchar("actor_type", { length: 30 }).notNull().default("staff"),
    actorStaffId: uuid("actor_staff_id").references(() => staffMembers.id, {
      onDelete: "set null",
    }),
    actorLabel: varchar("actor_label", { length: 160 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_inventory_movements_idempotency").on(table.idempotencyKey),
    index("idx_inventory_movements_variant_created").on(
      table.variantId,
      table.createdAt,
    ),
    index("idx_inventory_movements_type_created").on(
      table.movementType,
      table.createdAt,
    ),
    index("idx_inventory_movements_ref")
      .on(table.referenceType, table.referenceId)
      .where(sql`${table.referenceId} IS NOT NULL`),
    check("chk_movements_qty_nonzero", sql`${table.quantityChange} <> 0`),
    check(
      "chk_movements_balances_nonneg",
      sql`${table.previousBalance} >= 0 AND ${table.resultingBalance} >= 0 AND ${table.previousOnHand} >= 0 AND ${table.resultingOnHand} >= 0 AND ${table.previousReserved} >= 0 AND ${table.resultingReserved} >= 0`,
    ),
    check(
      "chk_return_restock_requires_inspection",
      sql`${table.movementType} <> 'return_restock' OR (${table.inspectionApproved} = true AND ${table.referenceType} = 'return_inspection' AND ${table.referenceId} IS NOT NULL AND BTRIM(${table.referenceId}) <> '')`,
    ),
  ],
);

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "cascade",
    }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    status: cartStatusEnum("status").notNull().default("active"),
    couponCode: varchar("coupon_code", { length: 60 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_carts_active_customer")
      .on(table.customerId)
      .where(sql`${table.customerId} IS NOT NULL AND ${table.status} = 'active'`),
    uniqueIndex("uq_carts_active_guest")
      .on(table.guestTokenHash)
      .where(
        sql`${table.guestTokenHash} IS NOT NULL AND ${table.status} = 'active'`,
      ),
    check(
      "chk_carts_owner_present",
      sql`${table.customerId} IS NOT NULL OR ${table.guestTokenHash} IS NOT NULL`,
    ),
    check(
      "chk_carts_guest_hash_hex",
      sql`${table.guestTokenHash} IS NULL OR ${table.guestTokenHash} ~ '^[a-fA-F0-9]{64}$'`,
    ),
  ],
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    customMeasurements: text("custom_measurements"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_cart_items_line").on(
      table.cartId,
      table.variantId,
      sql`COALESCE(LOWER(BTRIM(${table.customMeasurements})), '')`,
    ),
    index("idx_cart_items_cart").on(table.cartId),
    check(
      "chk_cart_items_qty_bounds",
      sql`${table.quantity} BETWEEN 1 AND 10`,
    ),
  ],
);

export const stockReservations = pgTable(
  "stock_reservations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reservationGroupId: uuid("reservation_group_id").notNull(),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    cartId: uuid("cart_id").references(() => carts.id, {
      onDelete: "set null",
    }),
    checkoutReference: varchar("checkout_reference", { length: 120 }),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    status: stockReservationStatusEnum("status").notNull().default("active"),
    failureReason: text("failure_reason"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("uq_stock_reservations_idem_variant").on(
      table.idempotencyKey,
      table.variantId,
    ),
    index("idx_stock_reservations_active_expires")
      .on(table.expiresAt)
      .where(sql`${table.status} = 'active'`),
    index("idx_stock_reservations_group").on(table.reservationGroupId),
    index("idx_stock_reservations_cart")
      .on(table.cartId)
      .where(sql`${table.cartId} IS NOT NULL`),
    check("chk_stock_reservations_qty_pos", sql`${table.quantity} > 0`),
  ],
);

export const wishlistItems = pgTable(
  "wishlist_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "cascade",
    }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_wishlist_customer_product")
      .on(table.customerId, table.productId)
      .where(sql`${table.customerId} IS NOT NULL`),
    uniqueIndex("uq_wishlist_guest_product")
      .on(table.guestTokenHash, table.productId)
      .where(sql`${table.guestTokenHash} IS NOT NULL`),
    index("idx_wishlist_customer_created")
      .on(table.customerId, table.createdAt)
      .where(sql`${table.customerId} IS NOT NULL`),
    check(
      "chk_wishlist_owner_present",
      sql`${table.customerId} IS NOT NULL OR ${table.guestTokenHash} IS NOT NULL`,
    ),
    check(
      "chk_wishlist_guest_hash_hex",
      sql`${table.guestTokenHash} IS NULL OR ${table.guestTokenHash} ~ '^[a-fA-F0-9]{64}$'`,
    ),
  ],
);

export const backInStockAlerts = pgTable(
  "back_in_stock_alerts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 320 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_back_in_stock_variant_email").on(
      table.variantId,
      table.email,
    ),
    index("idx_back_in_stock_variant_status").on(table.variantId, table.status),
    index("idx_back_in_stock_product").on(table.productId, table.status),
    check(
      "chk_back_in_stock_status",
      sql`${table.status} IN ('active', 'notified', 'cancelled')`,
    ),
  ],
);

