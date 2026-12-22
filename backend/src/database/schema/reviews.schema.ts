import { sql } from "drizzle-orm";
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
import { products } from "./catalog.schema";
import { reviewStatusEnum } from "./enums";
import { orders, orderItems } from "./orders.schema";

export const productReviews = pgTable(
  "product_reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    orderItemId: uuid("order_item_id").references(() => orderItems.id, {
      onDelete: "set null",
    }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    reviewerDisplayName: varchar("reviewer_display_name", {
      length: 120,
    }).notNull(),
    rating: integer("rating").notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    body: text("body").notNull(),
    isVerifiedPurchase: boolean("is_verified_purchase")
      .notNull()
      .default(false),
    status: reviewStatusEnum("status").notNull().default("pending"),
    isFlagged: boolean("is_flagged").notNull().default(false),
    flagReason: text("flag_reason"),
    staffReply: text("staff_reply"),
    staffReplyByStaffId: uuid("staff_reply_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    staffReplyByLabel: varchar("staff_reply_by_label", { length: 160 }),
    staffRepliedAt: timestamp("staff_replied_at", { withTimezone: true }),
    moderatedByStaffId: uuid("moderated_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    moderatedAt: timestamp("moderated_at", { withTimezone: true }),
    moderationNote: text("moderation_note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_product_reviews_order_item")
      .on(table.orderItemId)
      .where(sql`${table.orderItemId} IS NOT NULL`),
    index("idx_product_reviews_product_status").on(
      table.productId,
      table.status,
      table.createdAt,
    ),
    index("idx_product_reviews_customer").on(table.customerId, table.createdAt),
    index("idx_product_reviews_status_flagged").on(
      table.status,
      table.isFlagged,
      table.createdAt,
    ),
    check(
      "chk_product_reviews_rating_range",
      sql`${table.rating} BETWEEN 1 AND 5`,
    ),
  ],
);

export const reviewMedia = pgTable(
  "review_media",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reviewId: uuid("review_id")
      .notNull()
      .references(() => productReviews.id, { onDelete: "cascade" }),
    storagePath: varchar("storage_path", { length: 512 }).notNull(),
    publicUrl: varchar("public_url", { length: 512 }).notNull(),
    mimeType: varchar("mime_type", { length: 80 }).notNull(),
    byteSize: integer("byte_size").notNull(),
    contentSha256: char("content_sha256", { length: 64 }).notNull(),
    displayOrder: integer("display_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_review_media_storage_path").on(table.storagePath),
    index("idx_review_media_review").on(table.reviewId, table.displayOrder),
  ],
);

