import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  AdminCancelOrderInput,
  AdminOrderNoteInput,
  AdminOrdersQueryInput,
  AdminOrderTransitionInput,
  AdminRtoCloseoutInput,
  AuthenticatedActorDto,
  CustomerCancelOrderInput,
  FulfilmentStatus,
  OrderAdminDto,
  OrderInvoiceDto,
  OrderItemSnapshotDto,
  OrderNoteDto,
  OrderPublicDto,
  OrderStatus,
  OrderStatusHistoryDto,
  ShippingStatus,
} from "@thol/contracts";
import { createHash, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  customers,
  inventoryMovements,
  orderAddresses,
  orderItemCustomizations,
  orderItems,
  orderNotes,
  orders,
  orderStatusHistory,
  stockReservations,
  storeSettings,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { CouponsService } from "../coupons/coupons.service";
import { InventoryReservationService } from "../inventory/inventory-reservation.service";
import { NotificationsService } from "../notifications/notifications.service";
import { ShipmentsService } from "../shipments/shipments.service";

/**
 * Recomputes customer order count, net INR spend, multi-currency net spend, and lastOrderAt
 * inside the caller's database transaction so cancellations, captures, and refunds never drift.
 */
export async function recomputeCustomerStatsTx(
  tx: DrizzleDb,
  customerId: string | null | undefined,
): Promise<void> {
  if (!customerId) return;
  await tx
    .update(customers)
    .set({
      totalOrdersCount: sql`(SELECT COUNT(*)::int FROM orders WHERE customer_id = ${customerId} AND order_status <> 'cancelled')`,
      lifetimeSpendPaise: sql`COALESCE((SELECT SUM(GREATEST(0, total_payable_paise - refunded_paise))::bigint FROM orders WHERE customer_id = ${customerId} AND TRIM(currency_code) = 'INR' AND order_status <> 'cancelled' AND (order_status IN ('confirmed', 'processing', 'completed') OR payment_status IN ('successful', 'partially_refunded', 'refunded'))), 0)`,
      lifetimeSpendByCurrency: sql`COALESCE((SELECT jsonb_object_agg(curr, total_spend) FROM (SELECT TRIM(currency_code) AS curr, SUM(GREATEST(0, total_payable_paise - refunded_paise))::bigint AS total_spend FROM orders WHERE customer_id = ${customerId} AND order_status <> 'cancelled' AND (order_status IN ('confirmed', 'processing', 'completed') OR payment_status IN ('successful', 'partially_refunded', 'refunded')) GROUP BY TRIM(currency_code)) s), '{}'::jsonb)`,
      lastOrderAt: sql`(SELECT MAX(placed_at) FROM orders WHERE customer_id = ${customerId} AND order_status <> 'cancelled')`,
      updatedAt: new Date(),
    })
    .where(eq(customers.id, customerId));
}

const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

const FULFILMENT_TRANSITIONS: Record<FulfilmentStatus, readonly FulfilmentStatus[]> = {
  unfulfilled: ["processing"],
  processing: ["packed"],
  packed: ["fulfilled"],
  fulfilled: [],
};

const SHIPPING_TRANSITIONS: Record<ShippingStatus, readonly ShippingStatus[]> = {
  not_shipped: ["ready_for_pickup"],
  ready_for_pickup: ["in_transit", "delivery_failed"],
  in_transit: ["out_for_delivery", "delivery_failed", "returned_to_origin"],
  out_for_delivery: ["delivered", "delivery_failed", "returned_to_origin"],
  delivery_failed: ["in_transit", "out_for_delivery", "returned_to_origin"],
  delivered: [],
  returned_to_origin: [],
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class OrdersService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly reservationService: InventoryReservationService,
    private readonly couponsService: CouponsService,
    private readonly shipmentsService: ShipmentsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async hydrateOrders(
    orderRows: Array<typeof orders.$inferSelect>,
    options: { includeAdminNotes: boolean; db?: DrizzleDb } = {
      includeAdminNotes: false,
    },
  ): Promise<OrderAdminDto[]> {
    if (orderRows.length === 0) return [];
    const db = options.db ?? this.dbService.db;
    const orderIds = orderRows.map((o) => o.id);

    const addrRows = await db
      .select()
      .from(orderAddresses)
      .where(inArray(orderAddresses.orderId, orderIds));
    const itemRows = await db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds))
      .orderBy(asc(orderItems.createdAt));
    const histRows = await db
      .select()
      .from(orderStatusHistory)
      .where(inArray(orderStatusHistory.orderId, orderIds))
      .orderBy(asc(orderStatusHistory.createdAt));
    const adminShipmentsMap = await this.shipmentsService.getAdminShipmentsByOrderIds(
      orderIds,
      db,
    );
    const noteRows = options.includeAdminNotes
      ? await db
          .select()
          .from(orderNotes)
          .where(inArray(orderNotes.orderId, orderIds))
          .orderBy(desc(orderNotes.createdAt))
      : [];

    const itemIds = itemRows.map((i) => i.id);
    const customRows =
      itemIds.length > 0
        ? await db
            .select()
            .from(orderItemCustomizations)
            .where(inArray(orderItemCustomizations.orderItemId, itemIds))
        : [];

    const customByItemId = new Map(customRows.map((c) => [c.orderItemId, c]));
    const addrByOrderId = new Map(addrRows.map((a) => [a.orderId, a]));

    const itemsByOrderId = new Map<string, OrderItemSnapshotDto[]>();
    for (const item of itemRows) {
      const cust = customByItemId.get(item.id);
      const list = itemsByOrderId.get(item.orderId) ?? [];
      list.push({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        productName: item.productName,
        productSlug: item.productSlug,
        productImageUrl: item.productImageUrl,
        sku: item.sku,
        selectedSize: item.selectedSize,
        selectedColour: item.selectedColour,
        selectedFabric: item.selectedFabric,
        isCustomTailoring: item.isCustomTailoring,
        customMeasurements: item.customMeasurements,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
        lineSubtotalPaise: item.lineSubtotalPaise,
        discountAllocationPaise: item.discountAllocationPaise,
        taxableAmountPaise: item.taxableAmountPaise,
        taxClassCode: item.taxClassCode,
        hsnCode: item.hsnCode,
        gstRateBps: item.gstRateBps,
        taxPricingMode: item.taxPricingMode,
        taxAmountPaise: item.taxAmountPaise,
        lineTotalPaise: item.lineTotalPaise,
        returnEligibleSnapshot: item.returnEligibleSnapshot,
        codEligibleSnapshot: item.codEligibleSnapshot,
        cancellationAllowedSnapshot: item.cancellationAllowedSnapshot,
        customization: cust
          ? {
              id: cust.id,
              mode: cust.mode,
              measurementsJson: cust.measurementsJson,
              specialInstructions: cust.specialInstructions,
              surchargePaise: cust.surchargePaise,
              leadDays: cust.leadDays,
              returnEligibleSnapshot: cust.returnEligibleSnapshot,
              cancellationAllowedSnapshot: cust.cancellationAllowedSnapshot,
              codEligibleSnapshot: cust.codEligibleSnapshot,
            }
          : null,
      });
      itemsByOrderId.set(item.orderId, list);
    }

    const histByOrderId = new Map<string, OrderStatusHistoryDto[]>();
    for (const h of histRows) {
      const list = histByOrderId.get(h.orderId) ?? [];
      list.push({
        id: h.id,
        fromOrderStatus: h.fromOrderStatus,
        toOrderStatus: h.toOrderStatus,
        fromPaymentStatus: h.fromPaymentStatus,
        toPaymentStatus: h.toPaymentStatus,
        fromFulfilmentStatus: h.fromFulfilmentStatus,
        toFulfilmentStatus: h.toFulfilmentStatus,
        fromShippingStatus: h.fromShippingStatus,
        toShippingStatus: h.toShippingStatus,
        label: h.label,
        note: h.note,
        actorType: h.actorType,
        actorLabel: h.actorLabel,
        createdAt: h.createdAt.toISOString(),
      });
      histByOrderId.set(h.orderId, list);
    }

    const notesByOrderId = new Map<string, OrderNoteDto[]>();
    for (const n of noteRows) {
      const list = notesByOrderId.get(n.orderId) ?? [];
      list.push({
        id: n.id,
        note: n.note,
        authorStaffId: n.authorStaffId,
        authorName: n.authorName,
        isInternal: n.isInternal,
        createdAt: n.createdAt.toISOString(),
      });
      notesByOrderId.set(n.orderId, list);
    }

    return orderRows.map((o) => {
      const items = itemsByOrderId.get(o.id) ?? [];
      const addr = addrByOrderId.get(o.id) ?? null;
      const canCancel =
        (o.orderStatus === "pending" || o.orderStatus === "confirmed") &&
        o.fulfilmentStatus === "unfulfilled" &&
        o.shippingStatus === "not_shipped" &&
        items.every((it) => it.cancellationAllowedSnapshot);
      const canRetryPayment =
        o.paymentMethod !== "cod" &&
        o.orderStatus !== "cancelled" &&
        o.orderStatus !== "completed" &&
        o.paymentStatus !== "successful" &&
        o.paymentStatus !== "refunded" &&
        o.paymentStatus !== "partially_refunded";

      return {
        id: o.id,
        orderNumber: o.orderNumber,
        customerId: o.customerId,
        quoteId: o.quoteId,
        reservationGroupId: o.reservationGroupId,
        customerName: o.customerName,
        customerEmail: o.customerEmail,
        customerPhone: o.customerPhone,
        shippingMethod: o.shippingMethod,
        paymentMethod: o.paymentMethod,
        paymentGateway: o.paymentGateway,
        couponCode: o.couponCode,
        subtotalPaise: o.subtotalPaise,
        discountPaise: o.discountPaise,
        taxPaise: o.taxPaise,
        shippingPaise: o.shippingPaise,
        codFeePaise: o.codFeePaise,
        roundingAdjustmentPaise: o.roundingAdjustmentPaise,
        totalPayablePaise: o.totalPayablePaise,
        refundedPaise: o.refundedPaise,
        currencyCode: o.currencyCode.trim(),
        marketCode: o.marketCode.trim(),
        currencyMinorUnit: o.currencyMinorUnit ?? 2,
        dutiesModeSnapshot: o.dutiesModeSnapshot,
        dutiesNoticeSnapshot: o.dutiesNoticeSnapshot,
        shippingSurchargeTotalMinor: o.shippingSurchargeTotalMinor ?? 0,
        returnWindowDaysSnapshot: o.returnWindowDaysSnapshot,
        exchangeEnabledSnapshot: o.exchangeEnabledSnapshot,
        reverseShippingFeeMinorSnapshot: o.reverseShippingFeeMinorSnapshot,
        taxPricingMode: o.taxPricingMode,
        orderStatus: o.orderStatus,
        paymentStatus: o.paymentStatus,
        fulfilmentStatus: o.fulfilmentStatus,
        shippingStatus: o.shippingStatus,
        codCollectionStatus: o.codCollectionStatus,
        courierPartner: o.courierPartner,
        trackingNumber: o.trackingNumber,
        trackingUrl:
          (adminShipmentsMap.get(o.id)?.[0]?.trackingUrl) ?? null,
        dispatchedAt:
          (adminShipmentsMap.get(o.id)?.[0]?.dispatchDate) ?? null,
        estimatedDeliveryDate:
          (adminShipmentsMap.get(o.id)?.[0]?.estimatedDeliveryDate) ?? null,
        shipments: (adminShipmentsMap.get(o.id) ?? []).map((s) =>
          options.includeAdminNotes ? s : this.shipmentsService.toPublicDto(s),
        ) as OrderAdminDto["shipments"],
        customerNotes: o.customerNotes,
        canCancel,
        canRetryPayment,
        placedAt: o.placedAt.toISOString(),
        confirmedAt: o.confirmedAt ? o.confirmedAt.toISOString() : null,
        cancelledAt: o.cancelledAt ? o.cancelledAt.toISOString() : null,
        cancellationReason: o.cancellationReason,
        refundPendingAfterCancel: o.refundPendingAfterCancel,
        refundPendingReason: o.refundPendingReason,
        rtoRestockedAt: o.rtoRestockedAt ? o.rtoRestockedAt.toISOString() : null,
        completedAt: o.completedAt ? o.completedAt.toISOString() : null,
        address: addr
          ? {
              id: addr.id,
              addressType: addr.addressType,
              recipientName: addr.recipientName,
              phone: addr.phone,
              email: addr.email,
              line1: addr.line1,
              line2: addr.line2,
              landmark: addr.landmark,
              city: addr.city,
              state: addr.state,
              pincode: addr.pincode,
              countryCode: (addr.countryCode || "IN").trim(),
              country: addr.country,
            }
          : null,
        items,
        timeline: histByOrderId.get(o.id) ?? [],
        internalNotes: notesByOrderId.get(o.id) ?? [],
      };
    });
  }

  private toPublicDto(adminDto: OrderAdminDto): OrderPublicDto {
    const {
      customerId: _customerId,
      quoteId: _quoteId,
      reservationGroupId: _reservationGroupId,
      internalNotes: _internalNotes,
      shipments: adminShipments,
      ...rest
    } = adminDto;
    return {
      ...rest,
      timeline: rest.timeline.map((entry) =>
        entry.actorType === "staff"
          ? { ...entry, actorLabel: "THOL Team" }
          : entry,
      ),
      ...(adminShipments
        ? {
            shipments: adminShipments.map((s) =>
              this.shipmentsService.toPublicDto(s),
            ),
          }
        : {}),
    };
  }

  async findOwnedOrderRow(
    owner: StoreOwnerContext,
    orderRef: string,
    db: DrizzleDb = this.dbService.db,
  ): Promise<typeof orders.$inferSelect> {
    const refTrimmed = orderRef.trim();
    const refCondition = UUID_REGEX.test(refTrimmed)
      ? or(eq(orders.id, refTrimmed), eq(orders.orderNumber, refTrimmed.toUpperCase()))
      : eq(orders.orderNumber, refTrimmed.toUpperCase());

    const ownerCondition =
      owner.kind === "customer"
        ? eq(orders.customerId, owner.customerId)
        : eq(orders.guestTokenHash, owner.guestTokenHash);

    const [row] = await db
      .select()
      .from(orders)
      .where(and(refCondition, ownerCondition))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "ORDER_NOT_FOUND",
        message: "Order not found for current customer session",
      });
    }

    return row;
  }

  async listCustomerOrders(owner: StoreOwnerContext | null): Promise<{ items: OrderPublicDto[] }> {
    if (!owner) {
      return { items: [] };
    }

    const ownerCondition =
      owner.kind === "customer"
        ? eq(orders.customerId, owner.customerId)
        : eq(orders.guestTokenHash, owner.guestTokenHash);

    const rows = await this.dbService.db
      .select()
      .from(orders)
      .where(ownerCondition)
      .orderBy(desc(orders.placedAt))
      .limit(50);

    const hydrated = await this.hydrateOrders(rows, { includeAdminNotes: false });
    return {
      items: hydrated.map((d) => this.toPublicDto(d)),
    };
  }

  async getCustomerOrderDetail(
    owner: StoreOwnerContext | null,
    orderRef: string,
  ): Promise<OrderPublicDto> {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Authentication or active order session required",
      });
    }

    const row = await this.findOwnedOrderRow(owner, orderRef);
    const hydrated = await this.hydrateOrders([row], { includeAdminNotes: false });
    return this.toPublicDto(hydrated[0]!);
  }

  /**
   * Public tracking lookup: returns full DTO only if caller owns the order OR supplies matching verification email.
   * Rejects unverified lookups without exposing customer PII.
   */
  async trackOrder(
    owner: StoreOwnerContext | null,
    orderNumber: string,
    emailParam?: string,
  ): Promise<OrderPublicDto> {
    const normalizedRef = orderNumber.trim().toUpperCase();
    const [row] = await this.dbService.db
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, normalizedRef))
      .limit(1);

    const isOwner = Boolean(
      row &&
        owner &&
        ((owner.kind === "customer" && row.customerId === owner.customerId) ||
          (owner.kind === "guest" && row.guestTokenHash === owner.guestTokenHash)),
    );

    let isEmailMatch = false;
    if (emailParam) {
      const providedDigest = createHash("sha256")
        .update(emailParam.trim().toLowerCase())
        .digest();
      const storedDigest = createHash("sha256")
        .update((row?.customerEmail ?? "").trim().toLowerCase())
        .digest();
      isEmailMatch = Boolean(row) && timingSafeEqual(providedDigest, storedDigest);
    }

    if (!row || (!isOwner && !isEmailMatch)) {
      throw new ForbiddenException({
        code: "ORDER_VERIFICATION_REQUIRED",
        message: "Sign in to the ordering account or provide the checkout email to track this order",
      });
    }

    const hydrated = await this.hydrateOrders([row], { includeAdminNotes: false });
    return this.toPublicDto(hydrated[0]!);
  }

  async getOrderInvoice(
    orderRow: typeof orders.$inferSelect,
    db: DrizzleDb = this.dbService.db,
  ): Promise<OrderInvoiceDto> {
    const hydrated = (await this.hydrateOrders([orderRow], { includeAdminNotes: false, db }))[0]!;
    const [settings] = await db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1);

    return {
      orderNumber: hydrated.orderNumber,
      placedAt: hydrated.placedAt,
      sellerName: settings?.storeName ?? "The House Of Labels",
      sellerGstin: settings?.gstin ?? null,
      sellerSupportEmail: settings?.supportEmail ?? null,
      sellerSupportPhone: settings?.supportPhone ?? null,
      taxPricingMode: hydrated.taxPricingMode,
      currencyCode: hydrated.currencyCode,
      marketCode: hydrated.marketCode,
      currencyMinorUnit: hydrated.currencyMinorUnit,
      dutiesModeSnapshot: hydrated.dutiesModeSnapshot,
      customerName: hydrated.customerName,
      customerEmail: hydrated.customerEmail,
      customerPhone: hydrated.customerPhone,
      billingShippingAddress: hydrated.address,
      paymentMethod: hydrated.paymentMethod,
      paymentStatus: hydrated.paymentStatus,
      items: hydrated.items.map((it) => ({
        productName: it.productName,
        sku: it.sku,
        selectedSize: it.selectedSize,
        selectedColour: it.selectedColour,
        hsnCode: it.hsnCode,
        taxClassCode: it.taxClassCode,
        gstRateBps: it.gstRateBps,
        quantity: it.quantity,
        unitPricePaise: it.unitPricePaise,
        discountAllocationPaise: it.discountAllocationPaise,
        taxableAmountPaise: it.taxableAmountPaise,
        taxAmountPaise: it.taxAmountPaise,
        lineTotalPaise: it.lineTotalPaise,
      })),
      subtotalPaise: hydrated.subtotalPaise,
      discountPaise: hydrated.discountPaise,
      taxPaise: hydrated.taxPaise,
      shippingPaise: hydrated.shippingPaise,
      codFeePaise: hydrated.codFeePaise,
      roundingAdjustmentPaise: hydrated.roundingAdjustmentPaise,
      totalPayablePaise: hydrated.totalPayablePaise,
      refundedPaise: hydrated.refundedPaise,
    };
  }

  async cancelOrderByCustomer(
    owner: StoreOwnerContext | null,
    orderRef: string,
    input: CustomerCancelOrderInput,
  ): Promise<OrderPublicDto> {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Authentication or active order session required",
      });
    }

    const { updated, emailIds } = await this.dbService.withTransaction(async (tx) => {
      const owned = await this.findOwnedOrderRow(owner, orderRef, tx);
      const [locked] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, owned.id))
        .for("update")
        .limit(1);

      const order = locked!;
      if (order.orderStatus === "cancelled") {
        return { updated: order, emailIds: [] as Array<string | null> };
      }

      if (
        (order.orderStatus !== "pending" && order.orderStatus !== "confirmed") ||
        order.fulfilmentStatus !== "unfulfilled" ||
        order.shippingStatus !== "not_shipped"
      ) {
        throw new ConflictException({
          code: "CANCELLATION_NOT_ALLOWED",
          message:
            "Order can only be cancelled before atelier processing or courier dispatch begins",
        });
      }

      const items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      const blockedItem = items.find((it) => !it.cancellationAllowedSnapshot);
      if (blockedItem) {
        throw new ConflictException({
          code: "CUSTOM_TAILORING_CANCELLATION_BLOCKED",
          message: `Item '${blockedItem.productName}' has custom tailoring policy blocking self-service cancellation`,
        });
      }

      const cancelEmailId = await this.executeCancellationSideEffectsTx(
        tx,
        order,
        items,
        input.reason,
        "customer",
        null,
        owner.kind === "customer" ? owner.email : "Guest customer",
        null,
      );

      const [nextOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, order.id))
        .limit(1);
      return { updated: nextOrder!, emailIds: [cancelEmailId] };
    });

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    const hydrated = await this.hydrateOrders([updated], { includeAdminNotes: false });
    return this.toPublicDto(hydrated[0]!);
  }

  async listAdminOrders(query: AdminOrdersQueryInput) {
    const conditions = [];
    if (query.q) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(
          ilike(orders.orderNumber, pattern),
          ilike(orders.customerName, pattern),
          ilike(orders.customerEmail, pattern),
          ilike(orders.customerPhone, pattern),
        ),
      );
    }
    if (query.orderStatus) {
      conditions.push(eq(orders.orderStatus, query.orderStatus));
    }
    if (query.paymentStatus) {
      conditions.push(eq(orders.paymentStatus, query.paymentStatus));
    }
    if (query.fulfilmentStatus) {
      conditions.push(eq(orders.fulfilmentStatus, query.fulfilmentStatus));
    }
    if (query.shippingStatus) {
      conditions.push(eq(orders.shippingStatus, query.shippingStatus));
    }
    if (query.paymentMethod) {
      conditions.push(eq(orders.paymentMethod, query.paymentMethod));
    }
    if (query.dateFrom) {
      conditions.push(gte(orders.placedAt, new Date(query.dateFrom)));
    }
    if (query.dateTo) {
      conditions.push(lte(orders.placedAt, new Date(query.dateTo)));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [rows, totalRows] = await Promise.all([
      this.dbService.db
        .select()
        .from(orders)
        .where(whereClause)
        .orderBy(desc(orders.placedAt))
        .limit(query.limit)
        .offset(offset),
      this.dbService.db
        .select({ count: sql<number>`count(*)::int` })
        .from(orders)
        .where(whereClause),
    ]);

    const total = totalRows[0]?.count ?? 0;
    const hydrated = await this.hydrateOrders(rows, { includeAdminNotes: true });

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

  async getAdminOrderDetail(orderId: string): Promise<OrderAdminDto> {
    const [row] = await this.dbService.db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "ORDER_NOT_FOUND",
        message: "Order not found",
      });
    }

    const hydrated = await this.hydrateOrders([row], { includeAdminNotes: true });
    return hydrated[0]!;
  }

  async transitionAdminOrder(
    actor: AuthenticatedActorDto,
    orderId: string,
    input: AdminOrderTransitionInput,
  ): Promise<OrderAdminDto> {
    const { updatedRow, emailIds } = await this.dbService.withTransaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for("update")
        .limit(1);

      if (!order) {
        throw new NotFoundException({
          code: "ORDER_NOT_FOUND",
          message: "Order not found",
        });
      }

      if (
        !input.orderStatus &&
        !input.fulfilmentStatus &&
        !input.shippingStatus &&
        !input.codCollectionStatus
      ) {
        throw new ConflictException({
          code: "NO_TRANSITION_SPECIFIED",
          message: "Specify at least one valid order, fulfilment, or shipping transition",
        });
      }

      if (input.orderStatus === "cancelled") {
        if (input.shippingStatus && input.shippingStatus !== order.shippingStatus) {
          throw new ConflictException({
            code: "ORDER_CANCELLED",
            message: "Cannot update shipping status when cancelling an order",
          });
        }
        const items = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id));
        const cancelEmailId = await this.executeCancellationSideEffectsTx(
          tx,
          order,
          items,
          input.note ?? "Cancelled by staff",
          "staff",
          actor.staffId,
          actor.email,
          actor,
        );
        const [refreshed] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, order.id))
          .limit(1);
        return { updatedRow: refreshed!, emailIds: [cancelEmailId] };
      }

      const nextOrderStatus = input.orderStatus ?? order.orderStatus;
      const nextFulfilmentStatus = input.fulfilmentStatus ?? order.fulfilmentStatus;
      const nextShippingStatus = input.shippingStatus ?? order.shippingStatus;

      if (input.codCollectionStatus !== undefined && order.paymentMethod !== "cod") {
        throw new ConflictException({
          code: "COD_STATUS_NOT_APPLICABLE",
          message: "COD collection status can only be updated on Cash on Delivery orders",
        });
      }

      if (input.orderStatus && input.orderStatus !== order.orderStatus) {
        const allowed = ORDER_TRANSITIONS[order.orderStatus];
        if (!allowed.includes(input.orderStatus)) {
          throw new ConflictException({
            code: "INVALID_ORDER_TRANSITION",
            message: `Cannot transition orderStatus from '${order.orderStatus}' to '${input.orderStatus}'`,
          });
        }
        if (
          order.paymentMethod !== "cod" &&
          order.paymentStatus !== "successful" &&
          (input.orderStatus === "confirmed" ||
            input.orderStatus === "processing" ||
            input.orderStatus === "completed")
        ) {
          throw new ConflictException({
            code: "PAYMENT_REQUIRED_FOR_CONFIRMATION",
            message: "Prepaid orders cannot be confirmed or processed until payment succeeds",
          });
        }
        if (input.orderStatus === "completed") {
          const nextCodCheck =
            input.codCollectionStatus ?? order.codCollectionStatus;
          if (order.paymentMethod === "cod" && nextCodCheck !== "collected") {
            throw new ConflictException({
              code: "COD_COLLECTION_REQUIRED",
              message:
                "Cash on Delivery orders cannot be marked completed until codCollectionStatus is 'collected'",
            });
          }
          const isDelivered = nextShippingStatus === "delivered";
          const isPickupFulfilled =
            order.shippingMethod === "atelier_pickup" &&
            nextFulfilmentStatus === "fulfilled";
          if (!isDelivered && !isPickupFulfilled) {
            throw new ConflictException({
              code: "DELIVERY_REQUIRED_BEFORE_COMPLETION",
              message:
                "Order cannot be marked completed until delivery is confirmed (or showroom pickup is fulfilled)",
            });
          }
        }
      }

      if (
        input.fulfilmentStatus &&
        input.fulfilmentStatus !== order.fulfilmentStatus
      ) {
        if (nextOrderStatus === "cancelled") {
          throw new ConflictException({
            code: "ORDER_CANCELLED",
            message: "Cancelled orders cannot advance fulfilment",
          });
        }
        if (
          order.paymentMethod !== "cod" &&
          order.paymentStatus !== "successful"
        ) {
          throw new ConflictException({
            code: "PAYMENT_NOT_CAPTURED",
            message: "Cannot start fulfilment until prepaid payment succeeds",
          });
        }
        if (nextOrderStatus === "pending") {
          throw new ConflictException({
            code: "ORDER_NOT_CONFIRMED",
            message: "Order must be confirmed before advancing fulfilment",
          });
        }
        const allowedFulfilment = FULFILMENT_TRANSITIONS[order.fulfilmentStatus];
        if (!allowedFulfilment.includes(input.fulfilmentStatus)) {
          throw new ConflictException({
            code: "INVALID_FULFILMENT_TRANSITION",
            message: `Cannot transition fulfilmentStatus from '${order.fulfilmentStatus}' to '${input.fulfilmentStatus}'`,
          });
        }
      }

      if (
        input.shippingStatus &&
        input.shippingStatus !== order.shippingStatus
      ) {
        if (nextOrderStatus === "cancelled") {
          throw new ConflictException({
            code: "ORDER_CANCELLED",
            message: "Cancelled orders cannot update shipping progression",
          });
        }
        const allowedShip = SHIPPING_TRANSITIONS[order.shippingStatus];
        if (!allowedShip.includes(input.shippingStatus)) {
          throw new ConflictException({
            code: "INVALID_SHIPPING_TRANSITION",
            message: `Cannot transition shippingStatus from '${order.shippingStatus}' to '${input.shippingStatus}'`,
          });
        }
        if (
          input.shippingStatus !== "not_shipped" &&
          nextFulfilmentStatus !== "packed" &&
          nextFulfilmentStatus !== "fulfilled"
        ) {
          throw new ConflictException({
            code: "PACKING_REQUIRED_BEFORE_SHIPPING",
            message: "Order must be packed or fulfilled before updating shipping progression",
          });
        }
      }

      let nextCodCollectionStatus =
        input.codCollectionStatus ?? order.codCollectionStatus;

      // Atomically allocate/consume reserved stock when confirming a pending COD order
      if (
        order.paymentMethod === "cod" &&
        order.orderStatus === "pending" &&
        nextOrderStatus === "confirmed"
      ) {
        const items = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id));

        let needsReallocate = !order.reservationGroupId;
        if (order.reservationGroupId) {
          const consumeRes = await this.reservationService.consumeGroupInTx(
            tx,
            order.reservationGroupId,
            order.orderNumber,
            actor.email,
          );
          if (
            consumeRes.outcome === "expired_or_released" ||
            consumeRes.outcome === "empty"
          ) {
            needsReallocate = true;
          }
        }

        if (needsReallocate) {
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
            throw new ConflictException({
              code: "INSUFFICIENT_STOCK",
              message:
                reallocated.failureReason ??
                "Unable to allocate inventory for Cash on Delivery order confirmation",
            });
          }
        }

        if (
          !input.codCollectionStatus &&
          (!order.codCollectionStatus ||
            order.codCollectionStatus === "otp_verification_pending")
        ) {
          nextCodCollectionStatus = "pending_collection";
        }
      }

      const now = new Date();
      const [updated] = await tx
        .update(orders)
        .set({
          orderStatus: nextOrderStatus,
          fulfilmentStatus: nextFulfilmentStatus,
          shippingStatus: nextShippingStatus,
          ...(nextCodCollectionStatus !== order.codCollectionStatus
            ? { codCollectionStatus: nextCodCollectionStatus }
            : {}),
          ...(nextOrderStatus === "confirmed" && !order.confirmedAt
            ? { confirmedAt: now }
            : {}),
          ...(nextOrderStatus === "completed" && !order.completedAt
            ? { completedAt: now }
            : {}),
          updatedAt: now,
        })
        .where(eq(orders.id, order.id))
        .returning();

      if (
        nextOrderStatus !== order.orderStatus ||
        nextCodCollectionStatus !== order.codCollectionStatus
      ) {
        await recomputeCustomerStatsTx(tx, order.customerId);
      }

      const labelParts: string[] = [];
      if (nextOrderStatus !== order.orderStatus) {
        labelParts.push(`Order → ${nextOrderStatus}`);
      }
      if (nextFulfilmentStatus !== order.fulfilmentStatus) {
        labelParts.push(`Fulfilment → ${nextFulfilmentStatus}`);
      }
      if (nextShippingStatus !== order.shippingStatus) {
        labelParts.push(`Shipping → ${nextShippingStatus}`);
      }
      if (nextCodCollectionStatus !== order.codCollectionStatus) {
        labelParts.push(`COD → ${nextCodCollectionStatus}`);
      }

      await tx.insert(orderStatusHistory).values({
        orderId: order.id,
        fromOrderStatus: order.orderStatus,
        toOrderStatus: nextOrderStatus,
        fromFulfilmentStatus: order.fulfilmentStatus,
        toFulfilmentStatus: nextFulfilmentStatus,
        fromShippingStatus: order.shippingStatus,
        toShippingStatus: nextShippingStatus,
        label: labelParts.join(" · ") || "Order workflow updated",
        note: input.note ?? null,
        actorType: "staff",
        actorStaffId: actor.staffId,
        actorLabel: actor.email,
      });

      await this.auditService.record(
        {
          actor,
          action: "order.transition",
          entityType: "order",
          entityId: order.id,
          summary: `${order.orderNumber}: ${labelParts.join(" · ")}`,
          changesJson: {
            from: {
              orderStatus: order.orderStatus,
              fulfilmentStatus: order.fulfilmentStatus,
              shippingStatus: order.shippingStatus,
              codCollectionStatus: order.codCollectionStatus,
            },
            to: {
              orderStatus: nextOrderStatus,
              fulfilmentStatus: nextFulfilmentStatus,
              shippingStatus: nextShippingStatus,
              codCollectionStatus: nextCodCollectionStatus,
            },
            note: input.note ?? null,
          },
        },
        tx,
      );

      const queuedIds: Array<string | null> = [];
      if (nextOrderStatus === "processing" && order.orderStatus !== "processing") {
        queuedIds.push(
          await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `order:processing:${order.id}`,
            templateKey: "order_processing",
            category: "transactional",
            recipientEmail: order.customerEmail,
            recipientName: order.customerName,
            customerId: order.customerId,
            orderId: order.id,
            variables: {
              customerName: order.customerName,
              orderNumber: order.orderNumber,
            },
          }),
        );
      }
      if (nextFulfilmentStatus === "packed" && order.fulfilmentStatus !== "packed") {
        queuedIds.push(
          await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `order:packed:${order.id}`,
            templateKey: "order_packed",
            category: "transactional",
            recipientEmail: order.customerEmail,
            recipientName: order.customerName,
            customerId: order.customerId,
            orderId: order.id,
            variables: {
              customerName: order.customerName,
              orderNumber: order.orderNumber,
            },
          }),
        );
      }
      if (
        (nextShippingStatus === "delivered" && order.shippingStatus !== "delivered") ||
        (nextOrderStatus === "completed" && order.orderStatus !== "completed")
      ) {
        queuedIds.push(
          await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `order:delivered:${order.id}`,
            templateKey: "order_delivered",
            category: "transactional",
            recipientEmail: order.customerEmail,
            recipientName: order.customerName,
            customerId: order.customerId,
            orderId: order.id,
            variables: {
              customerName: order.customerName,
              orderNumber: order.orderNumber,
              courierCompanyName: order.courierPartner ?? "",
            },
          }),
        );
      }

      return { updatedRow: updated!, emailIds: queuedIds };
    });

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    const hydrated = await this.hydrateOrders([updatedRow], { includeAdminNotes: true });
    return hydrated[0]!;
  }

  async cancelOrderByAdmin(
    actor: AuthenticatedActorDto,
    orderId: string,
    input: AdminCancelOrderInput,
  ): Promise<OrderAdminDto> {
    return this.transitionAdminOrder(actor, orderId, {
      orderStatus: "cancelled",
      note: input.reason,
    });
  }

  async closeoutRtoOrder(
    actor: AuthenticatedActorDto,
    orderId: string,
    input: AdminRtoCloseoutInput,
  ): Promise<OrderAdminDto> {
    const { updatedRow, emailIds } = await this.dbService.withTransaction(
      async (tx) => {
        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, orderId))
          .for("update")
          .limit(1);

        if (!order) {
          throw new NotFoundException({
            code: "ORDER_NOT_FOUND",
            message: "Order not found",
          });
        }

        if (order.shippingStatus !== "returned_to_origin") {
          throw new ConflictException({
            code: "ORDER_NOT_RTO",
            message:
              "Only orders with shippingStatus 'returned_to_origin' can be closed out via RTO closeout",
          });
        }

        const now = new Date();
        const alreadyCancelled = order.orderStatus === "cancelled";
        const shouldRestock = Boolean(
          input.restockItems && input.inspectionPassed && !order.rtoRestockedAt,
        );

        if (alreadyCancelled && !shouldRestock) {
          return { updatedRow: order, emailIds: [] as Array<string | null> };
        }

        const items = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id));

        if (shouldRestock) {
          await this.reservationService.restockCancelledOrderInTx(
            tx,
            order.orderNumber,
            items.map((it) => ({
              productId: it.productId,
              variantId: it.variantId,
              quantity: it.quantity,
            })),
            actor.email,
          );
        }

        if (!alreadyCancelled) {
          await this.couponsService.releaseRedemptionTx(tx, order.id);
        }

        const isPaidUnrefunded =
          order.paymentStatus === "successful" ||
          order.paymentStatus === "partially_refunded";
        const nextCodCollectionStatus =
          order.paymentMethod === "cod" &&
          order.codCollectionStatus !== "collected"
            ? "not_applicable"
            : order.codCollectionStatus;
        const refundPendingReason = isPaidUnrefunded
          ? "Order closed out as RTO after payment capture — refund required"
          : order.refundPendingReason;

        const [updated] = await tx
          .update(orders)
          .set({
            orderStatus: "cancelled",
            codCollectionStatus: nextCodCollectionStatus,
            refundPendingAfterCancel:
              isPaidUnrefunded || order.refundPendingAfterCancel,
            refundPendingReason,
            rtoRestockedAt: shouldRestock ? now : order.rtoRestockedAt,
            cancelledAt: order.cancelledAt ?? now,
            cancellationReason: order.cancellationReason ?? input.note,
            updatedAt: now,
          })
          .where(eq(orders.id, order.id))
          .returning();

        await recomputeCustomerStatsTx(tx, order.customerId);

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromOrderStatus: order.orderStatus,
          toOrderStatus: "cancelled",
          fromFulfilmentStatus: order.fulfilmentStatus,
          toFulfilmentStatus: order.fulfilmentStatus,
          fromShippingStatus: order.shippingStatus,
          toShippingStatus: order.shippingStatus,
          label: shouldRestock
            ? "RTO closeout completed — QC passed & stock restored"
            : "RTO closeout completed",
          note: isPaidUnrefunded
            ? `${input.note} (Captured payment pending finance refund)`
            : input.note,
          actorType: "staff",
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
        });

        await this.auditService.record(
          {
            actor,
            action: "order.rto_closeout",
            entityType: "order",
            entityId: order.id,
            summary: `${order.orderNumber} closed out as RTO (restocked=${shouldRestock}): ${input.note}`,
            changesJson: {
              fromOrderStatus: order.orderStatus,
              toOrderStatus: "cancelled",
              restockItems: input.restockItems,
              inspectionPassed: input.inspectionPassed,
              restocked: shouldRestock,
              codCollectionStatus: nextCodCollectionStatus,
              refundPendingAfterCancel:
                isPaidUnrefunded || order.refundPendingAfterCancel,
            },
          },
          tx,
        );

        const cancelEmailId = alreadyCancelled
          ? null
          : await this.notificationsService.recordEmailEventTx(tx, {
              idempotencyKey: `order:cancelled:${order.id}`,
              templateKey: "order_cancelled",
              category: "transactional",
              recipientEmail: order.customerEmail,
              recipientName: order.customerName,
              customerId: order.customerId,
              orderId: order.id,
              variables: {
                customerName: order.customerName,
                orderNumber: order.orderNumber,
                reason: isPaidUnrefunded
                  ? `${input.note} (Your captured payment will be refunded by our finance team.)`
                  : input.note,
                refundPendingAfterCancel: isPaidUnrefunded,
                refundPendingReason,
              },
            });

        return { updatedRow: updated!, emailIds: [cancelEmailId] };
      },
    );

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    const hydrated = await this.hydrateOrders([updatedRow], {
      includeAdminNotes: true,
    });
    return hydrated[0]!;
  }

  async addInternalNote(
    actor: AuthenticatedActorDto,
    orderId: string,
    input: AdminOrderNoteInput,
  ): Promise<OrderNoteDto> {
    return this.dbService.withTransaction(async (tx) => {
      const [order] = await tx
        .select({ id: orders.id, orderNumber: orders.orderNumber })
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);

      if (!order) {
        throw new NotFoundException({
          code: "ORDER_NOT_FOUND",
          message: "Order not found",
        });
      }

      const [noteRow] = await tx
        .insert(orderNotes)
        .values({
          orderId,
          note: input.note,
          authorStaffId: actor.staffId,
          authorName: actor.email,
          isInternal: input.isInternal,
        })
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "order.note_add",
          entityType: "order",
          entityId: orderId,
          summary: `Added internal note on ${order.orderNumber}`,
        },
        tx,
      );

      return {
        id: noteRow!.id,
        note: noteRow!.note,
        authorStaffId: noteRow!.authorStaffId,
        authorName: noteRow!.authorName,
        isInternal: noteRow!.isInternal,
        createdAt: noteRow!.createdAt.toISOString(),
      };
    });
  }

  private async executeCancellationSideEffectsTx(
    tx: DrizzleDb,
    order: typeof orders.$inferSelect,
    items: Array<typeof orderItems.$inferSelect>,
    reason: string,
    actorType: "customer" | "staff" | "system",
    actorStaffId: string | null,
    actorLabel: string,
    auditActor: AuthenticatedActorDto | null,
  ): Promise<string | null> {
    if (order.orderStatus === "cancelled") return null;
    if (order.orderStatus === "completed") {
      throw new ConflictException({
        code: "ORDER_COMPLETED",
        message: "Completed orders cannot be cancelled",
      });
    }
    if (
      order.paymentStatus === "refunded" ||
      order.paymentStatus === "partially_refunded"
    ) {
      throw new ConflictException({
        code: "ORDER_PAYMENT_REFUNDED",
        message: "Orders with issued refunds cannot be cancelled directly",
      });
    }
    if (
      order.fulfilmentStatus === "fulfilled" ||
      order.shippingStatus === "ready_for_pickup" ||
      order.shippingStatus === "in_transit" ||
      order.shippingStatus === "out_for_delivery" ||
      order.shippingStatus === "delivered" ||
      order.shippingStatus === "delivery_failed" ||
      order.shippingStatus === "returned_to_origin"
    ) {
      throw new ConflictException({
        code: "ORDER_ALREADY_DISPATCHED",
        message: "Dispatched or staged orders require return initiation instead of cancellation",
      });
    }

    let shouldRestock = false;
    if (order.reservationGroupId) {
      const groupRows = await tx
        .select()
        .from(stockReservations)
        .where(eq(stockReservations.reservationGroupId, order.reservationGroupId));

      if (groupRows.some((r) => r.status === "active")) {
        await this.reservationService.releaseGroupInTx(
          tx,
          order.reservationGroupId,
          `Order ${order.orderNumber} cancelled: ${reason}`,
          actorLabel,
        );
      }

      if (groupRows.some((r) => r.status === "consumed")) {
        shouldRestock = true;
      }
    }

    if (!shouldRestock) {
      const saleMovements = await tx
        .select({ id: inventoryMovements.id })
        .from(inventoryMovements)
        .where(
          and(
            eq(inventoryMovements.movementType, "sale"),
            inArray(inventoryMovements.referenceType, [
              "order",
              "order_recovery",
            ]),
            eq(inventoryMovements.referenceId, order.orderNumber),
          ),
        )
        .limit(1);
      if (saleMovements.length > 0) {
        shouldRestock = true;
      }
    }

    if (shouldRestock) {
      await this.reservationService.restockCancelledOrderInTx(
        tx,
        order.orderNumber,
        items.map((it) => ({
          productId: it.productId,
          variantId: it.variantId,
          quantity: it.quantity,
        })),
        actorLabel,
      );
    }

    await this.couponsService.releaseRedemptionTx(tx, order.id);

    const now = new Date();
    const isPaidCapture = order.paymentStatus === "successful";
    const refundPendingReason = isPaidCapture
      ? "Order cancelled after payment capture — refund required"
      : null;
    const nextCodCollectionStatus =
      order.paymentMethod === "cod"
        ? "not_applicable"
        : order.codCollectionStatus;
    await tx
      .update(orders)
      .set({
        orderStatus: "cancelled",
        codCollectionStatus: nextCodCollectionStatus,
        refundPendingAfterCancel: isPaidCapture,
        refundPendingReason,
        cancelledAt: now,
        cancellationReason: reason,
        updatedAt: now,
      })
      .where(eq(orders.id, order.id));

    await recomputeCustomerStatsTx(tx, order.customerId);

    await tx.insert(orderStatusHistory).values({
      orderId: order.id,
      fromOrderStatus: order.orderStatus,
      toOrderStatus: "cancelled",
      fromFulfilmentStatus: order.fulfilmentStatus,
      toFulfilmentStatus: order.fulfilmentStatus,
      fromShippingStatus: order.shippingStatus,
      toShippingStatus: order.shippingStatus,
      label: "Order cancelled",
      note: isPaidCapture
        ? `${reason} (Captured payment eligible for staff/gateway refund)`
        : reason,
      actorType,
      actorStaffId,
      actorLabel,
    });

    await this.auditService.record(
      {
        actor: auditActor,
        action: "order.cancelled",
        entityType: "order",
        entityId: order.id,
        summary: `${order.orderNumber} cancelled by ${actorType} (${actorLabel}): ${reason}`,
        changesJson: {
          from: {
            orderStatus: order.orderStatus,
            codCollectionStatus: order.codCollectionStatus,
          },
          to: {
            orderStatus: "cancelled",
            codCollectionStatus: nextCodCollectionStatus,
          },
          reason,
          actorType,
          actorLabel,
          restocked: shouldRestock,
          refundPendingAfterCancel: isPaidCapture,
        },
      },
      tx,
    );

    return this.notificationsService.recordEmailEventTx(tx, {
      idempotencyKey: `order:cancelled:${order.id}`,
      templateKey: "order_cancelled",
      category: "transactional",
      recipientEmail: order.customerEmail,
      recipientName: order.customerName,
      customerId: order.customerId,
      orderId: order.id,
      variables: {
        customerName: order.customerName,
        orderNumber: order.orderNumber,
        reason: isPaidCapture
          ? `${reason}. Because your payment was already captured, a full refund will be processed to your original payment method.`
          : reason,
        refundPendingAfterCancel: isPaidCapture,
        refundPendingReason,
      },
    });
  }
}

