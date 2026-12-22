import type { ManualShipmentStatus } from "@thol/contracts";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  date,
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
import { customers, staffMembers, userProfiles } from "./auth-rbac.schema";
import { products, productVariants } from "./catalog.schema";
import {
  emailChannelCategoryEnum,
  emailDeliveryStatusEnum,
  manualShipmentStatusEnum,
  returnInspectionStatusEnum,
  returnRequestTypeEnum,
  returnStageEnum,
  sizeOptionEnum,
  supportConversationStatusEnum,
  supportMessageVisibilityEnum,
  supportSenderTypeEnum,
} from "./enums";
import { orders, orderItems } from "./orders.schema";
import { refunds } from "./payments-coupons.schema";

export const shipments = pgTable(
  "shipments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    shipmentCode: varchar("shipment_code", { length: 32 }).notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    courierCompanyName: varchar("courier_company_name", { length: 120 }).notNull(),
    trackingNumber: varchar("tracking_number", { length: 120 }).notNull(),
    trackingUrl: varchar("tracking_url", { length: 512 }).notNull(),
    dispatchDate: timestamp("dispatch_date", { withTimezone: true }),
    estimatedDeliveryDate: date("estimated_delivery_date", { mode: "string" }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    status: manualShipmentStatusEnum("status")
      .notNull()
      .default("ready_for_dispatch"),
    itemIdsJson: jsonb("item_ids_json").$type<string[] | null>(),
    internalNotes: text("internal_notes"),
    createdByStaffId: uuid("created_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    createdByLabel: varchar("created_by_label", { length: 160 }),
    updatedByStaffId: uuid("updated_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    updatedByLabel: varchar("updated_by_label", { length: 160 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_shipments_code").on(table.shipmentCode),
    index("idx_shipments_order").on(table.orderId, table.createdAt),
    index("idx_shipments_status").on(table.status, table.updatedAt),
    index("idx_shipments_tracking_num").on(table.trackingNumber),
  ],
);

export const shipmentHistory = pgTable(
  "shipment_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    shipmentId: uuid("shipment_id")
      .notNull()
      .references(() => shipments.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: manualShipmentStatusEnum("from_status"),
    toStatus: manualShipmentStatusEnum("to_status")
      .$type<ManualShipmentStatus>()
      .notNull(),
    location: varchar("location", { length: 160 }),
    customerNote: text("customer_note"),
    internalNote: text("internal_note"),
    changesJson: jsonb("changes_json").$type<Record<string, unknown> | null>(),
    actorStaffId: uuid("actor_staff_id").references(() => staffMembers.id, {
      onDelete: "set null",
    }),
    actorLabel: varchar("actor_label", { length: 160 }),
    eventAt: timestamp("event_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_shipment_history_shipment").on(table.shipmentId, table.eventAt),
    index("idx_shipment_history_order").on(table.orderId, table.eventAt),
  ],
);

export const emailEvents = pgTable(
  "email_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    templateKey: varchar("template_key", { length: 64 }).notNull(),
    category: emailChannelCategoryEnum("category")
      .notNull()
      .default("transactional"),
    recipientEmail: varchar("recipient_email", { length: 320 }).notNull(),
    recipientName: varchar("recipient_name", { length: 160 }),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    shipmentId: uuid("shipment_id").references(() => shipments.id, {
      onDelete: "set null",
    }),
    returnRequestId: uuid("return_request_id").references(
      () => returnRequests.id,
      { onDelete: "set null" },
    ),
    supportConversationId: uuid("support_conversation_id").references(
      () => supportConversations.id,
      { onDelete: "set null" },
    ),
    subject: varchar("subject", { length: 240 }).notNull(),
    variablesJson: jsonb("variables_json")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    status: emailDeliveryStatusEnum("status").notNull().default("pending"),
    processingStartedAt: timestamp("processing_started_at", { withTimezone: true }),
    attemptCount: integer("attempt_count").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    nextRetryAt: timestamp("next_retry_at", { withTimezone: true }),
    resendMessageId: varchar("resend_message_id", { length: 120 }),
    lastError: text("last_error"),
    providerResponseJson: jsonb("provider_response_json").$type<Record<
      string,
      unknown
    > | null>(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    bouncedAt: timestamp("bounced_at", { withTimezone: true }),
    complainedAt: timestamp("complained_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_email_events_idempotency").on(table.idempotencyKey),
    uniqueIndex("uq_email_events_resend_msg_id")
      .on(table.resendMessageId)
      .where(sql`${table.resendMessageId} IS NOT NULL`),
    index("idx_email_events_status_retry").on(
      table.status,
      table.nextRetryAt,
      table.createdAt,
    ),
  ],
);

export const supportConversations = pgTable(
  "support_conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationCode: varchar("conversation_code", { length: 32 }).notNull(),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    customerName: varchar("customer_name", { length: 120 }).notNull(),
    customerEmail: varchar("customer_email", { length: 320 }).notNull(),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    orderNumber: varchar("order_number", { length: 32 }),
    channel: varchar("channel", { length: 40 })
      .notNull()
      .default("account_ticket"),
    subject: varchar("subject", { length: 200 }).notNull(),
    status: supportConversationStatusEnum("status")
      .notNull()
      .default("unassigned"),
    assignedStaffId: uuid("assigned_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    assignedStaffName: varchar("assigned_staff_name", { length: 160 }),
    unreadByStaff: boolean("unread_by_staff").notNull().default(true),
    unreadByCustomer: boolean("unread_by_customer").notNull().default(false),
    lastMessagePreview: text("last_message_preview"),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true })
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
    uniqueIndex("uq_support_conversations_code").on(table.conversationCode),
    check(
      "chk_support_conv_owner_present",
      sql`${table.customerId} IS NOT NULL OR ${table.guestTokenHash} IS NOT NULL`,
    ),
  ],
);

