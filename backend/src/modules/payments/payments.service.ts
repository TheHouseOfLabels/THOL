import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type {
  AdminPaymentsQueryInput,
  AuthenticatedActorDto,
  GatewayPaymentInitiationSessionDto,
  PaymentGatewayProvider,
  PaymentStatus,
  PaymentTransactionDto,
  PaymentVerificationResultDto,
  RefundDto,
  RetryPaymentRequestInput,
  VerifyPaymentRequestInput,
  WebhookEventDto,
} from "@thol/contracts";
import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { PoolClient } from "pg";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  carts,
  couponRedemptions,
  coupons,
  orderItems,
  orders,
  orderStatusHistory,
  paymentTransactions,
  refunds,
  returnHistory,
  returnRequests,
  stockReservations,
  storeSettings,
  webhookEvents,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { CouponsService } from "../coupons/coupons.service";
import { InventoryReservationService } from "../inventory/inventory-reservation.service";
import { NotificationsService } from "../notifications/notifications.service";
import { OrdersService, recomputeCustomerStatsTx } from "../orders/orders.service";
import type { ParsedWebhookEvent } from "./adapters/payment-gateway.interface";
import { SandboxGatewayAdapter } from "./adapters/sandbox-gateway.adapter";
import { PaymentGatewayRegistry } from "./payment-gateway.registry";
import { mapRefundToDto, RefundsService } from "./refunds.service";

