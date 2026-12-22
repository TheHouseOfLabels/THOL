import { sql } from "drizzle-orm";
import {
  boolean,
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
import { customers, staffMembers, userProfiles } from "./auth-rbac.schema";
import {
  campaignRecipientStatusEnum,
  campaignStatusEnum,
  campaignTypeEnum,
} from "./enums";

export const emailSuppressions = pgTable(
  "email_suppressions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    reason: varchar("reason", { length: 40 }).notNull(),
    source: varchar("source", { length: 80 }).notNull().default("system"),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    metadataJson: jsonb("metadata_json").$type<Record<
      string,
      unknown
    > | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_email_suppressions_email").on(table.email),
    index("idx_email_suppressions_reason").on(table.reason, table.createdAt),
  ],
);

export const marketingCampaigns = pgTable(
  "marketing_campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignCode: varchar("campaign_code", { length: 32 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    campaignType: campaignTypeEnum("campaign_type").notNull(),
    status: campaignStatusEnum("status").notNull().default("draft"),
    subject: varchar("subject", { length: 240 }).notNull(),
    previewText: varchar("preview_text", { length: 240 }),
    headline: varchar("headline", { length: 200 }).notNull(),
    bodyText: text("body_text").notNull(),
    heroImageUrl: varchar("hero_image_url", { length: 512 }),
    ctaLabel: varchar("cta_label", { length: 80 }),
    ctaUrl: varchar("cta_url", { length: 512 }),
    targetSegmentSlug: varchar("target_segment_slug", { length: 80 }),
    customRecipientEmailsJson: jsonb("custom_recipient_emails_json")
      .$type<string[]>()
      .notNull()
      .default([]),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    sendStartedAt: timestamp("send_started_at", { withTimezone: true }),
    sendLeaseExpiresAt: timestamp("send_lease_expires_at", { withTimezone: true }),
    sendCompletedAt: timestamp("send_completed_at", { withTimezone: true }),
    totalTargeted: integer("total_targeted").notNull().default(0),
    totalSent: integer("total_sent").notNull().default(0),
    totalDelivered: integer("total_delivered").notNull().default(0),
    totalBounced: integer("total_bounced").notNull().default(0),
    totalComplained: integer("total_complained").notNull().default(0),
    totalOpened: integer("total_opened").notNull().default(0),
    totalClicked: integer("total_clicked").notNull().default(0),
    totalUnsubscribed: integer("total_unsubscribed").notNull().default(0),
    totalSkippedSuppressed: integer("total_skipped_suppressed")
      .notNull()
      .default(0),
    totalFailed: integer("total_failed").notNull().default(0),
    idempotencyKey: varchar("idempotency_key", { length: 160 }),
    lastError: text("last_error"),
    createdByStaffId: uuid("created_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    approvedByStaffId: uuid("approved_by_staff_id").references(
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
    uniqueIndex("uq_marketing_campaigns_code").on(table.campaignCode),
    uniqueIndex("uq_marketing_campaigns_idem")
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("idx_marketing_campaigns_status_sched").on(
      table.status,
      table.scheduledFor,
    ),
  ],
);

export const campaignRecipients = pgTable(
  "campaign_recipients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => marketingCampaigns.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => userProfiles.id, {
      onDelete: "set null",
    }),
    recipientEmail: varchar("recipient_email", { length: 320 }).notNull(),
    recipientName: varchar("recipient_name", { length: 160 }),
    status: campaignRecipientStatusEnum("status").notNull().default("pending"),
    idempotencyKey: varchar("idempotency_key", { length: 220 }).notNull(),
    unsubscribeToken: varchar("unsubscribe_token", { length: 96 }).notNull(),
    resendMessageId: varchar("resend_message_id", { length: 120 }),
    errorMessage: text("error_message"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    complainedAt: timestamp("complained_at", { withTimezone: true }),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_campaign_recipients_campaign_email").on(
      table.campaignId,
      table.recipientEmail,
    ),
    uniqueIndex("uq_campaign_recipients_idempotency").on(table.idempotencyKey),
    uniqueIndex("uq_campaign_recipients_unsub_token").on(
      table.unsubscribeToken,
    ),
    uniqueIndex("uq_campaign_recipients_resend_msg_id")
      .on(table.resendMessageId)
      .where(sql`${table.resendMessageId} IS NOT NULL`),
    index("idx_campaign_recipients_campaign_status").on(
      table.campaignId,
      table.status,
    ),
  ],
);

export const campaignEvents = pgTable(
  "campaign_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => marketingCampaigns.id, { onDelete: "cascade" }),
    recipientId: uuid("recipient_id").references(() => campaignRecipients.id, {
      onDelete: "cascade",
    }),
    eventType: varchar("event_type", { length: 40 }).notNull(),
    externalEventId: varchar("external_event_id", { length: 160 }),
    payloadJson: jsonb("payload_json").$type<Record<
      string,
      unknown
    > | null>(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_campaign_events_external_id")
      .on(table.externalEventId)
      .where(sql`${table.externalEventId} IS NOT NULL`),
    index("idx_campaign_events_campaign").on(
      table.campaignId,
      table.occurredAt,
    ),
  ],
);

export const newsletterLeads = pgTable(
  "newsletter_leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    phone: varchar("phone", { length: 24 }),
    fullName: varchar("full_name", { length: 160 }),
    source: varchar("source", { length: 60 }).notNull().default("welcome_popup"),
    consentPromotionalEmail: boolean("consent_promotional_email")
      .notNull()
      .default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_newsletter_leads_email").on(table.email),
    index("idx_newsletter_leads_created").on(table.createdAt),
  ],
);

