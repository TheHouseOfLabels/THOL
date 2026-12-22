import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { staffMembers, userProfiles } from "./auth-rbac.schema";

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => userProfiles.id, {
      onDelete: "set null",
    }),
    actorStaffId: uuid("actor_staff_id").references(() => staffMembers.id, {
      onDelete: "set null",
    }),
    actorEmail: varchar("actor_email", { length: 320 }),
    action: varchar("action", { length: 100 }).notNull(),
    entityType: varchar("entity_type", { length: 60 }).notNull(),
    entityId: varchar("entity_id", { length: 120 }).notNull(),
    summary: text("summary").notNull(),
    changesJson: jsonb("changes_json").$type<Record<string, unknown> | null>(),
    requestId: varchar("request_id", { length: 80 }),
    ipAddress: varchar("ip_address", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_audit_logs_entity").on(table.entityType, table.entityId),
    index("idx_audit_logs_created_at").on(table.createdAt),
  ],
);