@Injectable()
export class PaymentsService {
  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly dbService: DatabaseService,
    private readonly gatewayRegistry: PaymentGatewayRegistry,
    private readonly sandboxAdapter: SandboxGatewayAdapter,
    private readonly reservationService: InventoryReservationService,
    private readonly couponsService: CouponsService,
    private readonly ordersService: OrdersService,
    private readonly refundsService: RefundsService,
    private readonly notificationsService: NotificationsService,
    private readonly auditService: AuditService,
  ) {}

  async createOrderPaymentAttemptTx(
    tx: DrizzleDb,
    params: {
      order: typeof orders.$inferSelect;
      attemptNumber: number;
      provider: PaymentGatewayProvider;
      method: "upi" | "card" | "netbanking" | "cod";
      idempotencyKey?: string;
    },
  ): Promise<{
    transaction: typeof paymentTransactions.$inferSelect;
    gatewaySession: GatewayPaymentInitiationSessionDto;
  }> {
    const orderCurrency = params.order.currencyCode.trim().toUpperCase();
    const orderMinorUnit = params.order.currencyMinorUnit ?? 2;
    const adapter = this.gatewayRegistry.getAdapter(params.provider);
    const gatewayOrder = await adapter.createOrder({
      orderId: params.order.id,
      orderNumber: params.order.orderNumber,
      amountPaise: params.order.totalPayablePaise,
      currencyCode: orderCurrency,
      currencyMinorUnit: orderMinorUnit,
      customerName: params.order.customerName,
      customerEmail: params.order.customerEmail,
      customerPhone: params.order.customerPhone,
      attemptNumber: params.attemptNumber,
    });

    const transactionRef = `TXN-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const isCod = params.method === "cod";

    const [txn] = await tx
      .insert(paymentTransactions)
      .values({
        transactionRef,
        orderId: params.order.id,
        attemptNumber: params.attemptNumber,
        provider: params.provider,
        method: params.method,
        amountPaise: params.order.totalPayablePaise,
        currencyCode: orderCurrency,
        gatewayOrderId: gatewayOrder.gatewayOrderId,
        maskedInstrument: isCod ? "Cash / UPI on Delivery" : null,
        status: isCod ? "pending" : "initiated",
        idempotencyKey: params.idempotencyKey ?? null,
        rawResponseSanitized: gatewayOrder.rawResponse,
      })
      .returning();

    return {
      transaction: txn!,
      gatewaySession: {
        provider: params.provider,
        mode: gatewayOrder.mode,
        gatewayOrderId: gatewayOrder.gatewayOrderId,
        amountPaise: params.order.totalPayablePaise,
        currencyCode: orderCurrency,
        currencyMinorUnit: orderMinorUnit,
        orderNumber: params.order.orderNumber,
        checkoutKeyOrAppId: gatewayOrder.checkoutKeyOrAppId,
        paymentSessionId: gatewayOrder.paymentSessionId ?? null,
        instructions: gatewayOrder.instructions,
      },
    };
  }

  /**
   * Authoritative client verification callback (`/store/payments/verify`).
   * Never trusts browser status alone: verifies cryptographic HMAC signature, validates
   * gateway status/amount/currency/order, consumes or revalidates inventory, and handles late-capture auto-refunds.
   */
  async verifyClientPayment(
    owner: StoreOwnerContext | null,
    input: VerifyPaymentRequestInput,
  ): Promise<PaymentVerificationResultDto> {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Active customer or guest checkout session required",
      });
    }

    const ownedOrder = await this.ordersService.findOwnedOrderRow(
      owner,
      input.orderNumber,
    );

    const [txnLookup] = await this.dbService.db
      .select()
      .from(paymentTransactions)
      .where(
        input.paymentTransactionRef
          ? and(
              eq(paymentTransactions.orderId, ownedOrder.id),
              eq(paymentTransactions.transactionRef, input.paymentTransactionRef),
            )
          : and(
              eq(paymentTransactions.orderId, ownedOrder.id),
              eq(paymentTransactions.gatewayOrderId, input.gatewayOrderId),
            ),
      )
      .limit(1);

    if (!txnLookup) {
      throw new NotFoundException({
        code: "PAYMENT_ATTEMPT_NOT_FOUND",
        message: "Matching payment attempt not found for this order",
      });
    }

    if (input.provider && input.provider !== txnLookup.provider) {
      throw new BadRequestException({
        code: "PAYMENT_PROVIDER_MISMATCH",
        message: "Payment provider does not match the backend payment attempt",
      });
    }

    const adapter = this.gatewayRegistry.getAdapter(txnLookup.provider);

    if (txnLookup.gatewayOrderId !== input.gatewayOrderId) {
      throw new BadRequestException({
        code: "ORDER_REFERENCE_MISMATCH",
        message: "Gateway order ID does not match the backend payment attempt",
      });
    }

    const sigValid = adapter.verifyClientSignature({
      gatewayOrderId: input.gatewayOrderId,
      gatewayPaymentId: input.gatewayPaymentId,
      gatewaySignature: input.gatewaySignature,
    });

    if (!sigValid) {
      throw new BadRequestException({
        code: "INVALID_PAYMENT_SIGNATURE",
        message: "Payment signature verification failed",
      });
    }

    const fetched = await adapter.fetchPaymentStatus({
      gatewayOrderId: input.gatewayOrderId,
      gatewayPaymentId: input.gatewayPaymentId,
      expectedAmountPaise: ownedOrder.totalPayablePaise,
      expectedCurrency: ownedOrder.currencyCode.trim().toUpperCase(),
      currencyMinorUnit: ownedOrder.currencyMinorUnit ?? 2,
    });

    if (
      fetched.amountPaise !== ownedOrder.totalPayablePaise ||
      fetched.currencyCode.trim().toUpperCase() !==
        ownedOrder.currencyCode.trim().toUpperCase() ||
      fetched.gatewayOrderId !== input.gatewayOrderId
    ) {
      throw new BadRequestException({
        code: "PAYMENT_VERIFICATION_MISMATCH",
        message: "Gateway payment amount, currency, or order reference does not match backend order",
      });
    }

    if (fetched.status === "failed") {
      return this.dbService.withTransaction(async (tx, rawClient) => {
        const res = await this.handlePaymentFailedTx(tx, rawClient, {
          orderId: ownedOrder.id,
          txnId: txnLookup.id,
          gatewayPaymentId: input.gatewayPaymentId,
          failureCode: fetched.failureCode ?? "PAYMENT_FAILED",
          failureReason: fetched.failureReason ?? "Payment reported failed by gateway",
          actorLabel: "client-verify",
        });
        return {
          verified: false,
          idempotent: res.ignored,
          orderStatus: res.order.orderStatus,
          paymentStatus: res.order.paymentStatus,
          transactionStatus: res.txn.status,
          autoRefundTriggered: false,
          autoRefundRef: null,
          message: res.message,
        };
      });
    }

    if (fetched.status !== "captured") {
      return {
        verified: false,
        idempotent: false,
        orderStatus: ownedOrder.orderStatus,
        paymentStatus: ownedOrder.paymentStatus,
        transactionStatus: fetched.status,
        autoRefundTriggered: false,
        autoRefundRef: null,
        message: `Payment is currently '${fetched.status}' and has not been captured yet. Your order will be confirmed once capture completes.`,
      };
    }

    const verificationOutcome = await this.dbService.withTransaction(
      async (tx, rawClient) => {
        const captured = await this.handlePaymentCapturedTx(tx, rawClient, {
          orderId: ownedOrder.id,
          txnId: txnLookup.id,
          gatewayPaymentId: input.gatewayPaymentId,
          gatewaySignature: input.gatewaySignature,
          maskedInstrument:
            input.maskedInstrument ?? fetched.maskedInstrument ?? "Online Payment",
          rawResponse: fetched.rawResponse,
          actorLabel: "client-verify",
        });

        return {
          result: {
            verified: true,
            idempotent: captured.alreadyCaptured,
            orderStatus: captured.order.orderStatus,
            paymentStatus: captured.order.paymentStatus,
            transactionStatus: captured.txn.status,
            autoRefundTriggered: Boolean(captured.autoRefund),
            autoRefundRef: captured.autoRefund?.refundRef ?? null,
            message: captured.message,
          } as PaymentVerificationResultDto,
          emailIds: captured.emailIds,
          pendingAutoRefund: captured.pendingAutoRefund,
        };
      },
    );

    let allEmailIds = [...verificationOutcome.emailIds];
    if (verificationOutcome.pendingAutoRefund) {
      const refOutcome =
        await this.refundsService.executeAndFinalizeAutoRecoveryRefund(
          verificationOutcome.pendingAutoRefund,
        );
      allEmailIds.push(refOutcome.emailId);
    }

    await this.notificationsService.dispatchOutboxAfterCommit(allEmailIds);
    return verificationOutcome.result;
  }

  /**
   * Non-production cryptographic sandbox completion helper so UI checkout can exercise real
   * signature verification and failure-retry cycles without exposing signing secrets to browsers.
   */
  async simulateSandboxPaymentOutcome(
    owner: StoreOwnerContext | null,
    input: {
      orderNumber: string;
      paymentTransactionRef?: string;
      outcome: "capture" | "fail";
      maskedInstrument?: string;
    },
  ) {
    if (!this.sandboxAdapter.isConfigured()) {
      throw new ForbiddenException({
        code: "SANDBOX_DISABLED",
        message: "Sandbox simulation is only permitted in non-production environments",
      });
    }
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Active customer or guest checkout session required",
      });
    }

    const ownedOrder = await this.ordersService.findOwnedOrderRow(
      owner,
      input.orderNumber,
    );

    const [txn] = await this.dbService.db
      .select()
      .from(paymentTransactions)
      .where(
        input.paymentTransactionRef
          ? and(
              eq(paymentTransactions.orderId, ownedOrder.id),
              eq(paymentTransactions.transactionRef, input.paymentTransactionRef),
            )
          : eq(paymentTransactions.orderId, ownedOrder.id),
      )
      .orderBy(desc(paymentTransactions.attemptNumber))
      .limit(1);

    if (!txn || txn.provider !== "sandbox" || !txn.gatewayOrderId) {
      throw new ConflictException({
        code: "NOT_SANDBOX_ATTEMPT",
        message: "Latest payment attempt for this order is not a sandbox session",
      });
    }

    const gatewayPaymentId = `sbx_pay_${randomUUID().slice(0, 10)}`;
    if (input.outcome === "fail") {
      return this.dbService.withTransaction(async (tx, rawClient) => {
        const res = await this.handlePaymentFailedTx(tx, rawClient, {
          orderId: ownedOrder.id,
          txnId: txn.id,
          gatewayPaymentId,
          failureCode: "SANDBOX_SIMULATED_DECLINE",
          failureReason: "Customer simulated payment failure in sandbox mode",
          actorLabel: "sandbox-simulator",
        });
        return {
          verified: false,
          idempotent: res.ignored,
          orderStatus: res.order.orderStatus,
          paymentStatus: res.order.paymentStatus,
          transactionStatus: res.txn.status,
          autoRefundTriggered: false,
          autoRefundRef: null,
          message: res.message,
        };
      });
    }

    const sig = this.sandboxAdapter.signClientPayment(
      txn.gatewayOrderId,
      gatewayPaymentId,
    );
    return this.verifyClientPayment(owner, {
      orderNumber: ownedOrder.orderNumber,
      paymentTransactionRef: txn.transactionRef,
      provider: "sandbox",
      gatewayOrderId: txn.gatewayOrderId,
      gatewayPaymentId,
      gatewaySignature: sig,
      maskedInstrument: input.maskedInstrument ?? "Sandbox UPI (verified@thol)",
    });
  }

  /**
   * Creates a fresh payment attempt on an eligible pending/failed unpaid order.
   * Ensures reservations remain valid (or re-reserves if previously expired & stock still exists)
   * and enforces database constraint preventing duplicate captured payments.
   */
  async retryOrderPayment(
    owner: StoreOwnerContext | null,
    orderRef: string,
    input: RetryPaymentRequestInput,
  ) {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Active customer or guest checkout session required",
      });
    }

    const committed = await this.dbService.withTransaction(
      async (tx, rawClient) => {
        const owned = await this.ordersService.findOwnedOrderRow(
          owner,
          orderRef,
          tx,
        );
        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, owned.id))
          .for("update")
          .limit(1);

        if (!order) {
          throw new NotFoundException({
            code: "ORDER_NOT_FOUND",
            message: "Order not found",
          });
        }

        if (order.paymentMethod === "cod") {
          throw new ConflictException({
            code: "COD_NOT_RETRIABLE",
            message:
              "Cash on Delivery orders do not support online payment retries",
          });
        }

        if (
          order.orderStatus === "cancelled" ||
          order.orderStatus === "completed"
        ) {
          throw new ConflictException({
            code: "ORDER_NOT_RETRIABLE",
            message: `Cannot retry payment for ${order.orderStatus} order`,
          });
        }

        if (
          order.paymentStatus === "successful" ||
          order.paymentStatus === "refunded" ||
          order.paymentStatus === "partially_refunded"
        ) {
          throw new ConflictException({
            code: "ORDER_ALREADY_PAID",
            message: "Order already has a successful captured payment",
          });
        }

        const [settings] = await tx
          .select()
          .from(storeSettings)
          .where(eq(storeSettings.singletonKey, "default"))
          .limit(1);

        const method = input.paymentMethod ?? order.paymentMethod;
        if ((method as string) === "cod") {
          throw new BadRequestException({
            code: "COD_NOT_RETRIABLE",
            message:
              "Cash on Delivery is not permitted when retrying an online payment",
          });
        }

        // If the order's coupon redemption was released on reservation expiry, re-validate and re-consume it.
        if (order.couponId) {
          const [redemption] = await tx
            .select()
            .from(couponRedemptions)
            .where(
              and(
                eq(couponRedemptions.orderId, order.id),
                eq(couponRedemptions.couponId, order.couponId),
              ),
            )
            .for("update")
            .limit(1);

          if (redemption && redemption.releasedAt !== null) {
            const [coupon] = await tx
              .select()
              .from(coupons)
              .where(eq(coupons.id, order.couponId))
              .for("update")
              .limit(1);
            const nowCheck = new Date();
            if (
              !coupon ||
              !coupon.isActive ||
              (coupon.startsAt && nowCheck < coupon.startsAt) ||
              (coupon.expiresAt && nowCheck > coupon.expiresAt) ||
              (coupon.usageLimit !== null &&
                coupon.timesUsed >= coupon.usageLimit)
            ) {
              throw new ConflictException({
                code: "COUPON_NO_LONGER_AVAILABLE",
                message: `Coupon ${order.couponCode ?? ""} is no longer valid or has reached its usage limit. Please place a new order.`,
              });
            }

            if (coupon.perCustomerLimit !== null) {
              const identityClauses = [];
              if (order.customerId) {
                identityClauses.push(
                  eq(couponRedemptions.customerId, order.customerId),
                );
              }
              if (order.customerEmail) {
                identityClauses.push(
                  sql`LOWER(${couponRedemptions.customerEmail}) = ${order.customerEmail.trim().toLowerCase()}`,
                );
              }
              if (order.guestTokenHash) {
                identityClauses.push(
                  eq(couponRedemptions.guestTokenHash, order.guestTokenHash),
                );
              }
              if (identityClauses.length > 0) {
                const [usedRow] = await tx
                  .select({ count: sql<number>`count(*)::int` })
                  .from(couponRedemptions)
                  .where(
                    and(
                      eq(couponRedemptions.couponId, coupon.id),
                      isNull(couponRedemptions.releasedAt),
                      or(...identityClauses),
                    ),
                  );
                if ((usedRow?.count ?? 0) >= coupon.perCustomerLimit) {
                  throw new ConflictException({
                    code: "COUPON_NO_LONGER_AVAILABLE",
                    message: `Per-customer limit reached for coupon ${order.couponCode ?? ""}. Please place a new order.`,
                  });
                }
              }
            }

            const incremented = await tx
              .update(coupons)
              .set({
                timesUsed: sql`${coupons.timesUsed} + 1`,
                updatedAt: nowCheck,
              })
              .where(
                and(
                  eq(coupons.id, coupon.id),
                  sql`(${coupons.usageLimit} IS NULL OR ${coupons.timesUsed} < ${coupons.usageLimit})`,
                ),
              )
              .returning({ id: coupons.id });
            if (incremented.length === 0) {
              throw new ConflictException({
                code: "COUPON_NO_LONGER_AVAILABLE",
                message: `Coupon ${order.couponCode ?? ""} reached its usage limit. Please place a new order.`,
              });
            }

            await tx
              .update(couponRedemptions)
              .set({ releasedAt: null, redeemedAt: nowCheck })
              .where(eq(couponRedemptions.id, redemption.id));
          }
        }

        const [attemptMaxRow] = await tx
          .select({
            maxAttempt: sql<number>`COALESCE(MAX(${paymentTransactions.attemptNumber}), 0)::int`,
          })
          .from(paymentTransactions)
          .where(eq(paymentTransactions.orderId, order.id));
        const nextAttempt = (attemptMaxRow?.maxAttempt ?? 0) + 1;

        const items = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id));

        let nextReservationGroupId = order.reservationGroupId;
        let freshResResult: {
          reservations: Array<typeof stockReservations.$inferSelect>;
          expiresAt: Date;
        } | null = null;
        let existingExpiresAt: Date | null = null;

        let needsFreshHold = !order.reservationGroupId;
        if (order.reservationGroupId) {
          const existingResRows = await tx
            .select()
            .from(stockReservations)
            .where(
              eq(
                stockReservations.reservationGroupId,
                order.reservationGroupId,
              ),
            )
            .for("update");

          const now = new Date();
          if (existingResRows.length === 0) {
            needsFreshHold = false; // e.g., untracked made-to-order only
          } else {
            const allActiveValid = existingResRows.every(
              (r) => r.status === "active" && r.expiresAt > now,
            );
            if (allActiveValid) {
              existingExpiresAt = existingResRows[0]!.expiresAt;
            } else {
              needsFreshHold = true;
              await this.reservationService.releaseGroupInTx(
                tx,
                order.reservationGroupId,
                `Released expired hold before retry attempt #${nextAttempt}`,
                "payment-retry",
              );
            }
          }
        }

        if (needsFreshHold && items.length > 0) {
          const createdRes = await this.reservationService.createReservationsInTx(
            tx,
            rawClient,
            {
              items: items.map((it) => ({
                variantId: it.variantId,
                quantity: it.quantity,
              })),
              customerId: order.customerId ?? undefined,
              cartId: order.cartId ?? undefined,
              checkoutReference: order.orderNumber,
              idempotencyKey: `retry:${order.id}:${nextAttempt}`,
              actorLabel: "payment-retry",
            },
          );
          nextReservationGroupId = createdRes.reservationGroupId;
          freshResResult = {
            reservations: createdRes.reservations,
            expiresAt: createdRes.expiresAt,
          };
          existingExpiresAt = createdRes.expiresAt;
        }

        const adapter = this.gatewayRegistry.resolveGatewayForCheckout({
          paymentMethod: method,
          requestedGateway: input.paymentGateway,
          configuredPrimaryGateway: settings?.primaryPaymentGateway ?? null,
        });

        const [updatedOrder] = await tx
          .update(orders)
          .set({
            paymentMethod: method,
            paymentGateway: adapter.provider,
            paymentStatus: "initiated",
            reservationGroupId: nextReservationGroupId,
            updatedAt: new Date(),
          })
          .where(eq(orders.id, order.id))
          .returning();

        const attempt = await this.createOrderPaymentAttemptTx(tx, {
          order: updatedOrder!,
          attemptNumber: nextAttempt,
          provider: adapter.provider,
          method,
        });

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromOrderStatus: order.orderStatus,
          toOrderStatus: updatedOrder!.orderStatus,
          fromPaymentStatus: order.paymentStatus,
          toPaymentStatus: "initiated",
          label: `Payment retry attempt #${nextAttempt} initiated (${adapter.provider})`,
          actorType: owner.kind === "customer" ? "customer" : "system",
          actorLabel: owner.kind === "customer" ? owner.email : "guest-session",
        });

        const hydrated = await this.ordersService.hydrateOrders([updatedOrder!], {
          includeAdminNotes: false,
          db: tx,
        });

        return {
          hydratedOrder: hydrated[0]!,
          paymentAttemptId: attempt.transaction.id,
          paymentTransactionRef: attempt.transaction.transactionRef,
          attemptNumber: nextAttempt,
          reservationGroupId: nextReservationGroupId,
          reservationExpiresAt: existingExpiresAt
            ? existingExpiresAt.toISOString()
            : null,
          gatewaySession: attempt.gatewaySession,
          freshResResult,
        };
      },
    );

    if (committed.freshResResult) {
      await this.reservationService.enqueueGroupExpiries(
        committed.freshResResult.reservations,
        committed.freshResResult.expiresAt,
      );
    }

    const { freshResResult: _ignore, hydratedOrder, ...rest } = committed;
    const {
      customerId: _cid,
      quoteId: _qid,
      reservationGroupId: _rg,
      internalNotes: _notes,
      ...publicOrder
    } = hydratedOrder;

    return {
      order: publicOrder,
      ...rest,
    };
  }

  /**
   * Authoritative raw-body webhook entrypoint (`/api/v1/webhooks/:provider`).
   */
  async processWebhook(
    provider: PaymentGatewayProvider,
    rawBody: Buffer,
    parsedBody: Record<string, unknown>,
    headers: Record<string, string | string[] | undefined>,
  ) {
    if (provider === "cod") {
      throw new BadRequestException({
        code: "INVALID_WEBHOOK_PROVIDER",
        message: "COD does not support asynchronous gateway webhooks",
      });
    }

    const adapter = this.gatewayRegistry.getAdapter(provider);
    const sigCheck = adapter.verifyWebhookSignature(rawBody, headers);
    if (!sigCheck.valid) {
      throw new UnauthorizedException({
        code: "INVALID_WEBHOOK_SIGNATURE",
        message: sigCheck.reason ?? "Webhook signature validation failed",
      });
    }

    const event = adapter.parseWebhookEvent(parsedBody, headers);
    if (!event.externalEventId) {
      throw new BadRequestException({
        code: "MISSING_WEBHOOK_EVENT_ID",
        message: "Webhook payload missing deterministic external event identifier",
      });
    }

    const payloadSha256 = createHash("sha256").update(rawBody).digest("hex");

    const webhookOutcome = await this.dbService.withTransaction(
      async (tx, rawClient) => {
        const inserted = await tx
          .insert(webhookEvents)
          .values({
            provider,
            externalEventId: event.externalEventId,
            eventType: event.eventType,
            signatureVerified: true,
            processingStatus: "received",
            payloadSha256,
            payloadJson: parsedBody,
          })
          .onConflictDoNothing({
            target: [webhookEvents.provider, webhookEvents.externalEventId],
          })
          .returning();

        if (inserted.length === 0) {
          return {
            response: {
              received: true,
              duplicate: true,
              externalEventId: event.externalEventId,
              status: "ignored_duplicate",
            },
            emailIds: [] as Array<string | null>,
            pendingAutoRefund: null as Awaited<
              ReturnType<RefundsService["prepareAutoRecoveryRefundTx"]>
            > | null,
          };
        }

        const webhookRow = inserted[0]!;
        const now = new Date();

        try {
          return await this.applyWebhookEventTx(
            tx,
            rawClient,
            provider,
            event,
            webhookRow.id,
          );
        } catch (err) {
          await tx
            .update(webhookEvents)
            .set({
              processingStatus: "failed",
              errorMessage: err instanceof Error ? err.message : String(err),
              processedAt: now,
            })
            .where(eq(webhookEvents.id, webhookRow.id));
          throw err;
        }
      },
    );

    const outboxIds = [...webhookOutcome.emailIds];
    if (webhookOutcome.pendingAutoRefund) {
      const refOutcome =
        await this.refundsService.executeAndFinalizeAutoRecoveryRefund(
          webhookOutcome.pendingAutoRefund,
        );
      outboxIds.push(refOutcome.emailId);
    }

    await this.notificationsService.dispatchOutboxAfterCommit(outboxIds);
    return webhookOutcome.response;
  }

  /**
   * Safely replays a previously stored failed gateway webhook event through the exact same
   * idempotent handler (strictly MFA aal2 + payments:approve gated).
   */
  async retryAdminWebhookEvent(
    actor: AuthenticatedActorDto,
    webhookId: string,
  ): Promise<WebhookEventDto> {
    let outcome: {
      dto: WebhookEventDto;
      emailIds: Array<string | null>;
      pendingAutoRefund: Awaited<
        ReturnType<RefundsService["prepareAutoRecoveryRefundTx"]>
      > | null;
    };

    try {
      outcome = await this.dbService.withTransaction(async (tx, rawClient) => {
        const [webhookRow] = await tx
          .select()
          .from(webhookEvents)
          .where(eq(webhookEvents.id, webhookId))
          .for("update")
          .limit(1);

        if (!webhookRow) {
          throw new NotFoundException({
            code: "WEBHOOK_EVENT_NOT_FOUND",
            message: "Webhook event not found",
          });
        }

        if (
          webhookRow.provider === "cod" ||
          webhookRow.provider === "resend"
        ) {
          throw new BadRequestException({
            code: "WEBHOOK_RETRY_UNSUPPORTED",
            message: `Webhook retry is not supported for provider '${webhookRow.provider}'`,
          });
        }

        if (webhookRow.processingStatus !== "failed") {
          throw new ConflictException({
            code: "WEBHOOK_NOT_RETRYABLE",
            message: `Only failed webhook events can be retried (current status: '${webhookRow.processingStatus}')`,
          });
        }

        const provider = webhookRow.provider;
        const adapter = this.gatewayRegistry.getAdapter(provider);
        const parsed = adapter.parseWebhookEvent(webhookRow.payloadJson);
        const event: ParsedWebhookEvent = {
          ...parsed,
          externalEventId: webhookRow.externalEventId,
        };

        const replayRes = await this.applyWebhookEventTx(
          tx,
          rawClient,
          provider,
          event,
          webhookRow.id,
        );

        const [updated] = await tx
          .select()
          .from(webhookEvents)
          .where(eq(webhookEvents.id, webhookRow.id))
          .limit(1);

        await this.auditService.record(
          {
            actor,
            action: "payment.webhook_retry",
            entityType: "webhook_event",
            entityId: webhookRow.id,
            summary: `Retried webhook ${webhookRow.provider}/${webhookRow.externalEventId} -> ${updated!.processingStatus}`,
            changesJson: {
              eventType: webhookRow.eventType,
              previousStatus: webhookRow.processingStatus,
              nextStatus: updated!.processingStatus,
              errorMessage: updated!.errorMessage,
            },
          },
          tx,
        );

        return {
          dto: {
            id: updated!.id,
            provider: updated!.provider,
            externalEventId: updated!.externalEventId,
            eventType: updated!.eventType,
            signatureVerified: updated!.signatureVerified,
            processingStatus: updated!.processingStatus,
            orderId: updated!.orderId,
            paymentTransactionId: updated!.paymentTransactionId,
            errorMessage: updated!.errorMessage,
            receivedAt: updated!.receivedAt.toISOString(),
            processedAt: updated!.processedAt
              ? updated!.processedAt.toISOString()
              : null,
          },
          emailIds: replayRes.emailIds,
          pendingAutoRefund: replayRes.pendingAutoRefund,
        };
      });
    } catch (err) {
      if (
        !(err instanceof NotFoundException) &&
        !(err instanceof BadRequestException) &&
        !(err instanceof ConflictException)
      ) {
        await this.dbService.db
          .update(webhookEvents)
          .set({
            errorMessage: err instanceof Error ? err.message : String(err),
            processedAt: new Date(),
          })
          .where(eq(webhookEvents.id, webhookId));
      }
      throw err;
    }

    const outboxIds = [...outcome.emailIds];
    if (outcome.pendingAutoRefund) {
      const refOutcome =
        await this.refundsService.executeAndFinalizeAutoRecoveryRefund(
          outcome.pendingAutoRefund,
        );
      outboxIds.push(refOutcome.emailId);
    }

    await this.notificationsService.dispatchOutboxAfterCommit(outboxIds);
    return outcome.dto;
  }

  private async applyWebhookEventTx(
    tx: DrizzleDb,
    rawClient: PoolClient,
    provider: PaymentGatewayProvider,
    event: ParsedWebhookEvent,
    webhookRowId: string,
  ): Promise<{
    response: Record<string, unknown>;
    emailIds: Array<string | null>;
    pendingAutoRefund: Awaited<
      ReturnType<RefundsService["prepareAutoRecoveryRefundTx"]>
    > | null;
  }> {
    const now = new Date();

    if (
      event.eventType === "payment.captured" ||
      event.eventType === "payment.failed"
    ) {
      const matchedTxn = await this.locateTransactionForWebhookTx(
        tx,
        provider,
        event.gatewayOrderId,
        event.gatewayPaymentId,
      );

      if (!matchedTxn) {
        await tx
          .update(webhookEvents)
          .set({
            processingStatus: "failed",
            errorMessage: `No matching payment transaction for gatewayOrderId=${event.gatewayOrderId ?? "null"}`,
            processedAt: now,
          })
          .where(eq(webhookEvents.id, webhookRowId));

        return {
          response: {
            received: true,
            duplicate: false,
            externalEventId: event.externalEventId,
            status: "failed",
          },
          emailIds: [],
          pendingAutoRefund: null,
        };
      }

      if (
        event.amountPaise !== null &&
        event.amountPaise !== matchedTxn.amountPaise
      ) {
        await tx
          .update(webhookEvents)
          .set({
            processingStatus: "failed",
            orderId: matchedTxn.orderId,
            paymentTransactionId: matchedTxn.id,
            errorMessage: `Amount mismatch: webhook=${event.amountPaise} expected=${matchedTxn.amountPaise}`,
            processedAt: now,
          })
          .where(eq(webhookEvents.id, webhookRowId));

        return {
          response: {
            received: true,
            duplicate: false,
            externalEventId: event.externalEventId,
            status: "failed",
          },
          emailIds: [],
          pendingAutoRefund: null,
        };
      }

      if (
        event.currencyCode &&
        event.currencyCode.trim().toUpperCase() !==
          matchedTxn.currencyCode.trim().toUpperCase()
      ) {
        await tx
          .update(webhookEvents)
          .set({
            processingStatus: "failed",
            orderId: matchedTxn.orderId,
            paymentTransactionId: matchedTxn.id,
            errorMessage: `Currency mismatch: webhook=${event.currencyCode.trim().toUpperCase()} expected=${matchedTxn.currencyCode.trim().toUpperCase()}`,
            processedAt: now,
          })
          .where(eq(webhookEvents.id, webhookRowId));

        return {
          response: {
            received: true,
            duplicate: false,
            externalEventId: event.externalEventId,
            status: "failed",
          },
          emailIds: [],
          pendingAutoRefund: null,
        };
      }

      if (event.eventType === "payment.captured") {
        const cap = await this.handlePaymentCapturedTx(tx, rawClient, {
          orderId: matchedTxn.orderId,
          txnId: matchedTxn.id,
          gatewayPaymentId:
            event.gatewayPaymentId ??
            matchedTxn.gatewayPaymentId ??
            `wh_${event.externalEventId}`,
          gatewaySignature: null,
          maskedInstrument: event.maskedInstrument ?? "Online Payment",
          rawResponse: {
            source: "webhook",
            provider,
            eventId: event.externalEventId,
            eventType: event.eventType,
            gatewayOrderId: event.gatewayOrderId,
            gatewayPaymentId: event.gatewayPaymentId,
            amountPaise: event.amountPaise,
            currencyCode: event.currencyCode,
            maskedInstrument: event.maskedInstrument,
          },
          actorLabel: `webhook:${provider}`,
        });

        await tx
          .update(webhookEvents)
          .set({
            processingStatus: "processed",
            orderId: cap.order.id,
            paymentTransactionId: cap.txn.id,
            errorMessage: cap.autoRefund
              ? `Auto-refund ${cap.autoRefund.refundRef}: ${cap.message}`
              : null,
            processedAt: now,
          })
          .where(eq(webhookEvents.id, webhookRowId));

        return {
          response: {
            received: true,
            duplicate: false,
            externalEventId: event.externalEventId,
            status: "processed",
            autoRefundTriggered: Boolean(cap.autoRefund),
          },
          emailIds: cap.emailIds,
          pendingAutoRefund: cap.pendingAutoRefund,
        };
      } else {
        const failRes = await this.handlePaymentFailedTx(tx, rawClient, {
          orderId: matchedTxn.orderId,
          txnId: matchedTxn.id,
          gatewayPaymentId: event.gatewayPaymentId,
          failureCode: event.failureCode ?? "GATEWAY_PAYMENT_FAILED",
          failureReason:
            event.failureReason ?? "Gateway webhook reported payment failure",
          actorLabel: `webhook:${provider}`,
        });

        await tx
          .update(webhookEvents)
          .set({
            processingStatus: "processed",
            orderId: failRes.order.id,
            paymentTransactionId: failRes.txn.id,
            errorMessage: failRes.ignored ? failRes.message : null,
            processedAt: now,
          })
          .where(eq(webhookEvents.id, webhookRowId));

        return {
          response: {
            received: true,
            duplicate: false,
            externalEventId: event.externalEventId,
            status: "processed",
            ignoredOutOfOrder: failRes.ignored,
          },
          emailIds: [],
          pendingAutoRefund: null,
        };
      }
    }

    if (
      event.eventType === "refund.processed" ||
      event.eventType === "refund.failed"
    ) {
      let refRow: typeof refunds.$inferSelect | undefined;
      if (event.gatewayRefundId) {
        const [byGwId] = await tx
          .select()
          .from(refunds)
          .where(eq(refunds.gatewayRefundId, event.gatewayRefundId))
          .for("update")
          .limit(1);
        refRow = byGwId;
      }
      if (!refRow && event.refundRef) {
        const [byRef] = await tx
          .select()
          .from(refunds)
          .where(eq(refunds.refundRef, event.refundRef))
          .for("update")
          .limit(1);
        refRow = byRef;
      }

      if (refRow) {
        const prevStatus = refRow.status;
        const nextRefundStatus =
          event.eventType === "refund.processed" ? "succeeded" : "failed";

        const [refTxn] = await tx
          .select({ status: paymentTransactions.status })
          .from(paymentTransactions)
          .where(eq(paymentTransactions.id, refRow.paymentTransactionId))
          .limit(1);
        const isDuplicateCaptureRefund =
          refRow.isAutoRecovery &&
          refTxn?.status !== "captured" &&
          refTxn?.status !== "authorized";

        let refundEmailId: string | null = null;
        const backfillGatewayRefundId =
          !refRow.gatewayRefundId && event.gatewayRefundId
            ? event.gatewayRefundId
            : refRow.gatewayRefundId;

        if (prevStatus !== nextRefundStatus) {
          await tx
            .update(refunds)
            .set({
              gatewayRefundId: backfillGatewayRefundId,
              status: nextRefundStatus,
              processedAt: nextRefundStatus === "succeeded" ? now : null,
              failureReason:
                nextRefundStatus === "failed"
                  ? event.failureReason ?? "Gateway refund failed"
                  : null,
              updatedAt: now,
            })
            .where(eq(refunds.id, refRow.id));

          const [ord] = await tx
            .select()
            .from(orders)
            .where(eq(orders.id, refRow.orderId))
            .for("update")
            .limit(1);

          if (nextRefundStatus === "succeeded") {
            if (ord) {
              if (!isDuplicateCaptureRefund) {
                const shouldIncrement =
                  prevStatus === "initiated" ||
                  (refRow.isAutoRecovery && prevStatus === "processing");
                if (shouldIncrement) {
                  const nextRefunded = Math.min(
                    ord.totalPayablePaise,
                    ord.refundedPaise + refRow.amountPaise,
                  );
                  const nextPaySt: PaymentStatus =
                    nextRefunded >= ord.totalPayablePaise
                      ? "refunded"
                      : "partially_refunded";
                  await tx
                    .update(orders)
                    .set({
                      refundedPaise: nextRefunded,
                      paymentStatus: nextPaySt,
                      ...(nextPaySt === "refunded" &&
                      ord.refundPendingAfterCancel
                        ? {
                            refundPendingAfterCancel: false,
                            refundPendingReason: null,
                          }
                        : {}),
                      updatedAt: now,
                    })
                    .where(eq(orders.id, ord.id));

                  await recomputeCustomerStatsTx(tx, ord.customerId);
                }

                if (refRow.returnRequestId) {
                  const [ret] = await tx
                    .select()
                    .from(returnRequests)
                    .where(eq(returnRequests.id, refRow.returnRequestId))
                    .for("update")
                    .limit(1);
                  if (ret) {
                    const needsUpdate =
                      ret.stage !== "closed" ||
                      ret.terminalOutcome !== "refunded" ||
                      ret.refundId !== refRow.id;
                    if (needsUpdate) {
                      await tx
                        .update(returnRequests)
                        .set({
                          refundId: refRow.id,
                          refundAmountPaise: refRow.amountPaise,
                          stage: "closed",
                          terminalOutcome: "refunded",
                          updatedAt: now,
                        })
                        .where(eq(returnRequests.id, ret.id));

                      await tx.insert(returnHistory).values({
                        returnRequestId: ret.id,
                        fromStage: ret.stage,
                        toStage: "closed",
                        actorType: "system",
                        actorLabel: `webhook:${provider}`,
                        customerNote: `Refund ${refRow.refundRef} completed`,
                      });
                    }
                  }
                }
              }

              const orderCurrency = ord.currencyCode.trim().toUpperCase();
              const orderMinorUnit = ord.currencyMinorUnit ?? 2;
              const orderLocale = await this.refundsService.resolveOrderLocaleTx(
                tx,
                ord.marketCode,
                orderCurrency,
              );

              refundEmailId =
                await this.notificationsService.recordEmailEventTx(tx, {
                  idempotencyKey: `refund:${refRow.id}:succeeded`,
                  templateKey: "refund_completed",
                  category: "transactional",
                  recipientEmail: ord.customerEmail,
                  recipientName: ord.customerName,
                  customerId: ord.customerId,
                  orderId: ord.id,
                  returnRequestId: refRow.returnRequestId ?? null,
                  variables: {
                    customerName: ord.customerName,
                    orderNumber: ord.orderNumber,
                    refundRef: refRow.refundRef,
                    amountPaise: refRow.amountPaise,
                    currencyCode: orderCurrency,
                    currencyMinorUnit: orderMinorUnit,
                    locale: orderLocale,
                  },
                });
            }
          } else if (nextRefundStatus === "failed") {
            if (ord) {
              if (isDuplicateCaptureRefund) {
                await tx.insert(orderStatusHistory).values({
                  orderId: ord.id,
                  fromOrderStatus: ord.orderStatus,
                  toOrderStatus: ord.orderStatus,
                  fromPaymentStatus: ord.paymentStatus,
                  toPaymentStatus: ord.paymentStatus,
                  label: `Duplicate-capture auto-refund ${refRow.refundRef} failed`,
                  note:
                    event.failureReason ??
                    "Manual gateway refund recovery required",
                  actorType: "system",
                  actorLabel: `webhook:${provider}`,
                });
              } else if (prevStatus === "processing" && refRow.isAutoRecovery) {
                // Late-capture auto-recovery in 'processing' never incremented orders.refundedPaise
                if (ord.orderStatus === "cancelled") {
                  await tx
                    .update(orders)
                    .set({
                      refundPendingAfterCancel: true,
                      refundPendingReason: `Auto-recovery refund ${refRow.refundRef} failed: ${event.failureReason ?? "gateway failure"}`,
                      updatedAt: now,
                    })
                    .where(eq(orders.id, ord.id));
                }
              } else if (
                prevStatus === "processing" ||
                prevStatus === "succeeded"
              ) {
                // Atomically reverse refundedPaise if this refund had previously incremented it.
                const decremented = Math.max(
                  0,
                  ord.refundedPaise - refRow.amountPaise,
                );
                const nextPaySt: PaymentStatus =
                  decremented === 0
                    ? "successful"
                    : decremented >= ord.totalPayablePaise
                      ? "refunded"
                      : "partially_refunded";
                await tx
                  .update(orders)
                  .set({
                    refundedPaise: sql`GREATEST(0, ${orders.refundedPaise} - ${refRow.amountPaise})`,
                    paymentStatus: nextPaySt,
                    ...(ord.orderStatus === "cancelled"
                      ? {
                          refundPendingAfterCancel: true,
                          refundPendingReason: `Refund ${refRow.refundRef} failed: ${event.failureReason ?? "gateway failure"}`,
                        }
                      : {}),
                    updatedAt: now,
                  })
                  .where(eq(orders.id, ord.id));

                await recomputeCustomerStatsTx(tx, ord.customerId);
              }
            }

            if (refRow.returnRequestId) {
              const [ret] = await tx
                .select()
                .from(returnRequests)
                .where(eq(returnRequests.id, refRow.returnRequestId))
                .for("update")
                .limit(1);
              if (
                ret &&
                (ret.refundId === refRow.id || ret.refundId === null)
              ) {
                await tx
                  .update(returnRequests)
                  .set({
                    refundId: null,
                    stage: "refund_pending",
                    terminalOutcome: "pending",
                    updatedAt: now,
                  })
                  .where(eq(returnRequests.id, ret.id));

                await tx.insert(returnHistory).values({
                  returnRequestId: ret.id,
                  fromStage: ret.stage,
                  toStage: "refund_pending",
                  actorType: "system",
                  actorLabel: `webhook:${provider}`,
                  customerNote: null,
                  internalNote: `Refund ${refRow.refundRef} failed on gateway (${event.failureReason ?? "unknown"}) — unlinked for retry`,
                });
              }
            }
          }
        } else if (backfillGatewayRefundId !== refRow.gatewayRefundId) {
          await tx
            .update(refunds)
            .set({ gatewayRefundId: backfillGatewayRefundId, updatedAt: now })
            .where(eq(refunds.id, refRow.id));
        }

        await tx
          .update(webhookEvents)
          .set({
            processingStatus: "processed",
            orderId: refRow.orderId,
            paymentTransactionId: refRow.paymentTransactionId,
            errorMessage: null,
            processedAt: now,
          })
          .where(eq(webhookEvents.id, webhookRowId));

        return {
          response: {
            received: true,
            duplicate: false,
            externalEventId: event.externalEventId,
            status: "processed",
          },
          emailIds: [refundEmailId],
          pendingAutoRefund: null,
        };
      }
    }

    await tx
      .update(webhookEvents)
      .set({
        processingStatus: "processed",
        errorMessage: `No action handler for event type '${event.eventType}'`,
        processedAt: now,
      })
      .where(eq(webhookEvents.id, webhookRowId));

    return {
      response: {
        received: true,
        duplicate: false,
        externalEventId: event.externalEventId,
        status: "processed",
      },
      emailIds: [],
      pendingAutoRefund: null,
    };
  }

  private async locateTransactionForWebhookTx(
    tx: DrizzleDb,
    provider: PaymentGatewayProvider,
    gatewayOrderId: string | null,
    gatewayPaymentId: string | null,
  ) {
    if (gatewayPaymentId) {
      const [byPay] = await tx
        .select()
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.provider, provider),
            eq(paymentTransactions.gatewayPaymentId, gatewayPaymentId),
          ),
        )
        .limit(1);
      if (byPay) return byPay;
    }

    if (gatewayOrderId) {
      const [byOrd] = await tx
        .select()
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.provider, provider),
            eq(paymentTransactions.gatewayOrderId, gatewayOrderId),
          ),
        )
        .orderBy(desc(paymentTransactions.attemptNumber))
        .limit(1);
      if (byOrd) return byOrd;
    }

    return null;
  }

  private async handlePaymentCapturedTx(
    tx: DrizzleDb,
    _rawClient: PoolClient,
    params: {
      orderId: string;
      txnId: string;
      gatewayPaymentId: string;
      gatewaySignature: string | null;
      maskedInstrument: string;
      rawResponse: Record<string, unknown>;
      actorLabel: string;
    },
  ) {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, params.orderId))
      .for("update")
      .limit(1);

    const [txn] = await tx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, params.txnId))
      .for("update")
      .limit(1);

    if (!order || !txn) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Order or payment transaction not found",
      });
    }

    const now = new Date();

    // Idempotent duplicate capture guard vs. distinct second-attempt double capture (R4-01)
    if (
      txn.status === "captured" ||
      order.paymentStatus === "successful" ||
      order.paymentStatus === "refunded" ||
      order.paymentStatus === "partially_refunded"
    ) {
      const [winningTxn] = await tx
        .select()
        .from(paymentTransactions)
        .where(
          and(
            eq(paymentTransactions.orderId, order.id),
            inArray(paymentTransactions.status, ["captured", "authorized"]),
          ),
        )
        .limit(1);

      if (txn.status === "captured" || (winningTxn && winningTxn.id === txn.id)) {
        return {
          alreadyCaptured: true,
          order,
          txn,
          autoRefund: null as typeof refunds.$inferSelect | null,
          pendingAutoRefund: null as Awaited<
            ReturnType<RefundsService["prepareAutoRecoveryRefundTx"]>
          > | null,
          emailIds: [] as Array<string | null>,
          message: "Payment already verified and captured",
        };
      }

      // A different payment transaction captured funds on an already-paid order — prepare automatic full recovery refund (external HTTP runs post-commit).
      const [dupTxn] = await tx
        .update(paymentTransactions)
        .set({
          status: "cancelled",
          gatewayPaymentId: params.gatewayPaymentId,
          ...(params.gatewaySignature
            ? { gatewaySignature: params.gatewaySignature }
            : {}),
          maskedInstrument: params.maskedInstrument,
          rawResponseSanitized: params.rawResponse,
          failureCode: "DUPLICATE_CAPTURE_REFUNDED",
          failureReason:
            "Duplicate capture detected — automatic full refund initiated",
          completedAt: txn.completedAt ?? now,
          updatedAt: now,
        })
        .where(eq(paymentTransactions.id, txn.id))
        .returning();

      const preparedDupRefund =
        await this.refundsService.prepareAutoRecoveryRefundTx(tx, {
          order,
          txn: dupTxn!,
          failureReason: `Duplicate capture on ${dupTxn!.transactionRef} (order already paid via ${winningTxn?.transactionRef ?? "prior capture"})`,
          isDuplicateCapture: true,
        });

      if (txn.failureCode !== "DUPLICATE_CAPTURE_REFUNDED") {
        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromOrderStatus: order.orderStatus,
          toOrderStatus: order.orderStatus,
          fromPaymentStatus: order.paymentStatus,
          toPaymentStatus: order.paymentStatus,
          label: `Duplicate capture detected (${dupTxn!.transactionRef}) — auto-refund ${preparedDupRefund.refund.refundRef}`,
          note: `Extra gatewayPaymentId=${params.gatewayPaymentId}; winning txn=${winningTxn?.transactionRef ?? "unknown"}`,
          actorType: "system",
          actorLabel: params.actorLabel,
        });
      }

      return {
        alreadyCaptured: false,
        order,
        txn: dupTxn!,
        autoRefund: preparedDupRefund.refund,
        pendingAutoRefund: preparedDupRefund,
        emailIds: [] as Array<string | null>,
        message: "Duplicate capture detected — automatic full refund initiated",
      };
    }

    const [updatedTxn] = await tx
      .update(paymentTransactions)
      .set({
        status: "captured",
        gatewayPaymentId: params.gatewayPaymentId,
        ...(params.gatewaySignature
          ? { gatewaySignature: params.gatewaySignature }
          : {}),
        maskedInstrument: params.maskedInstrument,
        rawResponseSanitized: params.rawResponse,
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(paymentTransactions.id, txn.id))
      .returning();

    // If order was cancelled BEFORE late payment capture arrived, never fulfil; prepare auto-refund (external HTTP runs post-commit)
    if (order.orderStatus === "cancelled") {
      const preparedCancelRefund =
        await this.refundsService.prepareAutoRecoveryRefundTx(tx, {
          order,
          txn: updatedTxn!,
          failureReason: "Order was already cancelled prior to late payment capture",
        });
      const [updatedOrder] = await tx
        .update(orders)
        .set({
          paymentStatus: "successful",
          refundPendingAfterCancel: true,
          refundPendingReason: `Late capture auto-refund ${preparedCancelRefund.refund.refundRef} initiated`,
          updatedAt: now,
        })
        .where(eq(orders.id, order.id))
        .returning();

      await recomputeCustomerStatsTx(tx, order.customerId);

      await tx.insert(orderStatusHistory).values({
        orderId: order.id,
        fromOrderStatus: order.orderStatus,
        toOrderStatus: order.orderStatus,
        fromPaymentStatus: order.paymentStatus,
        toPaymentStatus: "successful",
        label: `Late capture on cancelled order — auto-refund ${preparedCancelRefund.refund.refundRef}`,
        actorType: "system",
        actorLabel: params.actorLabel,
      });

      return {
        alreadyCaptured: false,
        order: updatedOrder!,
        txn: updatedTxn!,
        autoRefund: preparedCancelRefund.refund,
        pendingAutoRefund: preparedCancelRefund,
        emailIds: [] as Array<string | null>,
        message: `Late capture detected on cancelled order; automated refund ${preparedCancelRefund.refund.refundRef} initiated`,
      };
    }

    // Attempt normal reservation consumption
    let consumedCleanly = true;
    let recoveryUsed = false;

    if (order.reservationGroupId) {
      const consumeOutcome = await this.reservationService.consumeGroupInTx(
        tx,
        order.reservationGroupId,
        order.orderNumber,
        params.actorLabel,
      );

      if (consumeOutcome.outcome === "expired_or_released") {
        consumedCleanly = false;
      }
    }

    if (!consumedCleanly) {
      const items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));

      const reallocated =
        await this.reservationService.tryReallocateAfterExpiryInTx(
          tx,
          order.reservationGroupId,
          items.map((it) => ({
            productId: it.productId,
            variantId: it.variantId,
            quantity: it.quantity,
          })),
          order.orderNumber,
        );

      if (!reallocated.allocated) {
        const preparedExpiredRefund =
          await this.refundsService.prepareAutoRecoveryRefundTx(tx, {
            order,
            txn: updatedTxn!,
            failureReason:
              reallocated.failureReason ??
              "Stock sold out after reservation expiration",
          });

        await this.couponsService.releaseRedemptionTx(tx, order.id);

        const [cancelledOrder] = await tx
          .update(orders)
          .set({
            orderStatus: "cancelled",
            paymentStatus: "successful",
            refundPendingAfterCancel: true,
            refundPendingReason: `Late capture auto-refund ${preparedExpiredRefund.refund.refundRef} initiated`,
            cancelledAt: now,
            cancellationReason: `Late payment captured after reservation expiry; stock unavailable (${preparedExpiredRefund.refund.refundRef})`,
            updatedAt: now,
          })
          .where(eq(orders.id, order.id))
          .returning();

        await recomputeCustomerStatsTx(tx, order.customerId);

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromOrderStatus: order.orderStatus,
          toOrderStatus: "cancelled",
          fromPaymentStatus: order.paymentStatus,
          toPaymentStatus: "successful",
          label: `Late capture unfulfillable — auto-refund ${preparedExpiredRefund.refund.refundRef}`,
          note: reallocated.failureReason ?? null,
          actorType: "system",
          actorLabel: params.actorLabel,
        });

        return {
          alreadyCaptured: false,
          order: cancelledOrder!,
          txn: updatedTxn!,
          autoRefund: preparedExpiredRefund.refund,
          pendingAutoRefund: preparedExpiredRefund,
          emailIds: [] as Array<string | null>,
          message: `Payment captured after reservation expiry, stock unavailable — automated refund ${preparedExpiredRefund.refund.refundRef} initiated`,
        };
      }

      recoveryUsed = true;
    }

    const [confirmedOrder] = await tx
      .update(orders)
      .set({
        orderStatus: "confirmed",
        paymentStatus: "successful",
        confirmedAt: now,
        updatedAt: now,
      })
      .where(eq(orders.id, order.id))
      .returning();

    if (recoveryUsed && order.couponId) {
      const [relRedemption] = await tx
        .select()
        .from(couponRedemptions)
        .where(
          and(
            eq(couponRedemptions.orderId, order.id),
            eq(couponRedemptions.couponId, order.couponId),
          ),
        )
        .limit(1);
      if (relRedemption && relRedemption.releasedAt !== null) {
        const reInc = await tx
          .update(coupons)
          .set({
            timesUsed: sql`${coupons.timesUsed} + 1`,
            updatedAt: now,
          })
          .where(
            and(
              eq(coupons.id, order.couponId),
              sql`(${coupons.usageLimit} IS NULL OR ${coupons.timesUsed} < ${coupons.usageLimit})`,
            ),
          )
          .returning({ id: coupons.id });
        if (reInc.length > 0) {
          await tx
            .update(couponRedemptions)
            .set({ releasedAt: null, redeemedAt: now })
            .where(eq(couponRedemptions.id, relRedemption.id));
        }
      }
    }

    await recomputeCustomerStatsTx(tx, order.customerId);

    if (order.cartId) {
      await tx
        .update(carts)
        .set({ status: "converted", updatedAt: now })
        .where(and(eq(carts.id, order.cartId), eq(carts.status, "active")));
    }

    await tx.insert(orderStatusHistory).values({
      orderId: order.id,
      fromOrderStatus: order.orderStatus,
      toOrderStatus: "confirmed",
      fromPaymentStatus: order.paymentStatus,
      toPaymentStatus: "successful",
      label: recoveryUsed
        ? "Late payment confirmed via stock revalidation"
        : "Payment captured & order confirmed",
      note: `${updatedTxn!.transactionRef} (${params.maskedInstrument})`,
      actorType: "system",
      actorLabel: params.actorLabel,
    });

    const payEmailId = await this.notificationsService.recordEmailEventTx(tx, {
      idempotencyKey: `order:payment_success:${confirmedOrder!.id}`,
      templateKey: "payment_successful",
      category: "transactional",
      recipientEmail: confirmedOrder!.customerEmail,
      recipientName: confirmedOrder!.customerName,
      customerId: confirmedOrder!.customerId,
      orderId: confirmedOrder!.id,
      variables: {
        customerName: confirmedOrder!.customerName,
        orderNumber: confirmedOrder!.orderNumber,
        totalPayablePaise: confirmedOrder!.totalPayablePaise,
      },
    });

    return {
      alreadyCaptured: false,
      order: confirmedOrder!,
      txn: updatedTxn!,
      autoRefund: null as typeof refunds.$inferSelect | null,
      pendingAutoRefund: null as Awaited<
        ReturnType<RefundsService["prepareAutoRecoveryRefundTx"]>
      > | null,
      emailIds: [payEmailId] as Array<string | null>,
      message: recoveryUsed
        ? "Late payment verified; remaining stock re-allocated and order confirmed"
        : "Payment verified and order confirmed",
    };
  }

  private async handlePaymentFailedTx(
    tx: DrizzleDb,
    _rawClient: PoolClient,
    params: {
      orderId: string;
      txnId: string;
      gatewayPaymentId: string | null;
      failureCode: string;
      failureReason: string;
      actorLabel: string;
    },
  ) {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, params.orderId))
      .for("update")
      .limit(1);

    const [txn] = await tx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, params.txnId))
      .for("update")
      .limit(1);

    if (!order || !txn) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Order or transaction not found",
      });
    }

    // Out-of-order protection: never downgrade an already captured/refunded order
    if (
      order.paymentStatus === "successful" ||
      order.paymentStatus === "refunded" ||
      order.paymentStatus === "partially_refunded" ||
      txn.status === "captured"
    ) {
      return {
        ignored: true,
        order,
        txn,
        message:
          "Ignored out-of-order failure notification; order already has captured payment",
      };
    }

    const now = new Date();
    const [updatedTxn] = await tx
      .update(paymentTransactions)
      .set({
        status: "failed",
        ...(params.gatewayPaymentId
          ? { gatewayPaymentId: params.gatewayPaymentId }
          : {}),
        failureCode: params.failureCode,
        failureReason: params.failureReason,
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(paymentTransactions.id, txn.id))
      .returning();

    const [updatedOrder] = await tx
      .update(orders)
      .set({
        paymentStatus: "failed",
        updatedAt: now,
      })
      .where(eq(orders.id, order.id))
      .returning();

    await tx.insert(orderStatusHistory).values({
      orderId: order.id,
      fromOrderStatus: order.orderStatus,
      toOrderStatus: order.orderStatus,
      fromPaymentStatus: order.paymentStatus,
      toPaymentStatus: "failed",
      label: `Payment attempt #${txn.attemptNumber} failed`,
      note: params.failureReason,
      actorType: "system",
      actorLabel: params.actorLabel,
    });

    return {
      ignored: false,
      order: updatedOrder!,
      txn: updatedTxn!,
      message: params.failureReason,
    };
  }

  async listAdminPayments(query: AdminPaymentsQueryInput) {
    const conditions = [];
    if (query.status) {
      conditions.push(eq(paymentTransactions.status, query.status));
    }
    if (query.provider) {
      conditions.push(eq(paymentTransactions.provider, query.provider));
    }
    if (query.q) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(
          ilike(paymentTransactions.transactionRef, pattern),
          ilike(paymentTransactions.gatewayOrderId, pattern),
          ilike(paymentTransactions.gatewayPaymentId, pattern),
          ilike(orders.orderNumber, pattern),
          ilike(orders.customerName, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [rows, totalRows] = await Promise.all([
      this.dbService.db
        .select({
          txn: paymentTransactions,
          orderNumber: orders.orderNumber,
          customerName: orders.customerName,
          currencyMinorUnit: orders.currencyMinorUnit,
        })
        .from(paymentTransactions)
        .innerJoin(orders, eq(paymentTransactions.orderId, orders.id))
        .where(whereClause)
        .orderBy(desc(paymentTransactions.createdAt))
        .limit(query.limit)
        .offset(offset),
      this.dbService.db
        .select({ count: sql<number>`count(*)::int` })
        .from(paymentTransactions)
        .innerJoin(orders, eq(paymentTransactions.orderId, orders.id))
        .where(whereClause),
    ]);

    const txnIds = rows.map((r) => r.txn.id);
    const [refundRows, webhookRows] =
      txnIds.length > 0
        ? await Promise.all([
            this.dbService.db
              .select()
              .from(refunds)
              .where(inArray(refunds.paymentTransactionId, txnIds))
              .orderBy(desc(refunds.createdAt)),
            this.dbService.db
              .select()
              .from(webhookEvents)
              .where(inArray(webhookEvents.paymentTransactionId, txnIds))
              .orderBy(desc(webhookEvents.receivedAt)),
          ])
        : [[], []];

    const refundsByTxn = new Map<string, RefundDto[]>();
    for (const r of refundRows) {
      const list = refundsByTxn.get(r.paymentTransactionId) ?? [];
      list.push(mapRefundToDto(r));
      refundsByTxn.set(r.paymentTransactionId, list);
    }

    const webhooksByTxn = new Map<string, WebhookEventDto[]>();
    for (const w of webhookRows) {
      if (!w.paymentTransactionId) continue;
      const list = webhooksByTxn.get(w.paymentTransactionId) ?? [];
      list.push({
        id: w.id,
        provider: w.provider,
        externalEventId: w.externalEventId,
        eventType: w.eventType,
        signatureVerified: w.signatureVerified,
        processingStatus: w.processingStatus,
        orderId: w.orderId,
        paymentTransactionId: w.paymentTransactionId,
        errorMessage: w.errorMessage,
        receivedAt: w.receivedAt.toISOString(),
        processedAt: w.processedAt ? w.processedAt.toISOString() : null,
      });
      webhooksByTxn.set(w.paymentTransactionId, list);
    }

    const data: PaymentTransactionDto[] = rows.map(
      ({ txn, orderNumber, customerName, currencyMinorUnit }) => ({
        id: txn.id,
        transactionRef: txn.transactionRef,
        orderId: txn.orderId,
        orderNumber,
        customerName,
        attemptNumber: txn.attemptNumber,
        provider: txn.provider,
        method: txn.method,
        amountPaise: txn.amountPaise,
        currencyCode: txn.currencyCode.trim(),
        currencyMinorUnit,
        gatewayOrderId: txn.gatewayOrderId,
        gatewayPaymentId: txn.gatewayPaymentId,
        maskedInstrument: txn.maskedInstrument,
        status: txn.status,
        failureCode: txn.failureCode,
        failureReason: txn.failureReason,
        initiatedAt: txn.initiatedAt.toISOString(),
        completedAt: txn.completedAt ? txn.completedAt.toISOString() : null,
        createdAt: txn.createdAt.toISOString(),
        refunds: refundsByTxn.get(txn.id) ?? [],
        webhookEvents: webhooksByTxn.get(txn.id) ?? [],
      }),
    );

    const total = totalRows[0]?.count ?? 0;
    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async listAdminWebhookEvents(limit = 50): Promise<WebhookEventDto[]> {
    const safeLimit = Math.min(Math.max(limit, 1), 200);
    const rows = await this.dbService.db
      .select()
      .from(webhookEvents)
      .orderBy(desc(webhookEvents.receivedAt))
      .limit(safeLimit);

    return rows.map((w) => ({
      id: w.id,
      provider: w.provider,
      externalEventId: w.externalEventId,
      eventType: w.eventType,
      signatureVerified: w.signatureVerified,
      processingStatus: w.processingStatus,
      orderId: w.orderId,
      paymentTransactionId: w.paymentTransactionId,
      errorMessage: w.errorMessage,
      receivedAt: w.receivedAt.toISOString(),
      processedAt: w.processedAt ? w.processedAt.toISOString() : null,
    }));
  }
}
