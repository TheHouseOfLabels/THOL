import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  SafeHttpsUrlSchema,
  type AdminCreateExchangeOrderInput,
  type AdminInitiateReturnRefundInput,
  type AdminRestockReturnInput,
  type AdminReturnsQueryInput,
  type AdminUpdateReturnStageInput,
  type AuthenticatedActorDto,
  type CreateReturnRequestInput,
  type RefundDto,
  type ReturnHistoryAdminDto,
  type ReturnHistoryPublicDto,
  type ReturnRequestAdminDto,
  type ReturnRequestPublicDto,
  type ReturnWorkflowStage,
} from "@thol/contracts";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  inventoryBalances,
  inventoryMovements,
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  paymentTransactions,
  products,
  productVariants,
  refunds,
  returnHistory,
  returnRequests,
  shipments,
  storeSettings,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { NotificationsService } from "../notifications/notifications.service";
import { RefundsService } from "../payments/refunds.service";

const RETURN_STAGE_TRANSITIONS: Record<
  ReturnWorkflowStage,
  readonly ReturnWorkflowStage[]
> = {
  return_requested: ["under_review", "approved", "rejected"],
  under_review: ["approved", "rejected"],
  approved: [
    "reverse_shipment_recorded",
    "product_received",
    "inspection_pending",
    "closed",
  ],
  rejected: ["closed"],
  reverse_shipment_recorded: [
    "product_received",
    "inspection_pending",
    "inspection_approved",
    "inspection_rejected",
  ],
  product_received: [
    "inspection_pending",
    "inspection_approved",
    "inspection_rejected",
  ],
  inspection_pending: ["inspection_approved", "inspection_rejected"],
  inspection_approved: ["refund_pending", "closed"],
  inspection_rejected: ["closed"],
  refund_pending: ["closed"],
  closed: [],
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class ReturnsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly refundsService: RefundsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async createCustomerReturnRequest(
    owner: StoreOwnerContext | null,
    input: CreateReturnRequestInput,
  ): Promise<ReturnRequestPublicDto> {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Active customer or order session required",
      });
    }

    const { returnId, emailIds } = await this.dbService.withTransaction(
      async (tx) => {
        const [settings] = await tx
          .select()
          .from(storeSettings)
          .where(eq(storeSettings.singletonKey, "default"))
          .limit(1);

        if (!settings || !settings.returnPolicyConfigured) {
          throw new UnprocessableEntityException({
            code: "RETURN_POLICY_NOT_CONFIGURED",
            message:
              "Return policy rules have not been confirmed in Store Settings (returnPolicyConfigured)",
          });
        }

        const refTrimmed = input.orderRef.trim();
        const refCond = UUID_REGEX.test(refTrimmed)
          ? or(eq(orders.id, refTrimmed), eq(orders.orderNumber, refTrimmed.toUpperCase()))
          : eq(orders.orderNumber, refTrimmed.toUpperCase());

        const ownerCond =
          owner.kind === "customer"
            ? eq(orders.customerId, owner.customerId)
            : eq(orders.guestTokenHash, owner.guestTokenHash);

        const [order] = await tx
          .select()
          .from(orders)
          .where(and(refCond, ownerCond))
          .for("update")
          .limit(1);

        if (!order) {
          throw new NotFoundException({
            code: "ORDER_NOT_FOUND",
            message: "Order not found for current customer session",
          });
        }

        if (
          order.shippingStatus !== "delivered" &&
          order.orderStatus !== "completed"
        ) {
          throw new ConflictException({
            code: "ORDER_NOT_DELIVERED",
            message:
              "Returns or exchanges can only be requested after delivery is recorded",
          });
        }

        const effectiveReturnWindow =
          order.returnWindowDaysSnapshot !== null &&
          order.returnWindowDaysSnapshot !== undefined
            ? order.returnWindowDaysSnapshot
            : settings.defaultReturnWindowDays;

        const effectiveExchangeEnabled =
          order.exchangeEnabledSnapshot !== null &&
          order.exchangeEnabledSnapshot !== undefined
            ? order.exchangeEnabledSnapshot
            : settings.exchangeEnabled;

        if (input.requestType === "exchange" && !effectiveExchangeEnabled) {
          throw new UnprocessableEntityException({
            code: "EXCHANGES_NOT_ENABLED",
            message: "Exchanges are not enabled for this order's market policy.",
          });
        }

        if (effectiveReturnWindow === 0) {
          throw new ConflictException({
            code: "RETURN_WINDOW_EXPIRED",
            message:
              "Orders shipped to this market are final sale under the policy captured at purchase.",
          });
        }

        if (effectiveReturnWindow !== null) {
          const [latestDeliveredShipment] = await tx
            .select({ deliveredAt: shipments.deliveredAt })
            .from(shipments)
            .where(
              and(
                eq(shipments.orderId, order.id),
                eq(shipments.status, "delivered"),
              ),
            )
            .orderBy(desc(shipments.deliveredAt))
            .limit(1);

          const anchorDate =
            latestDeliveredShipment?.deliveredAt ??
            order.completedAt ??
            order.confirmedAt ??
            order.placedAt;
          const elapsedDays =
            (Date.now() - anchorDate.getTime()) / (1000 * 60 * 60 * 24);
          if (elapsedDays > effectiveReturnWindow) {
            throw new ConflictException({
              code: "RETURN_WINDOW_EXPIRED",
              message: `Configured ${effectiveReturnWindow}-day return window has elapsed since delivery`,
            });
          }
        }

        const [orderItem] = await tx
          .select()
          .from(orderItems)
          .where(
            and(
              eq(orderItems.id, input.orderItemId),
              eq(orderItems.orderId, order.id),
            ),
          )
          .limit(1);

        if (!orderItem) {
          throw new NotFoundException({
            code: "ORDER_ITEM_NOT_FOUND",
            message: "Selected item does not belong to this order",
          });
        }

        if (!orderItem.returnEligibleSnapshot) {
          throw new UnprocessableEntityException({
            code: "ITEM_NOT_RETURNABLE",
            message:
              "This garment is excluded from returns under the active item/tailoring policy captured at purchase",
          });
        }

        const orderPriorRequests = await tx
          .select({
            orderItemId: returnRequests.orderItemId,
            requestType: returnRequests.requestType,
            quantity: returnRequests.quantity,
            stage: returnRequests.stage,
            terminalOutcome: returnRequests.terminalOutcome,
            reverseShippingFeePaise: returnRequests.reverseShippingFeePaise,
            refundAmountPaise: returnRequests.refundAmountPaise,
          })
          .from(returnRequests)
          .where(eq(returnRequests.orderId, order.id));

        const nonRejectedOrderRequests = orderPriorRequests.filter(
          (r) =>
            r.terminalOutcome !== "rejected" &&
            r.stage !== "rejected" &&
            r.stage !== "inspection_rejected",
        );

        const priorRequestsForItem = nonRejectedOrderRequests.filter(
          (r) => r.orderItemId === orderItem.id,
        );

        const activeRequestedQty = priorRequestsForItem.reduce(
          (sum, r) => sum + r.quantity,
          0,
        );

        if (activeRequestedQty + input.quantity > orderItem.quantity) {
          throw new ConflictException({
            code: "RETURN_QUANTITY_EXCEEDED",
            message: `Requested quantity (${input.quantity}) exceeds remaining returnable units (${orderItem.quantity - activeRequestedQty})`,
          });
        }

        const returnCode = `RET-${new Date().getUTCFullYear()}-${randomBytes(3)
          .toString("hex")
          .toUpperCase()}`;

        const orderCurrency = (order.currencyCode || "INR").trim().toUpperCase();
        const orderMinorUnit = order.currencyMinorUnit ?? 2;
        const locale = await this.refundsService.resolveOrderLocaleTx(
          tx,
          order.marketCode,
          orderCurrency,
        );

        const alreadyChargedReverseFee = nonRejectedOrderRequests.some(
          (r) => r.reverseShippingFeePaise > 0,
        );
        const baseReverseFeePaise =
          order.reverseShippingFeeMinorSnapshot !== null &&
          order.reverseShippingFeeMinorSnapshot !== undefined
            ? order.reverseShippingFeeMinorSnapshot
            : orderCurrency === "INR"
              ? (settings.reverseShippingFeePaise ?? 0)
              : 0;
        const reverseFeePaise =
          input.requestType === "return" && !alreadyChargedReverseFee
            ? baseReverseFeePaise
            : 0;

        const priorGrossAllocatedOnItem = priorRequestsForItem
          .filter((r) => r.requestType === "return")
          .reduce(
            (sum, r) =>
              sum +
              (r.refundAmountPaise ?? 0) +
              (r.reverseShippingFeePaise ?? 0),
            0,
          );
        const remainingItemGross = Math.max(
          0,
          orderItem.lineTotalPaise - priorGrossAllocatedOnItem,
        );
        const unitSharePaise = Math.round(
          orderItem.lineTotalPaise / Math.max(1, orderItem.quantity),
        );
        const rawGrossForRequest = Math.min(
          unitSharePaise * input.quantity,
          remainingItemGross,
        );
        const estimatedRefundPaise =
          input.requestType === "return"
            ? Math.max(0, rawGrossForRequest - reverseFeePaise)
            : 0;

        const [created] = await tx
          .insert(returnRequests)
          .values({
            returnCode,
            orderId: order.id,
            orderNumber: order.orderNumber,
            orderItemId: orderItem.id,
            productId: orderItem.productId,
            variantId: orderItem.variantId,
            customerId: order.customerId,
            guestTokenHash: order.guestTokenHash,
            customerName: order.customerName,
            customerEmail: order.customerEmail,
            requestType: input.requestType,
            quantity: input.quantity,
            stage: "return_requested",
            reason: input.reason.trim(),
            customerDescription: input.customerDescription.trim(),
            exchangePreferredSize:
              input.requestType === "exchange"
                ? (input.exchangePreferredSize as typeof returnRequests.$inferInsert.exchangePreferredSize) ??
                  null
                : null,
            reverseShippingFeePaise: reverseFeePaise,
            refundAmountPaise: estimatedRefundPaise,
            currencyCode: orderCurrency,
            currencyMinorUnit: orderMinorUnit,
          })
          .returning();

        await tx.insert(returnHistory).values({
          returnRequestId: created!.id,
          fromStage: null,
          toStage: "return_requested",
          actorType: owner.kind === "customer" ? "customer" : "guest",
          actorLabel: order.customerEmail,
          customerNote: `Requested ${input.requestType}: ${input.reason.trim()}`,
        });

        const queuedIds: Array<string | null> = [];
        queuedIds.push(
          await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `return:requested:${created!.id}`,
            templateKey: "return_request_received",
            category: "transactional",
            recipientEmail: order.customerEmail,
            recipientName: order.customerName,
            customerId: order.customerId,
            orderId: order.id,
            returnRequestId: created!.id,
            variables: {
              customerName: order.customerName,
              orderNumber: order.orderNumber,
              returnCode: created!.returnCode,
              requestType: input.requestType,
              productName: orderItem.productName,
              currencyCode: orderCurrency,
              currencyMinorUnit: orderMinorUnit,
              locale,
            },
          }),
        );

        return { returnId: created!.id, emailIds: queuedIds };
      },
    );

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    return this.getCustomerReturnDetail(owner, returnId);
  }

  async listCustomerReturns(
    owner: StoreOwnerContext | null,
  ): Promise<{ items: ReturnRequestPublicDto[] }> {
    if (!owner) {
      return { items: [] };
    }

    const ownerCond =
      owner.kind === "customer"
        ? eq(returnRequests.customerId, owner.customerId)
        : eq(returnRequests.guestTokenHash, owner.guestTokenHash);

    const rows = await this.dbService.db
      .select()
      .from(returnRequests)
      .where(ownerCond)
      .orderBy(desc(returnRequests.createdAt))
      .limit(50);

    const hydrated = await this.hydrateReturns(rows);
    return { items: hydrated.map((r) => this.toPublicDto(r)) };
  }

  async getCustomerReturnDetail(
    owner: StoreOwnerContext | null,
    returnId: string,
  ): Promise<ReturnRequestPublicDto> {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Active customer or order session required",
      });
    }

    const ownerCond =
      owner.kind === "customer"
        ? eq(returnRequests.customerId, owner.customerId)
        : eq(returnRequests.guestTokenHash, owner.guestTokenHash);

    const [row] = await this.dbService.db
      .select()
      .from(returnRequests)
      .where(and(eq(returnRequests.id, returnId), ownerCond))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "RETURN_NOT_FOUND",
        message: "Return request not found for current customer session",
      });
    }

    const hydrated = await this.hydrateReturns([row]);
    return this.toPublicDto(hydrated[0]!);
  }

  async listAdminReturns(query: AdminReturnsQueryInput) {
    const conditions = [];
    if (query.stage) {
      conditions.push(eq(returnRequests.stage, query.stage));
    }
    if (query.requestType) {
      conditions.push(eq(returnRequests.requestType, query.requestType));
    }
    if (query.q) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(
          ilike(returnRequests.returnCode, pattern),
          ilike(returnRequests.orderNumber, pattern),
          ilike(returnRequests.customerName, pattern),
          ilike(returnRequests.customerEmail, pattern),
          ilike(returnRequests.reverseTrackingNumber, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [rows, totalRows] = await Promise.all([
      this.dbService.db
        .select()
        .from(returnRequests)
        .where(whereClause)
        .orderBy(desc(returnRequests.createdAt))
        .limit(query.limit)
        .offset(offset),
      this.dbService.db
        .select({ count: sql<number>`count(*)::int` })
        .from(returnRequests)
        .where(whereClause),
    ]);

    const hydrated = await this.hydrateReturns(rows);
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

  async getAdminReturnDetail(returnId: string): Promise<ReturnRequestAdminDto> {
    const [row] = await this.dbService.db
      .select()
      .from(returnRequests)
      .where(eq(returnRequests.id, returnId))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "RETURN_NOT_FOUND",
        message: "Return request not found",
      });
    }

    const hydrated = await this.hydrateReturns([row]);
    return hydrated[0]!;
  }

  async updateAdminReturnStage(
    actor: AuthenticatedActorDto,
    returnId: string,
    input: AdminUpdateReturnStageInput,
  ): Promise<ReturnRequestAdminDto> {
    if (input.reverseTrackingUrl !== undefined) {
      const check = SafeHttpsUrlSchema.safeParse(input.reverseTrackingUrl);
      if (!check.success) {
        throw new BadRequestException({
          code: "INVALID_TRACKING_URL",
          message:
            check.error.issues[0]?.message ??
            "Reverse tracking URL must use HTTPS",
        });
      }
    }

    const { emailIds } = await this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(returnRequests)
        .where(eq(returnRequests.id, returnId))
        .for("update")
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: "RETURN_NOT_FOUND",
          message: "Return request not found",
        });
      }

      if (input.stage !== existing.stage) {
        const allowed = RETURN_STAGE_TRANSITIONS[existing.stage];
        if (!allowed.includes(input.stage)) {
          throw new ConflictException({
            code: "INVALID_RETURN_STAGE_TRANSITION",
            message: `Cannot transition return stage from '${existing.stage}' to '${input.stage}'`,
          });
        }
      }

      const [settings] = await tx
        .select()
        .from(storeSettings)
        .where(eq(storeSettings.singletonKey, "default"))
        .limit(1);

      const nextCourier =
        input.reverseCourierName?.trim() ?? existing.reverseCourierName;
      const nextTrackingNum =
        input.reverseTrackingNumber?.trim() ?? existing.reverseTrackingNumber;
      const nextTrackingUrl =
        input.reverseTrackingUrl?.trim() ?? existing.reverseTrackingUrl;
      const nextDispatchDate = input.reverseDispatchDate
        ? new Date(input.reverseDispatchDate)
        : existing.reverseDispatchDate;

      if (
        input.stage === "reverse_shipment_recorded" &&
        (!nextCourier || !nextTrackingNum || !nextTrackingUrl)
      ) {
        throw new BadRequestException({
          code: "REVERSE_SHIPMENT_DETAILS_REQUIRED",
          message:
            "Courier name, reverse tracking ID, and HTTPS tracking URL are required for reverse_shipment_recorded",
        });
      }

      let nextInspectionStatus =
        input.inspectionStatus ?? existing.inspectionStatus;
      let inspectedBy = existing.inspectedByStaffId;
      let inspectedAt = existing.inspectedAt;
      const now = new Date();

      if (input.stage === "inspection_approved") {
        if (nextInspectionStatus === "damaged") {
          throw new ConflictException({
            code: "INSPECTION_CONFLICT",
            message:
              "Cannot mark inspection_approved when inspection status is damaged",
          });
        }
        if (nextInspectionStatus === "pending") {
          nextInspectionStatus = "passed_resale_ready";
        }
        inspectedBy = actor.staffId;
        inspectedAt = now;
      } else if (input.stage === "inspection_rejected") {
        if (
          nextInspectionStatus === "pending" ||
          nextInspectionStatus === "passed_resale_ready"
        ) {
          nextInspectionStatus = "damaged";
        }
        inspectedBy = actor.staffId;
        inspectedAt = now;
      }

      if (
        input.stage === "refund_pending" &&
        input.stage !== existing.stage &&
        settings?.returnsRequireInspectionApproval !== false &&
        existing.stage !== "inspection_approved"
      ) {
        throw new ConflictException({
          code: "INSPECTION_APPROVAL_REQUIRED",
          message:
            "Return inspection approval is required before moving to refund_pending",
        });
      }

      if (
        input.refundAmountPaise !== undefined &&
        input.refundAmountPaise !== null
      ) {
        const [itemRow] = await tx
          .select({
            lineTotalPaise: orderItems.lineTotalPaise,
            quantity: orderItems.quantity,
          })
          .from(orderItems)
          .where(eq(orderItems.id, existing.orderItemId))
          .limit(1);
        if (itemRow) {
          const siblingReturns = await tx
            .select({
              id: returnRequests.id,
              refundAmountPaise: returnRequests.refundAmountPaise,
              stage: returnRequests.stage,
              terminalOutcome: returnRequests.terminalOutcome,
            })
            .from(returnRequests)
            .where(
              and(
                eq(returnRequests.orderItemId, existing.orderItemId),
                ne(returnRequests.id, existing.id),
              ),
            );
          const alreadyAllocatedRefunds = siblingReturns
            .filter(
              (r) =>
                r.terminalOutcome !== "rejected" &&
                r.stage !== "rejected" &&
                r.stage !== "inspection_rejected",
            )
            .reduce((sum, r) => sum + (r.refundAmountPaise ?? 0), 0);
          const maxRefundableRemaining = Math.max(
            0,
            itemRow.lineTotalPaise - alreadyAllocatedRefunds,
          );
          const maxRefundableForItem = Math.min(
            maxRefundableRemaining,
            Math.round(
              (itemRow.lineTotalPaise * existing.quantity) /
                Math.max(1, itemRow.quantity),
            ),
          );
          if (input.refundAmountPaise > maxRefundableForItem) {
            throw new BadRequestException({
              code: "REFUND_AMOUNT_EXCEEDS_ITEM",
              message: `Refund amount exceeds remaining refundable balance (${maxRefundableForItem}) for the returned item quantity`,
            });
          }
        }
      }

      const nextTerminalOutcome =
        input.stage === "rejected" || input.stage === "inspection_rejected"
          ? "rejected"
          : existing.terminalOutcome;

      await tx
        .update(returnRequests)
        .set({
          stage: input.stage,
          terminalOutcome: nextTerminalOutcome,
          reverseCourierName: nextCourier,
          reverseTrackingNumber: nextTrackingNum,
          reverseTrackingUrl: nextTrackingUrl,
          reverseDispatchDate: nextDispatchDate,
          inspectionStatus: nextInspectionStatus,
          ...(input.inspectionNotes !== undefined
            ? { inspectionNotes: input.inspectionNotes }
            : {}),
          inspectedByStaffId: inspectedBy,
          inspectedAt,
          ...(input.reverseShippingFeePaise !== undefined
            ? { reverseShippingFeePaise: input.reverseShippingFeePaise }
            : {}),
          ...(input.refundAmountPaise !== undefined
            ? { refundAmountPaise: input.refundAmountPaise }
            : {}),
          ...(input.internalNotes !== undefined
            ? { internalNotes: input.internalNotes }
            : {}),
          updatedAt: now,
        })
        .where(eq(returnRequests.id, existing.id));

      await tx.insert(returnHistory).values({
        returnRequestId: existing.id,
        fromStage: existing.stage,
        toStage: input.stage,
        actorType: "staff",
        actorStaffId: actor.staffId,
        actorLabel: actor.email,
        customerNote: input.customerNote ?? null,
        internalNote: input.internalNotes ?? input.inspectionNotes ?? null,
      });

      await this.auditService.record(
        {
          actor,
          action: "return.transition",
          entityType: "return_request",
          entityId: existing.id,
          summary: `${existing.returnCode}: ${existing.stage} -> ${input.stage}`,
        },
        tx,
      );

      const queuedIds: Array<string | null> = [];
      if (
        input.notifyCustomer !== false &&
        (input.stage === "approved" ||
          input.stage === "rejected" ||
          input.stage === "reverse_shipment_recorded")
      ) {
        const isApproved =
          input.stage === "approved" ||
          input.stage === "reverse_shipment_recorded";
        const retCurrency = (existing.currencyCode || "INR").trim().toUpperCase();
        const retMinorUnit = existing.currencyMinorUnit ?? 2;
        const [ordMarket] = await tx
          .select({ marketCode: orders.marketCode })
          .from(orders)
          .where(eq(orders.id, existing.orderId))
          .limit(1);
        const retLocale = await this.refundsService.resolveOrderLocaleTx(
          tx,
          ordMarket?.marketCode,
          retCurrency,
        );
        queuedIds.push(
          await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `return:decision:${existing.id}:${input.stage}`,
            templateKey: "return_decision",
            category: "transactional",
            recipientEmail: existing.customerEmail,
            recipientName: existing.customerName,
            customerId: existing.customerId,
            orderId: existing.orderId,
            returnRequestId: existing.id,
            variables: {
              customerName: existing.customerName,
              orderNumber: existing.orderNumber,
              returnCode: existing.returnCode,
              approved: isApproved,
              customerNote: input.customerNote ?? null,
              reverseCourierName: nextCourier,
              reverseTrackingNumber: nextTrackingNum,
              reverseTrackingUrl: nextTrackingUrl,
              currencyCode: retCurrency,
              currencyMinorUnit: retMinorUnit,
              locale: retLocale,
            },
          }),
        );
      }

      return { emailIds: queuedIds };
    });

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    return this.getAdminReturnDetail(returnId);
  }

  /**
   * Restocks returned physical units strictly AFTER atelier inspection approval.
   */
  async restockReturnedItem(
    actor: AuthenticatedActorDto,
    returnId: string,
    input: AdminRestockReturnInput,
  ): Promise<ReturnRequestAdminDto> {
    await this.dbService.withTransaction(async (tx, rawClient) => {
      const [existing] = await tx
        .select()
        .from(returnRequests)
        .where(eq(returnRequests.id, returnId))
        .for("update")
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: "RETURN_NOT_FOUND",
          message: "Return request not found",
        });
      }

      if (existing.restocked) {
        return;
      }

      if (
        (existing.stage !== "inspection_approved" &&
          existing.stage !== "refund_pending" &&
          existing.stage !== "closed") ||
        existing.inspectionStatus === "damaged" ||
        existing.inspectionStatus === "pending"
      ) {
        throw new ConflictException({
          code: "INSPECTION_REQUIRED_FOR_RESTOCK",
          message:
            "Returned inventory can only be restocked after inspection_approved passes QC",
        });
      }

      const idempotencyKey = `return-restock:${existing.id}`;
      await rawClient.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`inv-adj:${idempotencyKey}`],
      );

      const [existingMove] = await tx
        .select({ id: inventoryMovements.id })
        .from(inventoryMovements)
        .where(eq(inventoryMovements.idempotencyKey, idempotencyKey))
        .limit(1);

      const now = new Date();
      if (!existingMove) {
        const [variant] = await tx
          .select()
          .from(productVariants)
          .where(eq(productVariants.id, existing.variantId))
          .limit(1);

        if (!variant) {
          throw new NotFoundException({
            code: "NOT_FOUND",
            message: "Product variant not found",
          });
        }

        await tx
          .insert(inventoryBalances)
          .values({
            variantId: variant.id,
            productId: variant.productId,
            onHandQty: 0,
            reservedQty: 0,
            returnedQty: 0,
          })
          .onConflictDoNothing({ target: inventoryBalances.variantId });

        const [lockedBalance] = await tx
          .select()
          .from(inventoryBalances)
          .where(eq(inventoryBalances.variantId, variant.id))
          .for("update");

        if (!lockedBalance) {
          throw new NotFoundException({
            code: "NOT_FOUND",
            message: "Inventory balance record not found",
          });
        }

        const prevOnHand = lockedBalance.onHandQty;
        const prevReserved = lockedBalance.reservedQty;
        const prevAvailable = prevOnHand - prevReserved;
        const nextOnHand = prevOnHand + existing.quantity;
        const nextAvailable = nextOnHand - prevReserved;

        await tx
          .update(inventoryBalances)
          .set({
            onHandQty: nextOnHand,
            returnedQty: lockedBalance.returnedQty + existing.quantity,
            version: lockedBalance.version + 1,
            lastStockUpdateAt: now,
            updatedAt: now,
          })
          .where(eq(inventoryBalances.variantId, variant.id));

        if (
          !variant.deletedAt &&
          lockedBalance.verificationStatus === "verified" &&
          lockedBalance.isTracked &&
          nextAvailable > 0 &&
          variant.status === "out_of_stock"
        ) {
          await tx
            .update(productVariants)
            .set({ status: "active", updatedAt: now })
            .where(eq(productVariants.id, variant.id));
        }

        const reason =
          input.note?.trim() ||
          `Restocked QC-passed return ${existing.returnCode} (${existing.orderNumber})`;

        await tx.insert(inventoryMovements).values({
          productId: variant.productId,
          variantId: variant.id,
          movementType: "return_restock",
          quantityChange: existing.quantity,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: prevOnHand,
          resultingOnHand: nextOnHand,
          previousReserved: prevReserved,
          resultingReserved: prevReserved,
          reason,
          referenceType: "return_inspection",
          referenceId: existing.id,
          idempotencyKey,
          inspectionApproved: true,
          actorType: "staff",
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
        });

        await this.auditService.record(
          {
            actor,
            action: "inventory.return_restock",
            entityType: "inventory_balance",
            entityId: variant.id,
            summary: `return_restock on SKU '${variant.sku}': ${prevOnHand} -> ${nextOnHand} (+${existing.quantity}) — ${reason}`,
            changesJson: {
              sku: variant.sku,
              previousOnHand: prevOnHand,
              resultingOnHand: nextOnHand,
              quantityDelta: existing.quantity,
              idempotencyKey,
            },
          },
          tx,
        );
      }

      await tx
        .update(returnRequests)
        .set({
          restocked: true,
          restockedAt: now,
          updatedAt: now,
        })
        .where(eq(returnRequests.id, existing.id));

      await tx.insert(returnHistory).values({
        returnRequestId: existing.id,
        fromStage: existing.stage,
        toStage: existing.stage,
        actorType: "staff",
        actorStaffId: actor.staffId,
        actorLabel: actor.email,
        customerNote: null,
        internalNote: `Restocked ${existing.quantity} inspected unit(s) back into variant balance`,
      });
    });

    return this.getAdminReturnDetail(returnId);
  }

  /**
   * Executes refund for an inspected/approved return by delegating to RefundsService.createStaffRefund
   * (two-phase: NO DB row locks held during external gateway HTTP call; MFA aal2 enforced by controller).
   */
  async initiateReturnRefund(
    actor: AuthenticatedActorDto,
    returnId: string,
    input: AdminInitiateReturnRefundInput,
    _idempotencyKey?: string,
  ): Promise<{ returnRequest: ReturnRequestAdminDto; refund: RefundDto }> {
    const [ret] = await this.dbService.db
      .select()
      .from(returnRequests)
      .where(eq(returnRequests.id, returnId))
      .limit(1);

    if (!ret) {
      throw new NotFoundException({
        code: "RETURN_NOT_FOUND",
        message: "Return request not found",
      });
    }

    const [settings] = await this.dbService.db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1);

    const eligibleStages = new Set<ReturnWorkflowStage>([
      "inspection_approved",
      "refund_pending",
    ]);
    if (settings?.returnsRequireInspectionApproval === false) {
      eligibleStages.add("approved");
      eligibleStages.add("product_received");
    }

    if (!eligibleStages.has(ret.stage)) {
      throw new ConflictException({
        code: "RETURN_NOT_READY_FOR_REFUND",
        message: `Return stage '${ret.stage}' is not approved for refund initiation`,
      });
    }

    let txn: typeof paymentTransactions.$inferSelect | undefined;
    if (input.paymentTransactionId) {
      const [found] = await this.dbService.db
        .select()
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, input.paymentTransactionId))
        .limit(1);
      if (!found) {
        throw new NotFoundException({
          code: "PAYMENT_NOT_FOUND",
          message: "Payment transaction not found",
        });
      }
      if (found.orderId !== ret.orderId) {
        throw new BadRequestException({
          code: "PAYMENT_ORDER_MISMATCH",
          message:
            "Specified payment transaction does not belong to this return's order",
        });
      }
      txn = found;
    } else {
      const [capturedTxn] = await this.dbService.db
        .select()
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.orderId, ret.orderId),
            eq(paymentTransactions.status, "captured"),
          ),
        )
        .limit(1);
      if (!capturedTxn) {
        throw new ConflictException({
          code: "NO_CAPTURED_PAYMENT_FOUND",
          message:
            "No captured online payment transaction found for this order (COD or unpaid order)",
        });
      }
      txn = capturedTxn;
    }

    const amountPaise = input.amountPaise ?? ret.refundAmountPaise ?? 0;
    if (amountPaise < 1) {
      throw new BadRequestException({
        code: "INVALID_REFUND_AMOUNT",
        message:
          "Refund amount must be a positive integer in minor currency units",
      });
    }

    const [failedCountRow] = await this.dbService.db
      .select({ count: sql<number>`count(*)::int` })
      .from(refunds)
      .where(
        and(
          eq(refunds.returnRequestId, ret.id),
          eq(refunds.status, "failed"),
        ),
      );
    const failedCount = failedCountRow?.count ?? 0;
    const deterministicKey =
      failedCount > 0
        ? `return-refund:${returnId}:retry:${failedCount}`
        : `return-refund:${returnId}`;

    const refundDto = await this.refundsService.createStaffRefund(
      actor,
      txn.id,
      {
        amountPaise,
        reason: `${ret.returnCode}: ${input.reason}`,
        returnRequestId: ret.id,
      },
      deterministicKey,
    );

    const updated = await this.getAdminReturnDetail(returnId);
    return { returnRequest: updated, refund: refundDto };
  }

  /**
   * Creates a linked zero-value replacement order for an approved exchange request,
   * consuming verified target variant inventory atomically and closing the exchange request.
   */
  async createExchangeOrder(
    actor: AuthenticatedActorDto,
    returnId: string,
    input: AdminCreateExchangeOrderInput,
  ): Promise<{
    returnRequest: ReturnRequestAdminDto;
    replacementOrderId: string;
    replacementOrderNumber: string;
  }> {
    const { replacementOrderId, replacementOrderNumber, emailIds } =
      await this.dbService.withTransaction(async (tx) => {
        const [ret] = await tx
          .select()
          .from(returnRequests)
          .where(eq(returnRequests.id, returnId))
          .for("update")
          .limit(1);

        if (!ret) {
          throw new NotFoundException({
            code: "RETURN_NOT_FOUND",
            message: "Return request not found",
          });
        }

        if (ret.requestType !== "exchange") {
          throw new BadRequestException({
            code: "NOT_AN_EXCHANGE_REQUEST",
            message:
              "Replacement orders can only be created for exchange requests",
          });
        }

        if (ret.stage !== "inspection_approved") {
          throw new ConflictException({
            code: "EXCHANGE_NOT_READY",
            message: `Exchange request must be in 'inspection_approved' stage before creating a replacement order (current: '${ret.stage}')`,
          });
        }

        if (ret.replacementOrderId) {
          throw new ConflictException({
            code: "REPLACEMENT_ORDER_ALREADY_CREATED",
            message:
              "A replacement order has already been created for this exchange request",
          });
        }

        const [origOrder] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, ret.orderId))
          .limit(1);
        const [origAddr] = await tx
          .select()
          .from(orderAddresses)
          .where(eq(orderAddresses.orderId, ret.orderId))
          .limit(1);
        const [origItem] = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.id, ret.orderItemId))
          .limit(1);

        if (!origOrder || !origAddr || !origItem) {
          throw new NotFoundException({
            code: "ORDER_NOT_FOUND",
            message: "Original order, address, or item snapshot not found",
          });
        }

        let targetRow:
          | {
              variant: typeof productVariants.$inferSelect;
              product: typeof products.$inferSelect;
            }
          | undefined;

        if (input.exchangeVariantId) {
          const [found] = await tx
            .select({
              variant: productVariants,
              product: products,
            })
            .from(productVariants)
            .innerJoin(products, eq(productVariants.productId, products.id))
            .where(
              and(
                eq(productVariants.id, input.exchangeVariantId),
                isNull(productVariants.deletedAt),
                isNull(products.deletedAt),
                eq(productVariants.status, "active"),
                eq(products.status, "active"),
              ),
            )
            .limit(1);
          targetRow = found;
        } else {
          const preferredCond = ret.exchangePreferredSize
            ? eq(productVariants.size, ret.exchangePreferredSize)
            : eq(productVariants.id, ret.variantId);
          const [found] = await tx
            .select({
              variant: productVariants,
              product: products,
            })
            .from(productVariants)
            .innerJoin(products, eq(productVariants.productId, products.id))
            .where(
              and(
                eq(productVariants.productId, ret.productId),
                preferredCond,
                isNull(productVariants.deletedAt),
                isNull(products.deletedAt),
                eq(productVariants.status, "active"),
                eq(products.status, "active"),
              ),
            )
            .limit(1);
          targetRow = found;
        }

        if (!targetRow) {
          throw new NotFoundException({
            code: "EXCHANGE_VARIANT_NOT_FOUND",
            message:
              "Active replacement variant matching the requested size/SKU was not found",
          });
        }

        const { variant: targetVariant, product: targetProduct } = targetRow;
        const [bal] = await tx
          .select()
          .from(inventoryBalances)
          .where(eq(inventoryBalances.variantId, targetVariant.id))
          .for("update")
          .limit(1);

        if (!bal || bal.verificationStatus !== "verified" || bal.comingSoon) {
          throw new ConflictException({
            code: "UNVERIFIED_INVENTORY",
            message: `Replacement SKU '${targetVariant.sku}' does not have verified purchasable stock`,
          });
        }

        const now = new Date();
        const qty = ret.quantity;
        const replacementOrderNumber = `EXC-${new Date().getUTCFullYear()}-${randomBytes(3)
          .toString("hex")
          .toUpperCase()}`;

        if (bal.isTracked || !targetVariant.isCustomTailoring) {
          const prevOnHand = bal.onHandQty;
          const prevReserved = bal.reservedQty;
          const prevAvailable = prevOnHand - prevReserved;
          if (prevAvailable < qty) {
            throw new ConflictException({
              code: "INSUFFICIENT_STOCK",
              message: `Insufficient stock for replacement SKU '${targetVariant.sku}': available ${prevAvailable}, needed ${qty}`,
            });
          }

          const nextOnHand = prevOnHand - qty;
          const nextAvailable = nextOnHand - prevReserved;

          await tx
            .update(inventoryBalances)
            .set({
              onHandQty: nextOnHand,
              soldQty: bal.soldQty + qty,
              version: bal.version + 1,
              lastStockUpdateAt: now,
              updatedAt: now,
            })
            .where(eq(inventoryBalances.variantId, targetVariant.id));

          await tx.insert(inventoryMovements).values({
            productId: targetProduct.id,
            variantId: targetVariant.id,
            movementType: "sale",
            quantityChange: -qty,
            previousBalance: prevAvailable,
            resultingBalance: nextAvailable,
            previousOnHand: prevOnHand,
            resultingOnHand: nextOnHand,
            previousReserved: prevReserved,
            resultingReserved: prevReserved,
            reason: `Exchange replacement stock allocation for ${ret.returnCode} (${replacementOrderNumber})`,
            referenceType: "exchange_order",
            referenceId: replacementOrderNumber,
            idempotencyKey: `exchange-sale:${ret.id}:${targetVariant.id}`,
            actorType: "staff",
            actorStaffId: actor.staffId,
            actorLabel: actor.email,
          });
        }

        const orderCurrency = (origOrder.currencyCode || "INR")
          .trim()
          .toUpperCase();
        const orderMinorUnit = origOrder.currencyMinorUnit ?? 2;
        const orderLocale = await this.refundsService.resolveOrderLocaleTx(
          tx,
          origOrder.marketCode,
          orderCurrency,
        );

        const [replacementOrder] = await tx
          .insert(orders)
          .values({
            orderNumber: replacementOrderNumber,
            customerId: origOrder.customerId,
            guestTokenHash: origOrder.guestTokenHash,
            customerName: origOrder.customerName,
            customerEmail: origOrder.customerEmail,
            customerPhone: origOrder.customerPhone,
            shippingMethod: origOrder.shippingMethod,
            paymentMethod: origOrder.paymentMethod,
            paymentGateway: origOrder.paymentGateway,
            subtotalPaise: 0,
            discountPaise: 0,
            taxPaise: 0,
            shippingPaise: 0,
            codFeePaise: 0,
            roundingAdjustmentPaise: 0,
            totalPayablePaise: 0,
            refundedPaise: 0,
            currencyCode: orderCurrency,
            marketCode: origOrder.marketCode,
            currencyMinorUnit: orderMinorUnit,
            dutiesModeSnapshot: origOrder.dutiesModeSnapshot,
            dutiesNoticeSnapshot: origOrder.dutiesNoticeSnapshot,
            shippingSurchargeTotalMinor: 0,
            returnWindowDaysSnapshot: 0,
            exchangeEnabledSnapshot: false,
            reverseShippingFeeMinorSnapshot: 0,
            taxPricingMode: origOrder.taxPricingMode,
            orderStatus: "confirmed",
            paymentStatus: "successful",
            fulfilmentStatus: "unfulfilled",
            shippingStatus: "not_shipped",
            codCollectionStatus: "not_applicable",
            customerNotes: `Exchange replacement for ${ret.returnCode}`,
            placedAt: now,
            confirmedAt: now,
          })
          .returning();

        await tx.insert(orderAddresses).values({
          orderId: replacementOrder!.id,
          addressType: origAddr.addressType,
          recipientName: origAddr.recipientName,
          phone: origAddr.phone,
          email: origAddr.email,
          line1: origAddr.line1,
          line2: origAddr.line2,
          landmark: origAddr.landmark,
          city: origAddr.city,
          state: origAddr.state,
          pincode: origAddr.pincode,
          countryCode: origAddr.countryCode,
          country: origAddr.country,
        });

        await tx.insert(orderItems).values({
          orderId: replacementOrder!.id,
          productId: targetProduct.id,
          variantId: targetVariant.id,
          productName: targetProduct.name,
          productSlug: targetProduct.slug,
          productImageUrl: origItem.productImageUrl,
          sku: targetVariant.sku,
          selectedSize: targetVariant.size,
          selectedColour: targetVariant.colourName,
          selectedFabric: targetVariant.fabric ?? targetProduct.fabric ?? null,
          isCustomTailoring: targetVariant.isCustomTailoring,
          customMeasurements: origItem.customMeasurements,
          quantity: qty,
          unitPricePaise: 0,
          lineSubtotalPaise: 0,
          discountAllocationPaise: 0,
          taxableAmountPaise: 0,
          taxClassCode: origItem.taxClassCode,
          hsnCode: origItem.hsnCode,
          gstRateBps: 0,
          taxPricingMode: origOrder.taxPricingMode,
          taxAmountPaise: 0,
          lineTotalPaise: 0,
          returnEligibleSnapshot: false,
          codEligibleSnapshot: false,
          cancellationAllowedSnapshot: false,
        });

        await tx.insert(orderStatusHistory).values({
          orderId: replacementOrder!.id,
          fromOrderStatus: null,
          toOrderStatus: "confirmed",
          fromPaymentStatus: null,
          toPaymentStatus: "successful",
          fromFulfilmentStatus: null,
          toFulfilmentStatus: "unfulfilled",
          fromShippingStatus: null,
          toShippingStatus: "not_shipped",
          label: `Exchange replacement order created for ${ret.returnCode}`,
          note: input.note ?? null,
          actorType: "staff",
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
        });

        await tx
          .update(returnRequests)
          .set({
            replacementOrderId: replacementOrder!.id,
            terminalOutcome: "exchanged",
            stage: "closed",
            updatedAt: now,
          })
          .where(eq(returnRequests.id, ret.id));

        await tx.insert(returnHistory).values({
          returnRequestId: ret.id,
          fromStage: ret.stage,
          toStage: "closed",
          actorType: "staff",
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
          customerNote: `Exchange replacement order ${replacementOrderNumber} (${targetVariant.size} / ${targetVariant.colourName}) created`,
          internalNote: input.note ?? null,
        });

        await this.auditService.record(
          {
            actor,
            action: "return.exchange_order",
            entityType: "return_request",
            entityId: ret.id,
            summary: `Created replacement order ${replacementOrderNumber} for exchange ${ret.returnCode} (${targetVariant.sku} x${qty})`,
            changesJson: {
              replacementOrderId: replacementOrder!.id,
              replacementOrderNumber,
              variantId: targetVariant.id,
              sku: targetVariant.sku,
              quantity: qty,
            },
          },
          tx,
        );

        const emailId = await this.notificationsService.recordEmailEventTx(tx, {
          idempotencyKey: `return:exchange_order:${ret.id}`,
          templateKey: "return_decision",
          category: "transactional",
          recipientEmail: origOrder.customerEmail,
          recipientName: origOrder.customerName,
          customerId: origOrder.customerId,
          orderId: replacementOrder!.id,
          returnRequestId: ret.id,
          variables: {
            customerName: origOrder.customerName,
            orderNumber: replacementOrderNumber,
            returnCode: ret.returnCode,
            approved: true,
            customerNote: `Your replacement order ${replacementOrderNumber} (${targetVariant.size} / ${targetVariant.colourName}) has been confirmed and is entering preparation.`,
            currencyCode: orderCurrency,
            currencyMinorUnit: orderMinorUnit,
            locale: orderLocale,
          },
        });

        return {
          replacementOrderId: replacementOrder!.id,
          replacementOrderNumber,
          emailIds: [emailId],
        };
      });

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    const updated = await this.getAdminReturnDetail(returnId);
    return {
      returnRequest: updated,
      replacementOrderId,
      replacementOrderNumber,
    };
  }

  private toPublicDto(admin: ReturnRequestAdminDto): ReturnRequestPublicDto {
    const {
      customerId: _cid,
      customerName: _cn,
      customerEmail: _ce,
      productId: _pid,
      variantId: _vid,
      inspectionNotes: _inotes,
      inspectedByStaffId: _ibs,
      inspectedAt: _iat,
      restocked: _restocked,
      restockedAt: _rat,
      internalNotes: _internal,
      history,
      ...rest
    } = admin;

    return {
      ...rest,
      history: history.map<ReturnHistoryPublicDto>((h) => ({
        id: h.id,
        fromStage: h.fromStage,
        toStage: h.toStage,
        customerNote: h.customerNote,
        createdAt: h.createdAt,
      })),
    };
  }

  private async hydrateReturns(
    rows: Array<typeof returnRequests.$inferSelect>,
    db: DrizzleDb = this.dbService.db,
  ): Promise<ReturnRequestAdminDto[]> {
    if (rows.length === 0) return [];
    const itemIds = [...new Set(rows.map((r) => r.orderItemId))];
    const retIds = rows.map((r) => r.id);

    const itemRows = await db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.id, itemIds));
    const histRows = await db
      .select()
      .from(returnHistory)
      .where(inArray(returnHistory.returnRequestId, retIds))
      .orderBy(asc(returnHistory.createdAt));

    const itemById = new Map(itemRows.map((i) => [i.id, i]));
    const histByRet = new Map<string, ReturnHistoryAdminDto[]>();

    for (const h of histRows) {
      const list = histByRet.get(h.returnRequestId) ?? [];
      list.push({
        id: h.id,
        fromStage: h.fromStage,
        toStage: h.toStage,
        actorType: h.actorType,
        actorLabel: h.actorLabel,
        customerNote: h.customerNote,
        internalNote: h.internalNote,
        createdAt: h.createdAt.toISOString(),
      });
      histByRet.set(h.returnRequestId, list);
    }

    return rows.map((r) => {
      const item = itemById.get(r.orderItemId);
      return {
        id: r.id,
        returnCode: r.returnCode,
        orderId: r.orderId,
        orderNumber: r.orderNumber,
        orderItemId: r.orderItemId,
        productName: item?.productName ?? "Garment",
        productImageUrl: item?.productImageUrl ?? null,
        sku: item?.sku ?? "",
        variantLabel: item
          ? `${item.selectedSize} / ${item.selectedColour}`
          : "",
        requestType: r.requestType,
        quantity: r.quantity,
        stage: r.stage,
        reason: r.reason,
        customerDescription: r.customerDescription,
        exchangePreferredSize: r.exchangePreferredSize,
        reverseCourierName: r.reverseCourierName,
        reverseTrackingNumber: r.reverseTrackingNumber,
        reverseTrackingUrl: r.reverseTrackingUrl,
        reverseDispatchDate: r.reverseDispatchDate
          ? r.reverseDispatchDate.toISOString()
          : null,
        inspectionStatus: r.inspectionStatus,
        reverseShippingFeePaise: r.reverseShippingFeePaise,
        refundAmountPaise: r.refundAmountPaise,
        refundId: r.refundId,
        terminalOutcome: r.terminalOutcome as
          | "pending"
          | "refunded"
          | "exchanged"
          | "rejected",
        replacementOrderId: r.replacementOrderId,
        currencyCode: (r.currencyCode || "INR").trim().toUpperCase(),
        currencyMinorUnit: r.currencyMinorUnit ?? 2,
        customerId: r.customerId,
        customerName: r.customerName,
        customerEmail: r.customerEmail,
        productId: r.productId,
        variantId: r.variantId,
        inspectionNotes: r.inspectionNotes,
        inspectedByStaffId: r.inspectedByStaffId,
        inspectedAt: r.inspectedAt ? r.inspectedAt.toISOString() : null,
        restocked: r.restocked,
        restockedAt: r.restockedAt ? r.restockedAt.toISOString() : null,
        internalNotes: r.internalNotes,
        history: histByRet.get(r.id) ?? [],
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }
}

