import { Injectable } from "@nestjs/common";
import type { AuthenticatedActorDto } from "@thol/contracts";
import { desc, eq } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import { auditLogs } from "../../database/schema";

export interface RecordAuditParams {
  actor?: AuthenticatedActorDto | null;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  changesJson?: Record<string, unknown> | null;
  requestId?: string | null;
  ipAddress?: string | null;
}

const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|authorization|costprice|cost_price|apikey|api_key|card|cvv)/i;

function redactSensitiveChanges(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveChanges(item, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = "[REDACTED]";
    } else {
      out[k] = redactSensitiveChanges(v, seen);
    }
  }
  return out;
}

@Injectable()
export class AuditService {
  constructor(private readonly dbService: DatabaseService) {}

  async record(params: RecordAuditParams, tx?: DrizzleDb): Promise<void> {
    const client = tx ?? this.dbService.db;
    const sanitizedChanges = params.changesJson
      ? (redactSensitiveChanges(params.changesJson) as Record<string, unknown>)
      : null;
    await client.insert(auditLogs).values({
      actorUserId: params.actor?.userId ?? null,
      actorStaffId: params.actor?.staffId ?? null,
      actorEmail: params.actor?.email ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      summary: params.summary,
      changesJson: sanitizedChanges,
      requestId: params.requestId ?? null,
      ipAddress: params.ipAddress ?? null,
    });
  }

  async listRecent(limit = 50, entityType?: string) {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const query = this.dbService.db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(safeLimit);

    if (entityType) {
      return this.dbService.db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.entityType, entityType))
        .orderBy(desc(auditLogs.createdAt))
        .limit(safeLimit);
    }

    return query;
  }
}

