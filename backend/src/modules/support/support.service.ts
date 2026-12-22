import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AdminReplySupportInput,
  AdminSupportQueryInput,
  AdminUpdateConversationInput,
  AuthenticatedActorDto,
  CreateCustomerSupportMessageInput,
  CreateSupportConversationInput,
  SupportConversationAdminDto,
  SupportConversationPublicDto,
  SupportMessageAdminDto,
  SupportMessagePublicDto,
} from "@thol/contracts";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  orders,
  staffMembers,
  supportConversations,
  supportMessages,
  userProfiles,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { NotificationsService } from "../notifications/notifications.service";

@Injectable()
export class SupportService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async createCustomerConversation(
    owner: StoreOwnerContext,
    input: CreateSupportConversationInput,
  ): Promise<SupportConversationPublicDto> {
    const convId = await this.dbService.withTransaction(async (tx) => {
      let customerName = input.customerName?.trim() ?? "";
      let customerEmail = input.customerEmail?.trim().toLowerCase() ?? "";

      if (owner.kind === "customer") {
        const [prof] = await tx
          .select()
          .from(userProfiles)
          .where(eq(userProfiles.id, owner.userId))
          .limit(1);
        customerName = customerName || prof?.fullName || "Valued Patron";
        customerEmail = customerEmail || prof?.email || owner.email;
      }

      if (!customerName || !customerEmail) {
        throw new BadRequestException({
          code: "CONTACT_DETAILS_REQUIRED",
          message:
            "Customer name and email address are required to open a support thread",
        });
      }

      let linkedOrderId: string | null = null;
      let linkedOrderNumber: string | null = null;

      if (input.orderNumber?.trim()) {
        const normOrderNum = input.orderNumber.trim().toUpperCase();
        const ownerCond =
          owner.kind === "customer"
            ? eq(orders.customerId, owner.customerId)
            : eq(orders.guestTokenHash, owner.guestTokenHash);

        const [ord] = await tx
          .select({ id: orders.id, orderNumber: orders.orderNumber })
          .from(orders)
          .where(and(eq(orders.orderNumber, normOrderNum), ownerCond))
          .limit(1);

        if (!ord) {
          throw new NotFoundException({
            code: "ORDER_NOT_FOUND",
            message: `Order ${normOrderNum} not found in current session`,
          });
        }
        linkedOrderId = ord.id;
        linkedOrderNumber = ord.orderNumber;
      }

      const conversationCode = `SUP-${new Date().getUTCFullYear()}-${randomBytes(3)
        .toString("hex")
        .toUpperCase()}`;
      const now = new Date();
      const preview = input.message.trim().slice(0, 180);

      const [conv] = await tx
        .insert(supportConversations)
        .values({
          conversationCode,
          customerId: owner.kind === "customer" ? owner.customerId : null,
          guestTokenHash: owner.kind === "guest" ? owner.guestTokenHash : null,
          customerName,
          customerEmail,
          orderId: linkedOrderId,
          orderNumber: linkedOrderNumber,
          channel: input.channel,
          subject: input.subject.trim(),
          status: "unassigned",
          unreadByStaff: true,
          unreadByCustomer: false,
          lastMessagePreview: preview,
          lastMessageAt: now,
        })
        .returning();

      await tx.insert(supportMessages).values({
        conversationId: conv!.id,
        senderType: "customer",
        visibility: "customer_visible",
        senderUserId: owner.kind === "customer" ? owner.userId : null,
        senderName: customerName,
        body: input.message.trim(),
      });

      return conv!.id;
    });

    return this.getCustomerConversationDetail(owner, convId);
  }

  async listCustomerConversations(
    owner: StoreOwnerContext | null,
  ): Promise<{ items: SupportConversationPublicDto[] }> {
    if (!owner) {
      return { items: [] };
    }

    const ownerCond =
      owner.kind === "customer"
        ? eq(supportConversations.customerId, owner.customerId)
        : eq(supportConversations.guestTokenHash, owner.guestTokenHash);

    const rows = await this.dbService.db
      .select()
      .from(supportConversations)
      .where(ownerCond)
      .orderBy(desc(supportConversations.lastMessageAt))
      .limit(50);

    const hydrated = await this.hydrateConversations(rows, {
      includeInternalNotes: false,
    });
    return { items: hydrated.map((c) => this.toPublicDto(c)) };
  }

  async getCustomerConversationDetail(
    owner: StoreOwnerContext | null,
    conversationId: string,
  ): Promise<SupportConversationPublicDto> {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Active customer or session cookie required",
      });
    }

    const ownerCond =
      owner.kind === "customer"
        ? eq(supportConversations.customerId, owner.customerId)
        : eq(supportConversations.guestTokenHash, owner.guestTokenHash);

    const [row] = await this.dbService.db
      .select()
      .from(supportConversations)
      .where(and(eq(supportConversations.id, conversationId), ownerCond))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "CONVERSATION_NOT_FOUND",
        message: "Support conversation not found for current session",
      });
    }

    if (row.unreadByCustomer) {
      await this.dbService.db
        .update(supportConversations)
        .set({ unreadByCustomer: false, updatedAt: new Date() })
        .where(eq(supportConversations.id, row.id));
      row.unreadByCustomer = false;
    }

    const hydrated = await this.hydrateConversations([row], {
      includeInternalNotes: false,
    });
    return this.toPublicDto(hydrated[0]!);
  }

  async addCustomerMessage(
    owner: StoreOwnerContext | null,
    conversationId: string,
    input: CreateCustomerSupportMessageInput,
  ): Promise<SupportConversationPublicDto> {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Active customer or session cookie required",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      const ownerCond =
        owner.kind === "customer"
          ? eq(supportConversations.customerId, owner.customerId)
          : eq(supportConversations.guestTokenHash, owner.guestTokenHash);

      const [conv] = await tx
        .select()
        .from(supportConversations)
        .where(and(eq(supportConversations.id, conversationId), ownerCond))
        .for("update")
        .limit(1);

      if (!conv) {
        throw new NotFoundException({
          code: "CONVERSATION_NOT_FOUND",
          message: "Support conversation not found for current session",
        });
      }

      if (conv.status === "archived") {
        throw new ConflictException({
          code: "CONVERSATION_ARCHIVED",
          message: "Archived conversations cannot accept new customer messages",
        });
      }

      const now = new Date();
      const body = input.body.trim();

      await tx.insert(supportMessages).values({
        conversationId: conv.id,
        senderType: "customer",
        visibility: "customer_visible",
        senderUserId: owner.kind === "customer" ? owner.userId : null,
        senderName: conv.customerName,
        body,
      });

      const nextStatus =
        conv.status === "resolved" || conv.status === "pending"
          ? "open"
          : conv.status;

      await tx
        .update(supportConversations)
        .set({
          status: nextStatus,
          unreadByStaff: true,
          lastMessagePreview: body.slice(0, 180),
          lastMessageAt: now,
          updatedAt: now,
        })
        .where(eq(supportConversations.id, conv.id));
    });

    return this.getCustomerConversationDetail(owner, conversationId);
  }

  async listAdminConversations(
    query: AdminSupportQueryInput,
    actor: AuthenticatedActorDto,
  ) {
    const conditions = [];
    if (query.status) {
      conditions.push(eq(supportConversations.status, query.status));
    }
    if (query.assignedToMe && actor.staffId) {
      conditions.push(eq(supportConversations.assignedStaffId, actor.staffId));
    }
    if (query.q) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(
          ilike(supportConversations.conversationCode, pattern),
          ilike(supportConversations.customerName, pattern),
          ilike(supportConversations.customerEmail, pattern),
          ilike(supportConversations.subject, pattern),
          ilike(supportConversations.orderNumber, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [rows, totalRows] = await Promise.all([
      this.dbService.db
        .select()
        .from(supportConversations)
        .where(whereClause)
        .orderBy(desc(supportConversations.lastMessageAt))
        .limit(query.limit)
        .offset(offset),
      this.dbService.db
        .select({ count: sql<number>`count(*)::int` })
        .from(supportConversations)
        .where(whereClause),
    ]);

    const hydrated = await this.hydrateConversations(rows, {
      includeInternalNotes: true,
    });
    const total = totalRows[0]?.count ?? 0;

    return {
      data: hydrated,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getAdminConversationDetail(
    conversationId: string,
  ): Promise<SupportConversationAdminDto> {
    const [row] = await this.dbService.db
      .select()
      .from(supportConversations)
      .where(eq(supportConversations.id, conversationId))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "CONVERSATION_NOT_FOUND",
        message: "Support conversation not found",
      });
    }

    if (row.unreadByStaff) {
      await this.dbService.db
        .update(supportConversations)
        .set({ unreadByStaff: false, updatedAt: new Date() })
        .where(eq(supportConversations.id, row.id));
      row.unreadByStaff = false;
    }

    const hydrated = await this.hydrateConversations([row], {
      includeInternalNotes: true,
    });
    return hydrated[0]!;
  }

  async postAdminMessage(
    actor: AuthenticatedActorDto,
    conversationId: string,
    input: AdminReplySupportInput,
  ): Promise<SupportConversationAdminDto> {
    const { emailIds } = await this.dbService.withTransaction(async (tx) => {
      const [conv] = await tx
        .select()
        .from(supportConversations)
        .where(eq(supportConversations.id, conversationId))
        .for("update")
        .limit(1);

      if (!conv) {
        throw new NotFoundException({
          code: "CONVERSATION_NOT_FOUND",
          message: "Support conversation not found",
        });
      }

      const [staffProf] = await tx
        .select({ fullName: userProfiles.fullName })
        .from(userProfiles)
        .where(eq(userProfiles.id, actor.userId))
        .limit(1);

      const senderName = staffProf?.fullName ?? actor.email;
      const isInternal = input.visibility === "internal_only";
      const body = input.body.trim();
      const now = new Date();

      const [msgRow] = await tx
        .insert(supportMessages)
        .values({
          conversationId: conv.id,
          senderType: isInternal ? "internal_note" : "staff",
          visibility: input.visibility,
          senderUserId: actor.userId,
          senderStaffId: actor.staffId,
          senderName,
          body,
        })
        .returning();

      await tx
        .update(supportConversations)
        .set({
          assignedStaffId: conv.assignedStaffId ?? actor.staffId,
          assignedStaffName: conv.assignedStaffName ?? senderName,
          status:
            !isInternal && conv.status === "unassigned" ? "open" : conv.status,
          unreadByStaff: false,
          unreadByCustomer: isInternal ? conv.unreadByCustomer : true,
          ...(isInternal
            ? {}
            : { lastMessagePreview: body.slice(0, 180), lastMessageAt: now }),
          updatedAt: now,
        })
        .where(eq(supportConversations.id, conv.id));

      await this.auditService.record(
        {
          actor,
          action: isInternal ? "support.internal_note" : "support.reply",
          entityType: "support_conversation",
          entityId: conv.id,
          summary: `${isInternal ? "Internal note" : "Customer reply"} added on ${conv.conversationCode}`,
        },
        tx,
      );

      const queuedIds: Array<string | null> = [];
      // Strictly ONLY send email for customer_visible replies — NEVER for internal_only notes
      if (!isInternal && input.notifyCustomerByEmail !== false) {
        queuedIds.push(
          await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `support:reply:${msgRow!.id}`,
            templateKey: "support_reply",
            category: "transactional",
            recipientEmail: conv.customerEmail,
            recipientName: conv.customerName,
            customerId: conv.customerId,
            orderId: conv.orderId,
            supportConversationId: conv.id,
            variables: {
              customerName: conv.customerName,
              conversationCode: conv.conversationCode,
              conversationSubject: conv.subject,
              replyBody: body,
            },
          }),
        );
      }

      return { emailIds: queuedIds };
    });

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    return this.getAdminConversationDetail(conversationId);
  }

  async updateConversationMeta(
    actor: AuthenticatedActorDto,
    conversationId: string,
    input: AdminUpdateConversationInput,
  ): Promise<SupportConversationAdminDto> {
    await this.dbService.withTransaction(async (tx) => {
      const [conv] = await tx
        .select()
        .from(supportConversations)
        .where(eq(supportConversations.id, conversationId))
        .for("update")
        .limit(1);

      if (!conv) {
        throw new NotFoundException({
          code: "CONVERSATION_NOT_FOUND",
          message: "Support conversation not found",
        });
      }

      let assignedName = conv.assignedStaffName;
      if (input.assignedStaffId !== undefined) {
        if (input.assignedStaffId === null) {
          assignedName = null;
        } else {
          const [staffRow] = await tx
            .select({ fullName: userProfiles.fullName })
            .from(staffMembers)
            .innerJoin(userProfiles, eq(staffMembers.userId, userProfiles.id))
            .where(eq(staffMembers.id, input.assignedStaffId))
            .limit(1);
          if (!staffRow) {
            throw new NotFoundException({
              code: "STAFF_NOT_FOUND",
              message: "Assigned staff member not found",
            });
          }
          assignedName = staffRow.fullName;
        }
      }

      await tx
        .update(supportConversations)
        .set({
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.assignedStaffId !== undefined
            ? {
                assignedStaffId: input.assignedStaffId,
                assignedStaffName: assignedName,
              }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(supportConversations.id, conv.id));

      await this.auditService.record(
        {
          actor,
          action: "support.update",
          entityType: "support_conversation",
          entityId: conv.id,
          summary: `Updated metadata on ${conv.conversationCode}`,
          changesJson: {
            status: input.status ?? conv.status,
            assignedStaffId:
              input.assignedStaffId !== undefined
                ? input.assignedStaffId
                : conv.assignedStaffId,
          },
        },
        tx,
      );
    });

    return this.getAdminConversationDetail(conversationId);
  }

  private toPublicDto(
    admin: SupportConversationAdminDto,
  ): SupportConversationPublicDto {
    return {
      id: admin.id,
      conversationCode: admin.conversationCode,
      orderNumber: admin.orderNumber,
      channel: admin.channel,
      subject: admin.subject,
      status: admin.status,
      unreadByCustomer: admin.unreadByCustomer,
      lastMessagePreview: admin.lastMessagePreview,
      lastMessageAt: admin.lastMessageAt,
      messages: admin.messages
        .filter((m) => m.visibility === "customer_visible" && m.senderType !== "internal_note")
        .map<SupportMessagePublicDto>((m) => ({
          id: m.id,
          conversationId: m.conversationId,
          senderType: m.senderType as SupportMessagePublicDto["senderType"],
          visibility: "customer_visible",
          senderName: m.senderName,
          body: m.body,
          createdAt: m.createdAt,
        })),
      createdAt: admin.createdAt,
      updatedAt: admin.updatedAt,
    };
  }

  private async hydrateConversations(
    rows: Array<typeof supportConversations.$inferSelect>,
    options: { includeInternalNotes: boolean; db?: DrizzleDb },
  ): Promise<SupportConversationAdminDto[]> {
    if (rows.length === 0) return [];
    const db = options.db ?? this.dbService.db;
    const convIds = rows.map((r) => r.id);

    const msgRows = await db
      .select()
      .from(supportMessages)
      .where(
        options.includeInternalNotes
          ? inArray(supportMessages.conversationId, convIds)
          : and(
              inArray(supportMessages.conversationId, convIds),
              eq(supportMessages.visibility, "customer_visible"),
            ),
      )
      .orderBy(asc(supportMessages.createdAt));

    const msgsByConv = new Map<string, SupportMessageAdminDto[]>();
    for (const m of msgRows) {
      const list = msgsByConv.get(m.conversationId) ?? [];
      list.push({
        id: m.id,
        conversationId: m.conversationId,
        senderType: m.senderType,
        visibility: m.visibility,
        senderUserId: m.senderUserId,
        senderStaffId: m.senderStaffId,
        senderName: m.senderName,
        body: m.body,
        attachmentPath: m.attachmentPath,
        createdAt: m.createdAt.toISOString(),
      });
      msgsByConv.set(m.conversationId, list);
    }

    return rows.map((c) => {
      const messages = msgsByConv.get(c.id) ?? [];
      const publicMessages = options.includeInternalNotes
        ? messages
        : messages.filter((m) => m.visibility === "customer_visible");
      const safePreview = options.includeInternalNotes
        ? c.lastMessagePreview
        : publicMessages[publicMessages.length - 1]?.body.slice(0, 180) ?? null;

      return {
        id: c.id,
        conversationCode: c.conversationCode,
        customerId: c.customerId,
        customerName: c.customerName,
        customerEmail: c.customerEmail,
        orderId: c.orderId,
        orderNumber: c.orderNumber,
        channel: c.channel,
        subject: c.subject,
        status: c.status,
        assignedStaffId: c.assignedStaffId,
        assignedStaffName: c.assignedStaffName,
        unreadByStaff: c.unreadByStaff,
        unreadByCustomer: c.unreadByCustomer,
        lastMessagePreview: safePreview,
        lastMessageAt: c.lastMessageAt.toISOString(),
        messages,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      };
    });
  }
}

