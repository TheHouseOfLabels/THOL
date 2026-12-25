import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  formatMoneyMinor,
  type AdminCreateRefundInput,
  type AuthenticatedActorDto,
  type PaymentStatus,
  type RefundDto,
  type ReturnWorkflowStage,
} from "@thol/contracts";
import { randomUUID } from "node:crypto";
import { and, desc, eq, ne } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  markets,
  orders,
  orderStatusHistory,
  paymentTransactions,
  refunds,
  returnHistory,
  returnRequests,
  storeSettings,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import { NotificationsService } from "../notifications/notifications.service";
import { recomputeCustomerStatsTx } from "../orders/orders.service";
import { PaymentGatewayRegistry } from "./payment-gateway.registry";

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const obj = err as { code?: unknown; cause?: { code?: unknown } };
  return obj.code === "23505" || obj.cause?.code === "23505";
}

export function mapRefundToDto(
  row: typeof refunds.$inferSelect,
  orderNumber?: string,
): RefundDto {
  return {
    id: row.id,
    refundRef: row.refundRef,
    paymentTransactionId: row.paymentTransactionId,
    orderId: row.orderId,
    orderNumber,
    amountPaise: row.amountPaise,
    currencyCode: row.currencyCode.trim(),
    currencyMinorUnit: row.currencyMinorUnit,
    refundType: row.refundType as "full" | "partial",
    reason: row.reason,
    provider: row.provider,
    gatewayRefundId: row.gatewayRefundId,
    status: row.status,
    initiatedByStaffId: row.initiatedByStaffId,
    initiatedByLabel: row.initiatedByLabel,
    isAutoRecovery: row.isAutoRecovery,
    failureReason: row.failureReason,
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class RefundsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly gatewayRegistry: PaymentGatewayRegistry,
    private readonly notificationsService: NotificationsService,
  ) {}

  async resolveOrderLocaleTx(
    tx: DrizzleDb,
    marketCode: string | null | undefined,
    currencyCode: string,
  ): Promise<string> {
    const code = marketCode?.trim().toUpperCase();
    if (code) {
      const [market] = await tx
        .select({ locale: markets.locale })
        .from(markets)
        .where(eq(markets.countryCode, code))
        .limit(1);
      if (market?.locale) {
        return market.locale;
      }
    }
    return currencyCode === "INR" ? "en-IN" : "en-US";
  }

  async createStaffRefund(
    actor: AuthenticatedActorDto,
    paymentTransactionId: string,
    input: AdminCreateRefundInput,
    idempotencyKey?: string,
  ): Promise<RefundDto> {
    const effectiveIdempotencyKey =
      idempotencyKey?.trim() ||
      `staff-refund:${paymentTransactionId}:${input.amountPaise}:${randomUUID().slice(0, 8)}`;

    const existingByIdem = await this.dbService.db
      .select()
      .from(refunds)
      .where(eq(refunds.idempotencyKey, effectiveIdempotencyKey))
      .limit(1);

    if (existingByIdem.length > 0) {
      return mapRefundToDto(existingByIdem[0]!);
    }

    // Phase 1: validate caps and reserve an "initiated" refund row under short row locks,
    // releasing DB locks BEFORE performing the external gateway HTTP call.
    let prepared: {
      initiatedRefund: typeof refunds.$inferSelect;
      provider: typeof paymentTransactions.$inferSelect["provider"];
      gatewayPaymentId: string;
      gatewayOrderId: string | undefined;
      orderId: string;
      orderNumber: string;
      orderCurrency: string;
      orderMinorUnit: number;
      orderLocale: string;
      paymentTransactionId: string;
    };

    try {
      prepared = await this.dbService.withTransaction(async (tx) => {
        const [existingTxIdem] = await tx
          .select()
          .from(refunds)
          .where(eq(refunds.idempotencyKey, effectiveIdempotencyKey))
          .limit(1);
        if (existingTxIdem) {
          throw { __existingRefund: existingTxIdem };
        }

        const [txn] = await tx
          .select()
          .from(paymentTransactions)
          .where(eq(paymentTransactions.id, paymentTransactionId))
          .for("update")
          .limit(1);

        if (!txn) {
          throw new NotFoundException({
            code: "PAYMENT_NOT_FOUND",
            message: "Payment transaction not found",
          });
        }

        if (txn.status !== "captured" && txn.status !== "authorized") {
          throw new ConflictException({
            code: "PAYMENT_NOT_REFUNDABLE",
            message: `Cannot refund transaction in '${txn.status}' state`,
          });
        }

        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, txn.orderId))
          .for("update")
          .limit(1);

        if (!order) {
          throw new NotFoundException({
            code: "ORDER_NOT_FOUND",
            message: "Order linked to transaction not found",
          });
        }

        if (input.returnRequestId) {
          const [ret] = await tx
            .select()
            .from(returnRequests)
            .where(eq(returnRequests.id, input.returnRequestId))
            .for("update")
            .limit(1);

          if (!ret) {
            throw new NotFoundException({
              code: "RETURN_NOT_FOUND",
              message: "Return request not found",
            });
          }

          if (ret.orderId !== order.id) {
            throw new BadRequestException({
              code: "RETURN_ORDER_MISMATCH",
              message:
                "Return request does not belong to this payment transaction's order",
            });
          }

          if (ret.refundId) {
            const [linkedRefund] = await tx
              .select()
              .from(refunds)
              .where(eq(refunds.id, ret.refundId))
              .limit(1);
            if (linkedRefund && linkedRefund.status !== "failed") {
              throw new ConflictException({
                code: "RETURN_ALREADY_REFUNDED",
                message:
                  "An active refund has already been linked to this return request",
              });
            }
          }

          const [existingActiveForReturn] = await tx
            .select()
            .from(refunds)
            .where(
              and(
                eq(refunds.returnRequestId, ret.id),
                ne(refunds.status, "failed"),
              ),
            )
            .limit(1);
          if (existingActiveForReturn) {
            throw new ConflictException({
              code: "RETURN_ALREADY_REFUNDED",
              message: "An active refund already exists for this return request",
            });
          }
        }

        const [settings] = await tx
          .select()
          .from(storeSettings)
          .where(eq(storeSettings.singletonKey, "default"))
          .limit(1);

        const priorRefunds = await tx
          .select()
          .from(refunds)
          .where(eq(refunds.paymentTransactionId, txn.id));

        const alreadyRefundedPaise = priorRefunds
          .filter((r) => r.status !== "failed")
          .reduce((sum, r) => sum + r.amountPaise, 0);

        const remainingRefundable = txn.amountPaise - alreadyRefundedPaise;
        if (remainingRefundable <= 0) {
          throw new ConflictException({
            code: "ALREADY_FULLY_REFUNDED",
            message: "Payment transaction has already been fully refunded",
          });
        }

        const orderCurrency = order.currencyCode.trim().toUpperCase();
        const orderMinorUnit = order.currencyMinorUnit ?? 2;
        const orderLocale = await this.resolveOrderLocaleTx(
          tx,
          order.marketCode,
          orderCurrency,
        );

        if (input.amountPaise > remainingRefundable) {
          throw new ConflictException({
            code: "REFUND_EXCEEDS_REMAINING",
            message: `Requested refund ${formatMoneyMinor(input.amountPaise, orderCurrency, orderLocale, orderMinorUnit)} exceeds remaining captured balance ${formatMoneyMinor(remainingRefundable, orderCurrency, orderLocale, orderMinorUnit)}`,
          });
        }

        const isPartial = input.amountPaise < txn.amountPaise;
        if (isPartial && settings?.allowPartialRefunds !== true) {
          throw new UnprocessableEntityException({
            code: "PARTIAL_REFUNDS_NOT_ENABLED",
            message:
              "Partial refunds are disabled or unconfirmed in Store Settings (allowPartialRefunds)",
          });
        }

        const refundRef = `RFND-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
        const [initiatedRefund] = await tx
          .insert(refunds)
          .values({
            refundRef,
            paymentTransactionId: txn.id,
            orderId: order.id,
            returnRequestId: input.returnRequestId ?? null,
            amountPaise: input.amountPaise,
            currencyCode: orderCurrency,
            currencyMinorUnit: orderMinorUnit,
            refundType:
              input.amountPaise === remainingRefundable &&
              alreadyRefundedPaise === 0
                ? "full"
                : "partial",
            reason: input.reason,
            provider: txn.provider,
            gatewayRefundId: null,
            status: "initiated",
            idempotencyKey: effectiveIdempotencyKey,
            initiatedByStaffId: actor.staffId,
            initiatedByLabel: actor.email,
            isAutoRecovery: false,
            failureReason: null,
            processedAt: null,
          })
          .returning();

        return {
          initiatedRefund: initiatedRefund!,
          provider: txn.provider,
          gatewayPaymentId:
            txn.gatewayPaymentId ?? txn.gatewayOrderId ?? txn.transactionRef,
          gatewayOrderId: txn.gatewayOrderId ?? undefined,
          orderId: order.id,
          orderNumber: order.orderNumber,
          orderCurrency,
          orderMinorUnit,
          orderLocale,
          paymentTransactionId: txn.id,
        };
      });
    } catch (err) {
      if (
        err &&
        typeof err === "object" &&
        "__existingRefund" in err &&
        (err as { __existingRefund?: typeof refunds.$inferSelect })
          .__existingRefund
      ) {
        return mapRefundToDto(
          (err as { __existingRefund: typeof refunds.$inferSelect })
            .__existingRefund,
        );
      }
      if (isPgUniqueViolation(err)) {
        const [existingByKey] = await this.dbService.db
          .select()
          .from(refunds)
          .where(eq(refunds.idempotencyKey, effectiveIdempotencyKey))
          .limit(1);
        if (existingByKey) {
          return mapRefundToDto(existingByKey);
        }
        if (input.returnRequestId) {
          const [activeByReturn] = await this.dbService.db
            .select()
            .from(refunds)
            .where(
              and(
                eq(refunds.returnRequestId, input.returnRequestId),
                ne(refunds.status, "failed"),
              ),
            )
            .limit(1);
          if (activeByReturn) {
            return mapRefundToDto(activeByReturn);
          }
        }
      }
      throw err;
    }

    // Phase 2: execute gateway network call with no DB locks held.
    let refundStatus: "succeeded" | "processing" | "failed";
    let gatewayRefundId: string | null = null;
    let failureReason: string | null = null;
    let rethrowConfigError: ServiceUnavailableException | null = null;

    try {
      const adapter = this.gatewayRegistry.getAdapter(prepared.provider);
      const gatewayResult = await adapter.initiateRefund({
        gatewayPaymentId: prepared.gatewayPaymentId,
        gatewayOrderId: prepared.gatewayOrderId,
        amountPaise: input.amountPaise,
        currencyCode: prepared.orderCurrency,
        currencyMinorUnit: prepared.orderMinorUnit,
        refundRef: prepared.initiatedRefund.refundRef,
        reason: input.reason,
      });

      refundStatus =
        gatewayResult.status === "failed"
          ? "failed"
          : gatewayResult.status === "succeeded"
            ? "succeeded"
            : "processing";
      gatewayRefundId = gatewayResult.gatewayRefundId || null;
      failureReason = gatewayResult.failureReason ?? null;
    } catch (err) {
      const errResponse =
        err instanceof ServiceUnavailableException ? err.getResponse() : null;
      const errCode =
        typeof errResponse === "object" &&
        errResponse !== null &&
        "code" in errResponse
          ? String((errResponse as { code?: unknown }).code)
          : null;

      if (
        err instanceof ServiceUnavailableException &&
        errCode === "PAYMENT_GATEWAY_NOT_CONFIGURED"
      ) {
        refundStatus = "failed";
        failureReason = "Payment gateway credentials are not configured";
        rethrowConfigError = err;
      } else {
        // Ambiguous timeout/network failure: hold as "processing" to prevent accidental double-refunds.
        refundStatus = "processing";
        failureReason =
          "Gateway refund request timed out or errored; reconcile via gateway dashboard";
      }
    }

    // Phase 3: commit final refund state, order totals, history, audit, and email outbox.
    const finalized = await this.dbService.withTransaction(async (tx) => {
      const [refundRow] = await tx
        .select()
        .from(refunds)
        .where(eq(refunds.id, prepared.initiatedRefund.id))
        .for("update")
        .limit(1);

      if (!refundRow) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Initiated refund record not found",
        });
      }

      if (refundRow.status !== "initiated") {
        // Already transitioned concurrently by a gateway webhook.
        return {
          refund: refundRow,
          orderNumber: prepared.orderNumber,
          emailIds: [] as Array<string | null>,
        };
      }

      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, prepared.orderId))
        .for("update")
        .limit(1);

      if (!order) {
        throw new NotFoundException({
          code: "ORDER_NOT_FOUND",
          message: "Order linked to transaction not found",
        });
      }

      const now = new Date();
      const [updatedRefund] = await tx
        .update(refunds)
        .set({
          gatewayRefundId,
          status: refundStatus,
          failureReason,
          processedAt: refundStatus === "succeeded" ? now : null,
          updatedAt: now,
        })
        .where(eq(refunds.id, refundRow.id))
        .returning();

      const linkedReturnId = refundRow.returnRequestId ?? input.returnRequestId ?? null;
      if (refundStatus !== "failed") {
        const nextTotalRefunded = order.refundedPaise + input.amountPaise;
        const nextPaymentStatus: PaymentStatus =
          nextTotalRefunded >= order.totalPayablePaise
            ? "refunded"
            : "partially_refunded";

        await tx
          .update(orders)
          .set({
            refundedPaise: nextTotalRefunded,
            paymentStatus: nextPaymentStatus,
            ...(nextPaymentStatus === "refunded" && order.refundPendingAfterCancel
              ? {
                  refundPendingAfterCancel: false,
                  refundPendingReason: null,
                }
              : {}),
            updatedAt: now,
          })
          .where(eq(orders.id, order.id));

        await recomputeCustomerStatsTx(tx, order.customerId);

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromOrderStatus: order.orderStatus,
          toOrderStatus: order.orderStatus,
          fromPaymentStatus: order.paymentStatus,
          toPaymentStatus: nextPaymentStatus,
          label:
            nextPaymentStatus === "refunded"
              ? `Full refund ${updatedRefund!.refundRef} (${refundStatus})`
              : `Partial refund ${updatedRefund!.refundRef} ${formatMoneyMinor(input.amountPaise, prepared.orderCurrency, prepared.orderLocale, prepared.orderMinorUnit)} (${refundStatus})`,
          note: input.reason,
          actorType: "staff",
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
        });

        if (linkedReturnId) {
          const [ret] = await tx
            .select()
            .from(returnRequests)
            .where(eq(returnRequests.id, linkedReturnId))
            .for("update")
            .limit(1);

          if (ret) {
            const nextStage: ReturnWorkflowStage =
              refundStatus === "succeeded" ? "closed" : "refund_pending";
            const nextOutcome =
              refundStatus === "succeeded" ? "refunded" : "pending";

            await tx
              .update(returnRequests)
              .set({
                refundId: updatedRefund!.id,
                refundAmountPaise: updatedRefund!.amountPaise,
                stage: nextStage,
                terminalOutcome: nextOutcome,
                updatedAt: now,
              })
              .where(eq(returnRequests.id, ret.id));

            await tx.insert(returnHistory).values({
              returnRequestId: ret.id,
              fromStage: ret.stage,
              toStage: nextStage,
              actorType: "staff",
              actorStaffId: actor.staffId,
              actorLabel: actor.email,
              customerNote: `Refund ${updatedRefund!.refundRef} (${refundStatus}) initiated`,
            });
          }
        }
      } else if (linkedReturnId) {
        const [ret] = await tx
          .select()
          .from(returnRequests)
          .where(eq(returnRequests.id, linkedReturnId))
          .for("update")
          .limit(1);
        if (ret) {
          await tx.insert(returnHistory).values({
            returnRequestId: ret.id,
            fromStage: ret.stage,
            toStage: ret.stage,
            actorType: "staff",
            actorStaffId: actor.staffId,
            actorLabel: actor.email,
            customerNote: null,
            internalNote: `Refund ${updatedRefund!.refundRef} failed: ${failureReason ?? "unknown"}`,
          });
        }
      }

      await this.auditService.record(
        {
          actor,
          action: "payment.refund",
          entityType: "refund",
          entityId: updatedRefund!.id,
          summary: `${updatedRefund!.refundRef} ${formatMoneyMinor(input.amountPaise, prepared.orderCurrency, prepared.orderLocale, prepared.orderMinorUnit)} on ${order.orderNumber} (${refundStatus})`,
          changesJson: {
            orderId: order.id,
            paymentTransactionId: prepared.paymentTransactionId,
            amountPaise: input.amountPaise,
            currencyCode: prepared.orderCurrency,
            status: refundStatus,
            reason: input.reason,
          },
        },
        tx,
      );

      const emailIds: Array<string | null> = [];
      if (refundStatus !== "failed") {
        emailIds.push(
          await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `refund:${updatedRefund!.id}:${refundStatus}`,
            templateKey:
              refundStatus === "succeeded"
                ? "refund_completed"
                : "refund_initiated",
            category: "transactional",
            recipientEmail: order.customerEmail,
            recipientName: order.customerName,
            customerId: order.customerId,
            orderId: order.id,
            returnRequestId: input.returnRequestId ?? null,
            variables: {
              customerName: order.customerName,
              orderNumber: order.orderNumber,
              refundRef: updatedRefund!.refundRef,
              amountPaise: input.amountPaise,
              currencyCode: prepared.orderCurrency,
              currencyMinorUnit: prepared.orderMinorUnit,
              locale: prepared.orderLocale,
            },
          }),
        );
      }

      return {
        refund: updatedRefund!,
        orderNumber: order.orderNumber,
        emailIds,
      };
    });

    if (rethrowConfigError) {
      throw rethrowConfigError;
    }

    await this.notificationsService.dispatchOutboxAfterCommit(finalized.emailIds);
    return mapRefundToDto(finalized.refund, finalized.orderNumber);
  }

  /**
   * Phase 1 of automatic recovery refund: creates (or reuses idempotently) an "initiated"
   * refund row inside the caller's short DB transaction without performing any external HTTP calls.
   */
  async prepareAutoRecoveryRefundTx(
    tx: DrizzleDb,
    params: {
      order: typeof orders.$inferSelect;
      txn: typeof paymentTransactions.$inferSelect;
      failureReason: string;
      isDuplicateCapture?: boolean;
    },
  ): Promise<{
    refund: typeof refunds.$inferSelect;
    alreadyPrepared: boolean;
    provider: typeof paymentTransactions.$inferSelect["provider"];
    gatewayPaymentId: string;
    gatewayOrderId: string | undefined;
    orderCurrency: string;
    orderMinorUnit: number;
    orderLocale: string;
    isDuplicateCapture: boolean;
    reasonText: string;
  }> {
    const idemKey = `auto-recovery:${params.txn.id}`;
    const existing = await tx
      .select()
      .from(refunds)
      .where(eq(refunds.idempotencyKey, idemKey))
      .limit(1);

    const orderCurrency = params.order.currencyCode.trim().toUpperCase();
    const orderMinorUnit = params.order.currencyMinorUnit ?? 2;
    const orderLocale = await this.resolveOrderLocaleTx(
      tx,
      params.order.marketCode,
      orderCurrency,
    );
    const isDup = Boolean(params.isDuplicateCapture);
    const reasonPrefix = isDup
      ? "Duplicate capture recovery"
      : "Late payment recovery";
    const reasonText = `${reasonPrefix}: ${params.failureReason}`;

    if (existing.length > 0) {
      const row = existing[0]!;
      return {
        refund: row,
        alreadyPrepared: row.status !== "initiated",
        provider: params.txn.provider,
        gatewayPaymentId:
          params.txn.gatewayPaymentId ??
          params.txn.gatewayOrderId ??
          params.txn.transactionRef,
        gatewayOrderId: params.txn.gatewayOrderId ?? undefined,
        orderCurrency,
        orderMinorUnit,
        orderLocale,
        isDuplicateCapture: isDup,
        reasonText: row.reason,
      };
    }

    const initiatedByLabel = isDup
      ? "system:duplicate-capture-recovery"
      : "system:late-capture-recovery";
    const refundRef = `AUTO-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;

    const [created] = await tx
      .insert(refunds)
      .values({
        refundRef,
        paymentTransactionId: params.txn.id,
        orderId: params.order.id,
        amountPaise: params.txn.amountPaise,
        currencyCode: orderCurrency,
        currencyMinorUnit: orderMinorUnit,
        refundType: "full",
        reason: reasonText,
        provider: params.txn.provider,
        gatewayRefundId: null,
        status: "initiated",
        idempotencyKey: idemKey,
        initiatedByStaffId: null,
        initiatedByLabel,
        isAutoRecovery: true,
        failureReason: null,
        processedAt: null,
      })
      .returning();

    return {
      refund: created!,
      alreadyPrepared: false,
      provider: params.txn.provider,
      gatewayPaymentId:
        params.txn.gatewayPaymentId ??
        params.txn.gatewayOrderId ??
        params.txn.transactionRef,
      gatewayOrderId: params.txn.gatewayOrderId ?? undefined,
      orderCurrency,
      orderMinorUnit,
      orderLocale,
      isDuplicateCapture: isDup,
      reasonText,
    };
  }

  /**
   * Phases 2 & 3 of automatic recovery refund: performs the gateway HTTP call with NO DB locks held,
   * then persists the final refund/order status, audit record, and notification outbox row.
   */
  async executeAndFinalizeAutoRecoveryRefund(
    prepared: Awaited<ReturnType<RefundsService["prepareAutoRecoveryRefundTx"]>>,
  ): Promise<{ refund: typeof refunds.$inferSelect; emailId: string | null }> {
    if (prepared.alreadyPrepared) {
      return { refund: prepared.refund, emailId: null };
    }

    let status: "succeeded" | "processing" | "failed";
    let gatewayRefundId: string | null = null;
    let failureReason: string | null = null;

    try {
      const adapter = this.gatewayRegistry.getAdapter(prepared.provider);
      const gatewayResult = await adapter.initiateRefund({
        gatewayPaymentId: prepared.gatewayPaymentId,
        gatewayOrderId: prepared.gatewayOrderId,
        amountPaise: prepared.refund.amountPaise,
        currencyCode: prepared.orderCurrency,
        currencyMinorUnit: prepared.orderMinorUnit,
        refundRef: prepared.refund.refundRef,
        reason: `Automated ${prepared.isDuplicateCapture ? "duplicate capture recovery" : "late payment recovery"} refund: ${prepared.reasonText}`,
      });

      status =
        gatewayResult.status === "failed"
          ? "failed"
          : gatewayResult.status === "succeeded"
            ? "succeeded"
            : "processing";
      gatewayRefundId = gatewayResult.gatewayRefundId || null;
      failureReason = gatewayResult.failureReason ?? null;
    } catch {
      status = "processing";
      failureReason =
        "Gateway auto-recovery refund timed out or errored; reconcile via gateway dashboard";
    }

    return this.dbService.withTransaction(async (tx) => {
      const [refundRow] = await tx
        .select()
        .from(refunds)
        .where(eq(refunds.id, prepared.refund.id))
        .for("update")
        .limit(1);

      if (!refundRow || refundRow.status !== "initiated") {
        return { refund: refundRow ?? prepared.refund, emailId: null };
      }

      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, refundRow.orderId))
        .for("update")
        .limit(1);

      const now = new Date();
      const [updatedRefund] = await tx
        .update(refunds)
        .set({
          gatewayRefundId,
          status,
          failureReason,
          processedAt: status === "succeeded" ? now : null,
          updatedAt: now,
        })
        .where(eq(refunds.id, refundRow.id))
        .returning();

      if (order && !prepared.isDuplicateCapture) {
        const nextRefunded =
          status === "succeeded"
            ? Math.min(
                order.totalPayablePaise,
                order.refundedPaise + refundRow.amountPaise,
              )
            : order.refundedPaise;
        const nextPayStatus: PaymentStatus =
          status === "succeeded"
            ? nextRefunded >= order.totalPayablePaise
              ? "refunded"
              : "partially_refunded"
            : order.paymentStatus;

        await tx
          .update(orders)
          .set({
            paymentStatus: nextPayStatus,
            refundedPaise: nextRefunded,
            ...(status === "succeeded"
              ? {
                  refundPendingAfterCancel: false,
                  refundPendingReason: null,
                }
              : {
                  refundPendingAfterCancel: true,
                  refundPendingReason: `Auto-refund ${updatedRefund!.refundRef} pending (${status})${failureReason ? `: ${failureReason}` : ""}`,
                }),
            updatedAt: now,
          })
          .where(eq(orders.id, order.id));

        await recomputeCustomerStatsTx(tx, order.customerId);
      }

      await this.auditService.record(
        {
          action: prepared.isDuplicateCapture
            ? "payment.duplicate_capture_auto_refund"
            : "payment.auto_recovery_refund",
          entityType: "refund",
          entityId: updatedRefund!.id,
          summary: prepared.isDuplicateCapture
            ? `Auto-refund ${updatedRefund!.refundRef} triggered on ${order?.orderNumber ?? updatedRefund!.orderId} (duplicate capture detected, ${status})`
            : `Auto-refund ${updatedRefund!.refundRef} triggered on ${order?.orderNumber ?? updatedRefund!.orderId} (late capture recovery, ${status})`,
          changesJson: {
            orderNumber: order?.orderNumber ?? null,
            amountPaise: updatedRefund!.amountPaise,
            currencyCode: prepared.orderCurrency,
            reason: prepared.reasonText,
            status,
          },
        },
        tx,
      );

      const emailId = order
        ? await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `refund:${updatedRefund!.id}:${status}`,
            templateKey:
              status === "succeeded" ? "refund_completed" : "refund_initiated",
            category: "transactional",
            recipientEmail: order.customerEmail,
            recipientName: order.customerName,
            customerId: order.customerId,
            orderId: order.id,
            variables: {
              customerName: order.customerName,
              orderNumber: order.orderNumber,
              refundRef: updatedRefund!.refundRef,
              amountPaise: updatedRefund!.amountPaise,
              currencyCode: prepared.orderCurrency,
              currencyMinorUnit: prepared.orderMinorUnit,
              locale: prepared.orderLocale,
            },
          })
        : null;

      return { refund: updatedRefund!, emailId };
    });
  }

  async listRefundsForOrder(orderId: string): Promise<RefundDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(refunds)
      .where(eq(refunds.orderId, orderId))
      .orderBy(desc(refunds.createdAt));

    return rows.map((r) => mapRefundToDto(r));
  }
}