export const supportMessages = pgTable(
  "support_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => supportConversations.id, { onDelete: "cascade" }),
    senderType: supportSenderTypeEnum("sender_type").notNull(),
    visibility: supportMessageVisibilityEnum("visibility")
      .notNull()
      .default("customer_visible"),
    senderUserId: uuid("sender_user_id").references(() => userProfiles.id, {
      onDelete: "set null",
    }),
    senderStaffId: uuid("sender_staff_id").references(() => staffMembers.id, {
      onDelete: "set null",
    }),
    senderName: varchar("sender_name", { length: 160 }).notNull(),
    body: text("body").notNull(),
    attachmentPath: varchar("attachment_path", { length: 512 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_support_messages_conv").on(table.conversationId, table.createdAt),
    check(
      "chk_support_internal_note_visibility",
      sql`${table.senderType} <> 'internal_note' OR ${table.visibility} = 'internal_only'`,
    ),
  ],
);

export const returnRequests = pgTable(
  "return_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    returnCode: varchar("return_code", { length: 32 }).notNull(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    orderNumber: varchar("order_number", { length: 32 }).notNull(),
    orderItemId: uuid("order_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    customerId: uuid("customer_id").references(() => customers.id, {
      onDelete: "set null",
    }),
    guestTokenHash: char("guest_token_hash", { length: 64 }),
    customerName: varchar("customer_name", { length: 120 }).notNull(),
    customerEmail: varchar("customer_email", { length: 320 }).notNull(),
    requestType: returnRequestTypeEnum("request_type")
      .notNull()
      .default("return"),
    quantity: integer("quantity").notNull().default(1),
    stage: returnStageEnum("stage").notNull().default("return_requested"),
    reason: varchar("reason", { length: 160 }).notNull(),
    customerDescription: text("customer_description").notNull(),
    exchangePreferredSize: sizeOptionEnum("exchange_preferred_size"),
    reverseCourierName: varchar("reverse_courier_name", { length: 120 }),
    reverseTrackingNumber: varchar("reverse_tracking_number", { length: 120 }),
    reverseTrackingUrl: varchar("reverse_tracking_url", { length: 512 }),
    reverseDispatchDate: timestamp("reverse_dispatch_date", {
      withTimezone: true,
    }),
    inspectionStatus: returnInspectionStatusEnum("inspection_status")
      .notNull()
      .default("pending"),
    inspectionNotes: text("inspection_notes"),
    inspectedByStaffId: uuid("inspected_by_staff_id").references(
      () => staffMembers.id,
      { onDelete: "set null" },
    ),
    inspectedAt: timestamp("inspected_at", { withTimezone: true }),
    restocked: boolean("restocked").notNull().default(false),
    restockedAt: timestamp("restocked_at", { withTimezone: true }),
    reverseShippingFeePaise: bigint("reverse_shipping_fee_paise", {
      mode: "number",
    })
      .notNull()
      .default(0),
    refundAmountPaise: bigint("refund_amount_paise", { mode: "number" }),
    refundId: uuid("refund_id").references(() => refunds.id, {
      onDelete: "set null",
    }),
    terminalOutcome: varchar("terminal_outcome", { length: 24 })
      .notNull()
      .default("pending"),
    replacementOrderId: uuid("replacement_order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    currencyCode: char("currency_code", { length: 3 }).notNull().default("INR"),
    currencyMinorUnit: smallint("currency_minor_unit").notNull().default(2),
    internalNotes: text("internal_notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_return_requests_code").on(table.returnCode),
    index("idx_return_requests_order").on(table.orderId, table.createdAt),
    index("idx_return_requests_stage").on(table.stage, table.updatedAt),
  ],
);

export const returnHistory = pgTable(
  "return_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    returnRequestId: uuid("return_request_id")
      .notNull()
      .references(() => returnRequests.id, { onDelete: "cascade" }),
    fromStage: returnStageEnum("from_stage"),
    toStage: returnStageEnum("to_stage").notNull(),
    actorType: varchar("actor_type", { length: 30 }).notNull().default("system"),
    actorStaffId: uuid("actor_staff_id").references(() => staffMembers.id, {
      onDelete: "set null",
    }),
    actorLabel: varchar("actor_label", { length: 160 }),
    customerNote: text("customer_note"),
    internalNote: text("internal_note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_return_history_req").on(table.returnRequestId, table.createdAt),
  ],
);

