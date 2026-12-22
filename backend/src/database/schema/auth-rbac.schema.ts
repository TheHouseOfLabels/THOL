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
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  adminRoleEnum,
  customerStatusEnum,
  permissionActionEnum,
  permissionModuleEnum,
  sizeOptionEnum,
  staffStatusEnum,
} from "./enums";

export const userProfiles = pgTable(
  "user_profiles",
  {
    id: uuid("id").primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    fullName: varchar("full_name", { length: 160 }).notNull(),
    phone: varchar("phone", { length: 30 }),
    preferredSize: sizeOptionEnum("preferred_size"),
    marketingEmailOptIn: boolean("marketing_email_opt_in")
      .notNull()
      .default(false),
    transactionalEmailOptIn: boolean("transactional_email_opt_in")
      .notNull()
      .default(true),
    privateAppointmentsOptIn: boolean("private_appointments_opt_in")
      .notNull()
      .default(false),
    marketingUnsubscribedAt: timestamp("marketing_unsubscribed_at", {
      withTimezone: true,
    }),
    marketingUnsubscribeToken: varchar("marketing_unsubscribe_token", {
      length: 96,
    }),
    emailSuppressed: boolean("email_suppressed").notNull().default(false),
    emailSuppressionReason: varchar("email_suppression_reason", {
      length: 120,
    }),
    whatsappOrderUpdates: boolean("whatsapp_order_updates")
      .notNull()
      .default(true),
    emailVerified: boolean("email_verified").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("uq_user_profiles_email").on(table.email)],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userProfiles.id, { onDelete: "cascade" }),
    status: customerStatusEnum("status").notNull().default("active"),
    segmentTag: varchar("segment_tag", { length: 60 }),
    totalOrdersCount: integer("total_orders_count").notNull().default(0),
    lifetimeSpendPaise: bigint("lifetime_spend_paise", { mode: "number" })
      .notNull()
      .default(0),
    lifetimeSpendByCurrency: jsonb("lifetime_spend_by_currency")
      .$type<Record<string, number>>()
      .notNull()
      .default({}),
    lastOrderAt: timestamp("last_order_at", { withTimezone: true }),
    internalNotes: text("internal_notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_customers_user_id").on(table.userId),
    index("idx_customers_status").on(table.status),
    check("chk_customers_orders_nonneg", sql`${table.totalOrdersCount} >= 0`),
    check(
      "chk_customers_spend_nonneg",
      sql`${table.lifetimeSpendPaise} >= 0`,
    ),
  ],
);

export const customerAddresses = pgTable(
  "customer_addresses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 40 }).notNull().default("Home"),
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
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_customer_addresses_customer").on(table.customerId),
    uniqueIndex("uq_customer_addresses_default")
      .on(table.customerId)
      .where(sql`${table.isDefault} = true`),
    check(
      "chk_customer_addresses_indian_pincode",
      sql`${table.pincode} ~ '^[1-9][0-9]{5}$'`,
    ),
    check(
      "chk_customer_addresses_label",
      sql`${table.label} IN ('Home', 'Work', 'Other')`,
    ),
  ],
);

export const staffRoles = pgTable(
  "staff_roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roleKey: adminRoleEnum("role_key").notNull(),
    displayName: varchar("display_name", { length: 80 }).notNull(),
    description: text("description").notNull(),
    requiresMfaForElevated: boolean("requires_mfa_for_elevated")
      .notNull()
      .default(false),
    isSystemRole: boolean("is_system_role").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("uq_staff_roles_key").on(table.roleKey)],
);

export const permissions = pgTable(
  "permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    moduleKey: permissionModuleEnum("module_key").notNull(),
    actionKey: permissionActionEnum("action_key").notNull(),
    permissionKey: varchar("permission_key", { length: 80 }).notNull(),
    description: varchar("description", { length: 240 }),
    isElevatedMfa: boolean("is_elevated_mfa").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_permissions_key").on(table.permissionKey),
    uniqueIndex("uq_permissions_module_action").on(
      table.moduleKey,
      table.actionKey,
    ),
  ],
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => staffRoles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    grantedAt: timestamp("granted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })],
);

export const staffMembers = pgTable(
  "staff_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userProfiles.id, { onDelete: "restrict" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => staffRoles.id, { onDelete: "restrict" }),
    status: staffStatusEnum("status").notNull().default("invited"),
    isActive: boolean("is_active").notNull().default(true),
    mfaRequired: boolean("mfa_required").notNull().default(true),
    invitedByUserId: uuid("invited_by_user_id").references(
      () => userProfiles.id,
      { onDelete: "set null" },
    ),
    invitedAt: timestamp("invited_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    deactivationReason: text("deactivation_reason"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_staff_members_user_id").on(table.userId),
    index("idx_staff_members_role_active").on(table.roleId, table.isActive),
    check(
      "chk_staff_disabled_inactive",
      sql`${table.status} <> 'disabled' OR ${table.isActive} = false`,
    ),
  ],
);

export const staffRoleAssignments = pgTable(
  "staff_role_assignments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    staffMemberId: uuid("staff_member_id")
      .notNull()
      .references(() => staffMembers.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => staffRoles.id, { onDelete: "restrict" }),
    assignedByUserId: uuid("assigned_by_user_id").references(
      () => userProfiles.id,
      { onDelete: "set null" },
    ),
    isPrimary: boolean("is_primary").notNull().default(true),
    assignedAt: timestamp("assigned_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("uq_staff_role_assignment_pair").on(
      table.staffMemberId,
      table.roleId,
    ),
    uniqueIndex("uq_staff_role_assignment_primary")
      .on(table.staffMemberId)
      .where(sql`${table.isPrimary} = true`),
  ],
);

