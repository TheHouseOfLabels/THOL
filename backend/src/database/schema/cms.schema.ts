import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  index,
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
import { cmsSectionTypeEnum, cmsStatusEnum } from "./enums";

export const cmsPages = pgTable(
  "cms_pages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: varchar("slug", { length: 140 }).notNull(),
    title: varchar("title", { length: 180 }).notNull(),
    description: text("description"),
    pageType: varchar("page_type", { length: 32 })
      .notNull()
      .default("editorial"),
    status: cmsStatusEnum("status").notNull().default("draft"),
    seoTitle: varchar("seo_title", { length: 180 }),
    seoDescription: varchar("seo_description", { length: 320 }),
    socialImageUrl: varchar("social_image_url", { length: 512 }),
    publishedTitle: varchar("published_title", { length: 180 }),
    publishedDescription: text("published_description"),
    publishedSeoTitle: varchar("published_seo_title", { length: 180 }),
    publishedSeoDescription: varchar("published_seo_description", { length: 320 }),
    publishedSocialImageUrl: varchar("published_social_image_url", { length: 512 }),
    draftPayloadJson: jsonb("draft_payload_json").$type<Record<
      string,
      unknown
    > | null>(),
    publishedPayloadJson: jsonb("published_payload_json").$type<Record<
      string,
      unknown
    > | null>(),
    version: integer("version").notNull().default(1),
    publishedVersion: integer("published_version"),
    scheduledPublishAt: timestamp("scheduled_publish_at", {
      withTimezone: true,
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    updatedByStaffId: uuid("updated_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    publishedByStaffId: uuid("published_by_staff_id").references(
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
    uniqueIndex("uq_cms_pages_slug").on(table.slug),
    index("idx_cms_pages_status_sched").on(
      table.status,
      table.scheduledPublishAt,
    ),
  ],
);

export const cmsSections = pgTable(
  "cms_sections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => cmsPages.id, { onDelete: "cascade" }),
    sectionKey: varchar("section_key", { length: 100 }).notNull(),
    sectionType: cmsSectionTypeEnum("section_type").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    subtitle: text("subtitle"),
    displayOrder: integer("display_order").notNull().default(0),
    isEnabled: boolean("is_enabled").notNull().default(true),
    status: cmsStatusEnum("status").notNull().default("draft"),
    desktopImageUrl: varchar("desktop_image_url", { length: 512 }),
    mobileImageUrl: varchar("mobile_image_url", { length: 512 }),
    videoUrl: varchar("video_url", { length: 512 }),
    ctaLabel: varchar("cta_label", { length: 100 }),
    ctaUrl: varchar("cta_url", { length: 512 }),
    configJson: jsonb("config_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    publishedConfigJson: jsonb("published_config_json").$type<Record<
      string,
      unknown
    > | null>(),
    productIdsJson: jsonb("product_ids_json")
      .$type<string[]>()
      .notNull()
      .default([]),
    collectionIdsJson: jsonb("collection_ids_json")
      .$type<string[]>()
      .notNull()
      .default([]),
    publishedTitle: varchar("published_title", { length: 200 }),
    publishedSubtitle: text("published_subtitle"),
    publishedDisplayOrder: integer("published_display_order"),
    publishedIsEnabled: boolean("published_is_enabled"),
    publishedDesktopImageUrl: varchar("published_desktop_image_url", { length: 512 }),
    publishedMobileImageUrl: varchar("published_mobile_image_url", { length: 512 }),
    publishedVideoUrl: varchar("published_video_url", { length: 512 }),
    publishedCtaLabel: varchar("published_cta_label", { length: 100 }),
    publishedCtaUrl: varchar("published_cta_url", { length: 512 }),
    publishedProductIdsJson: jsonb("published_product_ids_json").$type<string[] | null>(),
    publishedCollectionIdsJson: jsonb("published_collection_ids_json").$type<string[] | null>(),
    scheduledPublishAt: timestamp("scheduled_publish_at", {
      withTimezone: true,
    }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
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
    uniqueIndex("uq_cms_sections_page_key").on(table.pageId, table.sectionKey),
    index("idx_cms_sections_page_order").on(table.pageId, table.displayOrder),
    index("idx_cms_sections_status_sched").on(
      table.status,
      table.scheduledPublishAt,
    ),
    check("chk_cms_sections_order_nonneg", sql`${table.displayOrder} >= 0`),
  ],
);

export const cmsAssets = pgTable(
  "cms_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    storagePath: varchar("storage_path", { length: 512 }).notNull(),
    publicUrl: varchar("public_url", { length: 512 }).notNull(),
    mimeType: varchar("mime_type", { length: 80 }).notNull(),
    byteSize: integer("byte_size").notNull(),
    width: integer("width"),
    height: integer("height"),
    altText: varchar("alt_text", { length: 240 }),
    contentSha256: char("content_sha256", { length: 64 }).notNull(),
    uploadedByStaffId: uuid("uploaded_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_cms_assets_storage_path").on(table.storagePath),
  ],
);

export const cmsPublishHistory = pgTable(
  "cms_publish_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => cmsPages.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    action: varchar("action", { length: 32 }).notNull(),
    snapshotJson: jsonb("snapshot_json")
      .$type<Record<string, unknown>>()
      .notNull(),
    note: text("note"),
    actorStaffId: uuid("actor_staff_id").references(() => staffMembers.id, {
      onDelete: "set null",
    }),
    actorLabel: varchar("actor_label", { length: 160 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_cms_publish_history_page").on(table.pageId, table.createdAt),
  ],
);

export const cmsPreviewTokens = pgTable(
  "cms_preview_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => cmsPages.id, { onDelete: "cascade" }),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    createdByStaffId: uuid("created_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_cms_preview_tokens_hash").on(table.tokenHash),
    index("idx_cms_preview_tokens_page_exp").on(
      table.pageId,
      table.expiresAt,
    ),
  ],
);

export const cmsUploadConsumptions = pgTable("cms_upload_consumptions", {
  tokenSha256: char("token_sha256", { length: 64 }).primaryKey(),
  assetId: uuid("asset_id").notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

