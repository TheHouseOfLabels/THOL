import type { ResponsiveVariantsDto } from "@thol/contracts";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  categoryGroupEnum,
  collectionSelectionModeEnum,
  mediaKindEnum,
  mediaUploadStatusEnum,
  productStatusEnum,
  redirectEntityTypeEnum,
  sizeOptionEnum,
  variantStatusEnum,
} from "./enums";
import { taxClasses } from "./settings.schema";

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: varchar("slug", { length: 120 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description"),
    imageUrl: text("image_url"),
    parentId: uuid("parent_id").references((): AnyPgColumn => categories.id, {
      onDelete: "set null",
    }),
    groupType: categoryGroupEnum("group_type")
      .notNull()
      .default("silhouettes"),
    displayOrder: integer("display_order").notNull().default(0),
    isVisible: boolean("is_visible").notNull().default(true),
    legacyTermId: varchar("legacy_term_id", { length: 80 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_categories_slug").on(table.slug),
    index("idx_categories_visible_order").on(
      table.isVisible,
      table.displayOrder,
    ),
    check("chk_categories_display_order_nonneg", sql`${table.displayOrder} >= 0`),
    check(
      "chk_categories_no_self_parent",
      sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`,
    ),
  ],
);

export const collections = pgTable(
  "collections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: varchar("slug", { length: 120 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description"),
    bannerImageUrl: text("banner_image_url"),
    thumbnailUrl: text("thumbnail_url"),
    selectionMode: collectionSelectionModeEnum("selection_mode")
      .notNull()
      .default("manual"),
    automationRules: jsonb("automation_rules").$type<Record<
      string,
      unknown
    > | null>(),
    isFeatured: boolean("is_featured").notNull().default(false),
    isPublished: boolean("is_published").notNull().default(false),
    displayOrder: integer("display_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_collections_slug").on(table.slug),
    index("idx_collections_published_order").on(
      table.isPublished,
      table.displayOrder,
    ),
    check(
      "chk_collections_display_order_nonneg",
      sql`${table.displayOrder} >= 0`,
    ),
  ],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: varchar("slug", { length: 160 }).notNull(),
    skuBase: varchar("sku_base", { length: 80 }).notNull(),
    name: varchar("name", { length: 200 }).notNull(),
    subtitle: varchar("subtitle", { length: 260 }),
    shortDescription: text("short_description"),
    description: text("description").notNull(),
    brand: varchar("brand", { length: 120 })
      .notNull()
      .default("The House Of Labels"),
    productType: varchar("product_type", { length: 100 })
      .notNull()
      .default("Couture"),
    mainCategoryId: uuid("main_category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    subcategoryId: uuid("subcategory_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    taxClassId: uuid("tax_class_id").references(() => taxClasses.id, {
      onDelete: "set null",
    }),
    status: productStatusEnum("status").notNull().default("draft"),
    sellingPricePaise: bigint("selling_price_paise", {
      mode: "number",
    }).notNull(),
    compareAtPricePaise: bigint("compare_at_price_paise", { mode: "number" }),
    // STRICTLY INTERNAL FIELD: Never exposed publicly or granted to anon/authenticated SQL roles
    costPricePaise: bigint("cost_price_paise", { mode: "number" }),
    fabric: varchar("fabric", { length: 120 }),
    craftsmanshipNotes: text("craftsmanship_notes"),
    blouseNote: text("blouse_note"),
    stylingTip: text("styling_tip"),
    componentsCount: varchar("components_count", { length: 60 }),
    careInstructions: text("care_instructions"),
    weightGrams: integer("weight_grams"),
    lengthCm: integer("length_cm"),
    widthCm: integer("width_cm"),
    heightCm: integer("height_cm"),
    isCustomTailoringEnabled: boolean("is_custom_tailoring_enabled")
      .notNull()
      .default(false),
    customTailoringSurchargePaise: bigint(
      "custom_tailoring_surcharge_paise",
      { mode: "number" },
    )
      .notNull()
      .default(0),
    customTailoringLeadDays: integer("custom_tailoring_lead_days"),
    returnEligible: boolean("return_eligible").notNull().default(true),
    codEligible: boolean("cod_eligible").notNull().default(true),
    isShippingRestricted: boolean("is_shipping_restricted")
      .notNull()
      .default(false),
    isFeatured: boolean("is_featured").notNull().default(false),
    isBestseller: boolean("is_bestseller").notNull().default(false),
    isNewArrival: boolean("is_new_arrival").notNull().default(false),
    hasLookbookReel: boolean("has_lookbook_reel").notNull().default(false),
    swatchGroupKey: varchar("swatch_group_key", { length: 120 }),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    seoTitle: varchar("seo_title", { length: 160 }),
    seoDescription: varchar("seo_description", { length: 320 }),
    socialImageUrl: text("social_image_url"),
    legacyWooId: integer("legacy_woo_id"),
    legacySlug: varchar("legacy_slug", { length: 200 }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_products_slug").on(table.slug),
    uniqueIndex("uq_products_sku_base").on(table.skuBase),
    uniqueIndex("uq_products_legacy_woo_id")
      .on(table.legacyWooId)
      .where(sql`${table.legacyWooId} IS NOT NULL`),
    index("idx_products_status_category").on(table.status, table.mainCategoryId),
    index("idx_products_active_flags")
      .on(table.isNewArrival, table.isBestseller)
      .where(sql`${table.status} = 'active' AND ${table.deletedAt} IS NULL`),
    check(
      "chk_products_selling_price_nonneg",
      sql`${table.sellingPricePaise} >= 0`,
    ),
    check(
      "chk_products_compare_price_gte",
      sql`${table.compareAtPricePaise} IS NULL OR ${table.compareAtPricePaise} >= ${table.sellingPricePaise}`,
    ),
    check(
      "chk_products_cost_price_nonneg",
      sql`${table.costPricePaise} IS NULL OR ${table.costPricePaise} >= 0`,
    ),
    check(
      "chk_products_dimensions_nonneg",
      sql`(${table.weightGrams} IS NULL OR ${table.weightGrams} >= 0) AND (${table.lengthCm} IS NULL OR ${table.lengthCm} >= 0) AND (${table.widthCm} IS NULL OR ${table.widthCm} >= 0) AND (${table.heightCm} IS NULL OR ${table.heightCm} >= 0)`,
    ),
  ],
);

export const productCategories = pgTable(
  "product_categories",
  {
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.categoryId] }),
    index("idx_product_categories_category").on(table.categoryId),
  ],
);

export const collectionProducts = pgTable(
  "collection_products",
  {
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    addedAt: timestamp("added_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.collectionId, table.productId] }),
    index("idx_collection_products_order").on(
      table.collectionId,
      table.sortOrder,
    ),
  ],
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    sku: varchar("sku", { length: 80 }).notNull(),
    size: sizeOptionEnum("size").notNull(),
    colourName: varchar("colour_name", { length: 80 }).notNull(),
    colourHex: char("colour_hex", { length: 7 }),
    fabric: varchar("fabric", { length: 120 }),
    style: varchar("style", { length: 120 }),
    priceOverridePaise: bigint("price_override_paise", { mode: "number" }),
    variantImageId: uuid("variant_image_id"),
    isCustomTailoring: boolean("is_custom_tailoring").notNull().default(false),
    status: variantStatusEnum("status").notNull().default("active"),
    displayOrder: integer("display_order").notNull().default(0),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_product_variants_sku").on(table.sku),
    uniqueIndex("uq_product_variants_combo_active")
      .on(
        table.productId,
        table.size,
        sql`LOWER(BTRIM(${table.colourName}))`,
        sql`COALESCE(LOWER(BTRIM(${table.fabric})), '')`,
        sql`COALESCE(LOWER(BTRIM(${table.style})), '')`,
      )
      .where(sql`${table.deletedAt} IS NULL`),
    index("idx_product_variants_product").on(table.productId, table.status),
    check(
      "chk_product_variants_price_nonneg",
      sql`${table.priceOverridePaise} IS NULL OR ${table.priceOverridePaise} >= 0`,
    ),
    check(
      "chk_product_variants_hex_format",
      sql`${table.colourHex} IS NULL OR ${table.colourHex} ~ '^#[0-9A-Fa-f]{6}$'`,
    ),
  ],
);

export const productMedia = pgTable(
  "product_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").references(() => productVariants.id, {
      onDelete: "set null",
    }),
    storageBucket: varchar("storage_bucket", { length: 80 })
      .notNull()
      .default("public-catalog-media"),
    storagePath: text("storage_path").notNull(),
    publicUrl: text("public_url").notNull(),
    altText: varchar("alt_text", { length: 250 }),
    mediaKind: mediaKindEnum("media_kind").notNull().default("image"),
    uploadStatus: mediaUploadStatusEnum("upload_status")
      .notNull()
      .default("ready"),
    mimeType: varchar("mime_type", { length: 80 }),
    fileSizeBytes: integer("file_size_bytes"),
    widthPx: integer("width_px"),
    heightPx: integer("height_px"),
    contentHash: varchar("content_hash", { length: 64 }),
    assetVersion: integer("asset_version").notNull().default(1),
    responsiveVariants: jsonb("responsive_variants")
      .$type<ResponsiveVariantsDto>()
      .notNull()
      .default({}),
    failureReason: text("failure_reason"),
    versionTag: varchar("version_tag", { length: 40 }).notNull().default("v1"),
    isPrimary: boolean("is_primary").notNull().default(false),
    displayOrder: integer("display_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_product_media_product_order").on(
      table.productId,
      table.displayOrder,
    ),
    uniqueIndex("uq_product_media_primary")
      .on(table.productId)
      .where(sql`${table.isPrimary} = true`),
  ],
);

export const legacyUrlRedirects = pgTable(
  "legacy_url_redirects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacyPath: varchar("legacy_path", { length: 300 }).notNull(),
    targetPath: varchar("target_path", { length: 300 }).notNull(),
    entityType: redirectEntityTypeEnum("entity_type")
      .notNull()
      .default("product"),
    entityId: uuid("entity_id"),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    statusCode: integer("status_code").notNull().default(301),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_legacy_url_redirects_path").on(table.legacyPath),
    check(
      "chk_legacy_redirect_status_code",
      sql`${table.statusCode} IN (301, 302, 307, 308)`,
    ),
  ],
);
