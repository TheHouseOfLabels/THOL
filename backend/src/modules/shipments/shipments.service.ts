import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  SafeHttpsUrlSchema,
  type AdminShipmentsQueryInput,
  type AuthenticatedActorDto,
  type CreateShipmentInput,
  type ManualShipmentStatus,
  type ShipmentAdminDto,
  type ShipmentEventAdminDto,
  type ShipmentEventPublicDto,
  type ShipmentPublicDto,
  type ShippingStatus,
  type UpdateShipmentInput,
  type UpdateShipmentStatusInput,
} from "@thol/contracts";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  orderAddresses,
  orderItems,
  orders,
  orderStatusHistory,
  shipmentHistory,
  shipments,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { NotificationsService } from "../notifications/notifications.service";

const MANUAL_TO_ORDER_SHIPPING_STATUS: Record<
  ManualShipmentStatus,
  ShippingStatus
> = {
  not_dispatched: "not_shipped",
  ready_for_dispatch: "ready_for_pickup",
  shipped: "in_transit",
  in_transit: "in_transit",
  out_for_delivery: "out_for_delivery",
  delivered: "delivered",
  delivery_failed: "delivery_failed",
  returned_to_origin: "returned_to_origin",
};

const SHIPMENT_STATUS_TRANSITIONS: Record<
  ManualShipmentStatus,
  readonly ManualShipmentStatus[]
> = {
  not_dispatched: ["ready_for_dispatch", "shipped", "in_transit"],
  ready_for_dispatch: ["shipped", "in_transit", "delivery_failed"],
  shipped: ["in_transit", "out_for_delivery", "delivered", "delivery_failed", "returned_to_origin"],
  in_transit: ["out_for_delivery", "delivered", "delivery_failed", "returned_to_origin"],
  out_for_delivery: ["delivered", "delivery_failed", "returned_to_origin"],
  delivery_failed: ["in_transit", "out_for_delivery", "delivered", "returned_to_origin"],
  delivered: [],
  returned_to_origin: [],
};

function assertValidHttpsUrl(url: string): string {
  const parsed = SafeHttpsUrlSchema.safeParse(url);
  if (!parsed.success) {
    throw new BadRequestException({
      code: "INVALID_TRACKING_URL",
      message: parsed.error.issues[0]?.message ?? "Tracking URL must use HTTPS",
    });
  }
  return parsed.data;
}

function assertValidDate(value: string, fieldName: string): Date {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) {
    throw new BadRequestException({
      code: "INVALID_DATE",
      message: `Valid ${fieldName} is required`,
    });
  }
  return parsed;
}

@Injectable()
export class ShipmentsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private async assertItemsBelongToOrder(
    tx: DrizzleDb,
    orderId: string,
    itemIds: string[] | null | undefined,
  ): Promise<void> {
    if (!itemIds || itemIds.length === 0) return;
    const uniqueIds = [...new Set(itemIds)];
    const owned = await tx
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(
        and(eq(orderItems.orderId, orderId), inArray(orderItems.id, uniqueIds)),
      );
    if (owned.length !== uniqueIds.length) {
      throw new BadRequestException({
        code: "INVALID_SHIPMENT_ITEMS",
        message: "One or more itemIds do not belong to the specified order",
      });
    }
  }

  private async recomputeOrderShippingAggregate(
    tx: DrizzleDb,
    order: typeof orders.$inferSelect,
  ): Promise<{
    nextShippingStatus: ShippingStatus;
    nextOrderStatus: (typeof orders.$inferSelect)["orderStatus"];
    nextFulfilmentStatus: (typeof orders.$inferSelect)["fulfilmentStatus"];
  }> {
    const allShipments = await tx
      .select({
        status: shipments.status,
        itemIdsJson: shipments.itemIdsJson,
      })
      .from(shipments)
      .where(eq(shipments.orderId, order.id));

    if (allShipments.length === 0) {
      return {
        nextShippingStatus: order.shippingStatus,
        nextOrderStatus: order.orderStatus,
        nextFulfilmentStatus: order.fulfilmentStatus,
      };
    }

    const allDelivered = allShipments.every((s) => s.status === "delivered");
    let allItemsCovered = true;
    const hasPartialItemMapping = allShipments.some(
      (s) => Array.isArray(s.itemIdsJson) && s.itemIdsJson.length > 0,
    );
    if (allDelivered && hasPartialItemMapping) {
      const ordItemRows = await tx
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id));
      const deliveredItemIds = new Set<string>();
      for (const s of allShipments) {
        if (s.status === "delivered" && Array.isArray(s.itemIdsJson)) {
          for (const id of s.itemIdsJson) deliveredItemIds.add(id);
        }
      }
      allItemsCovered = ordItemRows.every((oi) => deliveredItemIds.has(oi.id));
    }

    const allRto = allShipments.every(
      (s) => s.status === "returned_to_origin",
    );
    const anyOutForDelivery = allShipments.some(
      (s) => s.status === "out_for_delivery",
    );
    const anyInFlight = allShipments.some(
      (s) => s.status === "shipped" || s.status === "in_transit",
    );
    const anyDelivered = allShipments.some((s) => s.status === "delivered");
    const anyFailed = allShipments.some((s) => s.status === "delivery_failed");
    const anyReady = allShipments.some((s) => s.status === "ready_for_dispatch");

    let nextShippingStatus: ShippingStatus;
    if (allDelivered && allItemsCovered) {
      nextShippingStatus = "delivered";
    } else if (allRto) {
      nextShippingStatus = "returned_to_origin";
    } else if (anyFailed) {
      nextShippingStatus = "delivery_failed";
    } else if (anyOutForDelivery) {
      nextShippingStatus = "out_for_delivery";
    } else if (anyInFlight || anyDelivered) {
      nextShippingStatus = "in_transit";
    } else if (anyReady) {
      nextShippingStatus = "ready_for_pickup";
    } else {
      nextShippingStatus = "not_shipped";
    }

    const isCodUncollected =
      order.paymentMethod === "cod" &&
      order.codCollectionStatus !== "collected";

    const nextOrderStatus =
      order.orderStatus === "cancelled"
        ? "cancelled"
        : order.orderStatus === "completed"
          ? "completed"
          : nextShippingStatus === "delivered" && !isCodUncollected
            ? "completed"
            : "processing";

    const nextFulfilmentStatus =
      order.fulfilmentStatus === "fulfilled" ||
      nextShippingStatus === "delivered"
        ? "fulfilled"
        : order.fulfilmentStatus === "unfulfilled" ||
            order.fulfilmentStatus === "processing"
          ? "packed"
          : order.fulfilmentStatus;

    return { nextShippingStatus, nextOrderStatus, nextFulfilmentStatus };
  }

  async createManualShipment(
    actor: AuthenticatedActorDto,
    orderId: string,
    input: CreateShipmentInput,
  ): Promise<ShipmentAdminDto> {
    const safeUrl = assertValidHttpsUrl(input.trackingUrl);
    const dispatchDate = assertValidDate(input.dispatchDate, "dispatchDate");
    const estDateStr = input.estimatedDeliveryDate
      ? assertValidDate(input.estimatedDeliveryDate, "estimatedDeliveryDate")
          .toISOString()
          .slice(0, 10)
      : null;

    const { shipmentRow, emailIds } = await this.dbService.withTransaction(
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

        if (
          order.orderStatus === "cancelled" ||
          order.paymentStatus === "refunded"
        ) {
          throw new ConflictException({
            code: "ORDER_CANCELLED",
            message: "Cannot record a shipment for a cancelled or refunded order",
          });
        }

        if (
          order.paymentMethod !== "cod" &&
          order.paymentStatus !== "successful"
        ) {
          throw new ConflictException({
            code: "PAYMENT_NOT_CAPTURED",
            message:
              "Cannot create a shipment for an unpaid prepaid order",
          });
        }

        if (order.orderStatus === "pending") {
          throw new ConflictException({
            code: "ORDER_NOT_CONFIRMED",
            message:
              "Cannot create a shipment for an unconfirmed pending order",
          });
        }

        await this.assertItemsBelongToOrder(tx, order.id, input.itemIds);

        const shipmentCode = `SHP-${new Date().getUTCFullYear()}-${randomBytes(3)
          .toString("hex")
          .toUpperCase()}`;
        const now = new Date();
        const deliveredAt = input.status === "delivered" ? now : null;

        const [created] = await tx
          .insert(shipments)
          .values({
            shipmentCode,
            orderId: order.id,
            courierCompanyName: input.courierCompanyName.trim(),
            trackingNumber: input.trackingNumber.trim(),
            trackingUrl: safeUrl,
            dispatchDate,
            estimatedDeliveryDate: estDateStr,
            deliveredAt,
            status: input.status,
            itemIdsJson: input.itemIds ?? null,
            internalNotes: input.internalNotes ?? null,
            createdByStaffId: actor.staffId,
            createdByLabel: actor.email,
            updatedByStaffId: actor.staffId,
            updatedByLabel: actor.email,
          })
          .returning();

        await tx.insert(shipmentHistory).values({
          shipmentId: created!.id,
          orderId: order.id,
          fromStatus: null,
          toStatus: input.status,
          customerNote:
            input.customerNote ??
            `Dispatched via ${input.courierCompanyName.trim()} (Tracking ${input.trackingNumber.trim()})`,
          internalNote: input.internalNotes ?? null,
          changesJson: {
            courierCompanyName: input.courierCompanyName.trim(),
            trackingNumber: input.trackingNumber.trim(),
            trackingUrl: safeUrl,
            dispatchDate: dispatchDate.toISOString(),
            estimatedDeliveryDate: estDateStr,
          },
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
        });

        const {
          nextShippingStatus: nextOrderShipStatus,
          nextOrderStatus,
          nextFulfilmentStatus,
        } = await this.recomputeOrderShippingAggregate(tx, order);

        const shouldSetOrderTracking = !order.trackingNumber;
        const allRtoNow = nextOrderShipStatus === "returned_to_origin";
        const rtoCodReset =
          allRtoNow &&
          order.paymentMethod === "cod" &&
          order.codCollectionStatus !== "collected";
        const rtoRefundFlag =
          allRtoNow &&
          order.paymentMethod !== "cod" &&
          (order.paymentStatus === "successful" ||
            order.paymentStatus === "partially_refunded");
        await tx
          .update(orders)
          .set({
            ...(shouldSetOrderTracking
              ? {
                  courierPartner: input.courierCompanyName.trim(),
                  trackingNumber: input.trackingNumber.trim(),
                }
              : {}),
            shippingStatus: nextOrderShipStatus,
            orderStatus: nextOrderStatus,
            fulfilmentStatus: nextFulfilmentStatus,
            ...(rtoCodReset ? { codCollectionStatus: "not_applicable" } : {}),
            ...(rtoRefundFlag
              ? {
                  refundPendingAfterCancel: true,
                  refundPendingReason:
                    "All shipments returned to origin (RTO) — refund required",
                }
              : {}),
            ...(nextOrderStatus === "completed" && !order.completedAt
              ? { completedAt: now }
              : {}),
            updatedAt: now,
          })
          .where(eq(orders.id, order.id));

        await tx.insert(orderStatusHistory).values({
          orderId: order.id,
          fromOrderStatus: order.orderStatus,
          toOrderStatus: nextOrderStatus,
          fromFulfilmentStatus: order.fulfilmentStatus,
          toFulfilmentStatus: nextFulfilmentStatus,
          fromShippingStatus: order.shippingStatus,
          toShippingStatus: nextOrderShipStatus,
          label: `Shipment ${shipmentCode} recorded (${input.courierCompanyName.trim()})`,
          note: `Tracking ID: ${input.trackingNumber.trim()}`,
          actorType: "staff",
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
        });

        await this.auditService.record(
          {
            actor,
            action: "shipment.create",
            entityType: "shipment",
            entityId: created!.id,
            summary: `Recorded ${shipmentCode} for ${order.orderNumber} (${input.courierCompanyName.trim()} / ${input.trackingNumber.trim()})`,
            changesJson: {
              orderId: order.id,
              courierCompanyName: input.courierCompanyName.trim(),
              trackingNumber: input.trackingNumber.trim(),
              trackingUrl: safeUrl,
              status: input.status,
            },
          },
          tx,
        );

        const queuedEmailIds: Array<string | null> = [];
        if (input.notifyCustomer !== false) {
          const dispatchDisplay = dispatchDate.toLocaleDateString(
            order.currencyCode?.trim().toUpperCase() === "INR"
              ? "en-IN"
              : "en-US",
            {
              dateStyle: "medium",
            },
          );
          const vars = {
            customerName: order.customerName,
            orderNumber: order.orderNumber,
            courierCompanyName: input.courierCompanyName.trim(),
            trackingNumber: input.trackingNumber.trim(),
            trackingUrl: safeUrl,
            dispatchDate: dispatchDisplay,
            estimatedDeliveryDate: estDateStr,
          };

          if (
            input.status === "shipped" ||
            input.status === "in_transit" ||
            input.status === "out_for_delivery"
          ) {
            queuedEmailIds.push(
              await this.notificationsService.recordEmailEventTx(tx, {
                idempotencyKey: `shipment:shipped:${created!.id}`,
                templateKey: "order_shipped",
                category: "transactional",
                recipientEmail: order.customerEmail,
                recipientName: order.customerName,
                customerId: order.customerId,
                orderId: order.id,
                shipmentId: created!.id,
                variables: vars,
              }),
            );
          } else {
            queuedEmailIds.push(
              await this.notificationsService.recordEmailEventTx(tx, {
                idempotencyKey: `shipment:tracking:${created!.id}`,
                templateKey: "courier_tracking_info",
                category: "transactional",
                recipientEmail: order.customerEmail,
                recipientName: order.customerName,
                customerId: order.customerId,
                orderId: order.id,
                shipmentId: created!.id,
                variables: vars,
              }),
            );
          }
        }

        return { shipmentRow: created!, emailIds: queuedEmailIds };
      },
    );

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    return this.getAdminShipmentById(shipmentRow.id);
  }

  async updateShipmentDetails(
    actor: AuthenticatedActorDto,
    shipmentId: string,
    input: UpdateShipmentInput,
  ): Promise<ShipmentAdminDto> {
    if (input.trackingUrl !== undefined) {
      assertValidHttpsUrl(input.trackingUrl);
    }

    const { updatedRow, emailIds } = await this.dbService.withTransaction(
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(shipments)
          .where(eq(shipments.id, shipmentId))
          .for("update")
          .limit(1);

        if (!existing) {
          throw new NotFoundException({
            code: "SHIPMENT_NOT_FOUND",
            message: "Shipment not found",
          });
        }

        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, existing.orderId))
          .for("update")
          .limit(1);

        if (input.itemIds !== undefined) {
          await this.assertItemsBelongToOrder(tx, existing.orderId, input.itemIds);
        }

        const nextCourier =
          input.courierCompanyName?.trim() ?? existing.courierCompanyName;
        const nextTracking =
          input.trackingNumber?.trim() ?? existing.trackingNumber;
        const nextUrl = input.trackingUrl?.trim() ?? existing.trackingUrl;
        const nextDispatch = input.dispatchDate
          ? assertValidDate(input.dispatchDate, "dispatchDate")
          : existing.dispatchDate;
        const nextEst =
          input.estimatedDeliveryDate !== undefined
            ? input.estimatedDeliveryDate
              ? assertValidDate(
                  input.estimatedDeliveryDate,
                  "estimatedDeliveryDate",
                )
                  .toISOString()
                  .slice(0, 10)
              : null
            : existing.estimatedDeliveryDate;

        const now = new Date();
        const [saved] = await tx
          .update(shipments)
          .set({
            courierCompanyName: nextCourier,
            trackingNumber: nextTracking,
            trackingUrl: nextUrl,
            dispatchDate: nextDispatch,
            estimatedDeliveryDate: nextEst,
            ...(input.itemIds !== undefined ? { itemIdsJson: input.itemIds } : {}),
            ...(input.internalNotes !== undefined
              ? { internalNotes: input.internalNotes }
              : {}),
            updatedByStaffId: actor.staffId,
            updatedByLabel: actor.email,
            updatedAt: now,
          })
          .where(eq(shipments.id, existing.id))
          .returning();

        const trackingChanged =
          nextCourier !== existing.courierCompanyName ||
          nextTracking !== existing.trackingNumber ||
          nextUrl !== existing.trackingUrl ||
          nextEst !== existing.estimatedDeliveryDate;

        await tx.insert(shipmentHistory).values({
          shipmentId: existing.id,
          orderId: existing.orderId,
          fromStatus: existing.status,
          toStatus: existing.status,
          customerNote: trackingChanged
            ? `Updated courier tracking details (${nextCourier} · ${nextTracking})`
            : null,
          internalNote: input.internalNotes ?? null,
          changesJson: {
            before: {
              courierCompanyName: existing.courierCompanyName,
              trackingNumber: existing.trackingNumber,
              trackingUrl: existing.trackingUrl,
              estimatedDeliveryDate: existing.estimatedDeliveryDate,
            },
            after: {
              courierCompanyName: nextCourier,
              trackingNumber: nextTracking,
              trackingUrl: nextUrl,
              estimatedDeliveryDate: nextEst,
            },
          },
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
        });

        if (order) {
          const [primaryShipment] = await tx
            .select({ id: shipments.id })
            .from(shipments)
            .where(eq(shipments.orderId, order.id))
            .orderBy(asc(shipments.createdAt))
            .limit(1);
          const isPrimaryOrMatching =
            !order.trackingNumber ||
            order.trackingNumber === existing.trackingNumber ||
            primaryShipment?.id === existing.id;

          if (isPrimaryOrMatching) {
            await tx
              .update(orders)
              .set({
                courierPartner: nextCourier,
                trackingNumber: nextTracking,
                updatedAt: now,
              })
              .where(eq(orders.id, order.id));
          }
        }

        await this.auditService.record(
          {
            actor,
            action: "shipment.update",
            entityType: "shipment",
            entityId: existing.id,
            summary: `Updated details on ${existing.shipmentCode} (${nextCourier} / ${nextTracking})`,
          },
          tx,
        );

        const queuedEmailIds: Array<string | null> = [];
        if (input.notifyCustomer !== false && trackingChanged && order) {
          const updateSig = `${nextCourier}:${nextTracking}:${nextUrl}:${nextEst ?? "none"}`;
          const updateHash = createHash("sha256")
            .update(updateSig)
            .digest("hex");
          queuedEmailIds.push(
            await this.notificationsService.recordEmailEventTx(tx, {
              idempotencyKey: `shipment:updated:${existing.id}:${updateHash}`,
              templateKey: "shipment_tracking_updated",
              category: "transactional",
              recipientEmail: order.customerEmail,
              recipientName: order.customerName,
              customerId: order.customerId,
              orderId: order.id,
              shipmentId: existing.id,
              variables: {
                customerName: order.customerName,
                orderNumber: order.orderNumber,
                courierCompanyName: nextCourier,
                trackingNumber: nextTracking,
                trackingUrl: nextUrl,
                dispatchDate: nextDispatch
                  ? nextDispatch.toLocaleDateString(
                      order.currencyCode?.trim().toUpperCase() === "INR"
                        ? "en-IN"
                        : "en-US",
                      {
                        dateStyle: "medium",
                      },
                    )
                  : null,
                estimatedDeliveryDate: nextEst,
              },
            }),
          );
        }

        return { updatedRow: saved!, emailIds: queuedEmailIds };
      },
    );

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    return this.getAdminShipmentById(updatedRow.id);
  }

  async updateShipmentStatus(
    actor: AuthenticatedActorDto,
    shipmentId: string,
    input: UpdateShipmentStatusInput,
  ): Promise<ShipmentAdminDto> {
    const { updatedRow, emailIds } = await this.dbService.withTransaction(
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(shipments)
          .where(eq(shipments.id, shipmentId))
          .for("update")
          .limit(1);

        if (!existing) {
          throw new NotFoundException({
            code: "SHIPMENT_NOT_FOUND",
            message: "Shipment not found",
          });
        }

        const [order] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, existing.orderId))
          .for("update")
          .limit(1);

        if (input.status !== existing.status) {
          const allowed = SHIPMENT_STATUS_TRANSITIONS[existing.status];
          if (!allowed.includes(input.status)) {
            throw new ConflictException({
              code: "INVALID_SHIPMENT_TRANSITION",
              message: `Cannot transition shipment status from '${existing.status}' to '${input.status}'`,
            });
          }
        }

        const now = new Date();
        const deliveredAt =
          input.status === "delivered"
            ? input.deliveredAt
              ? assertValidDate(input.deliveredAt, "deliveredAt")
              : existing.deliveredAt ?? now
            : existing.deliveredAt;

        const [saved] = await tx
          .update(shipments)
          .set({
            status: input.status,
            deliveredAt,
            updatedByStaffId: actor.staffId,
            updatedByLabel: actor.email,
            updatedAt: now,
          })
          .where(eq(shipments.id, existing.id))
          .returning();

        await tx.insert(shipmentHistory).values({
          shipmentId: existing.id,
          orderId: existing.orderId,
          fromStatus: existing.status,
          toStatus: input.status,
          location: input.location ?? null,
          customerNote: input.customerNote ?? null,
          internalNote: input.internalNote ?? null,
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
          eventAt: now,
        });

        const queuedEmailIds: Array<string | null> = [];
        if (order) {
          const {
            nextShippingStatus: nextOrderShipStatus,
            nextOrderStatus,
            nextFulfilmentStatus: nextFulfilment,
          } = await this.recomputeOrderShippingAggregate(tx, order);

          const allRtoNow = nextOrderShipStatus === "returned_to_origin";
          const rtoCodReset =
            allRtoNow &&
            order.paymentMethod === "cod" &&
            order.codCollectionStatus !== "collected";
          const rtoRefundFlag =
            allRtoNow &&
            order.paymentMethod !== "cod" &&
            (order.paymentStatus === "successful" ||
              order.paymentStatus === "partially_refunded");

          await tx
            .update(orders)
            .set({
              shippingStatus: nextOrderShipStatus,
              orderStatus: nextOrderStatus,
              fulfilmentStatus: nextFulfilment,
              ...(rtoCodReset ? { codCollectionStatus: "not_applicable" } : {}),
              ...(rtoRefundFlag
                ? {
                    refundPendingAfterCancel: true,
                    refundPendingReason:
                      "All shipments returned to origin (RTO) — refund required",
                  }
                : {}),
              ...(nextOrderStatus === "completed" && !order.completedAt
                ? { completedAt: deliveredAt ?? now }
                : {}),
              updatedAt: now,
            })
            .where(eq(orders.id, order.id));

          await tx.insert(orderStatusHistory).values({
            orderId: order.id,
            fromOrderStatus: order.orderStatus,
            toOrderStatus: nextOrderStatus,
            fromFulfilmentStatus: order.fulfilmentStatus,
            toFulfilmentStatus: nextFulfilment,
            fromShippingStatus: order.shippingStatus,
            toShippingStatus: nextOrderShipStatus,
            label: `Shipment ${existing.shipmentCode} → ${input.status.replaceAll("_", " ")}`,
            note: input.customerNote ?? input.location ?? null,
            actorType: "staff",
            actorStaffId: actor.staffId,
            actorLabel: actor.email,
          });

          if (input.notifyCustomer !== false && input.status !== existing.status) {
            const emailVars = {
              customerName: order.customerName,
              orderNumber: order.orderNumber,
              courierCompanyName: saved!.courierCompanyName,
              trackingNumber: saved!.trackingNumber,
              trackingUrl: saved!.trackingUrl,
              dispatchDate: saved!.dispatchDate
                ? saved!.dispatchDate.toLocaleDateString(
                    order.currencyCode?.trim().toUpperCase() === "INR"
                      ? "en-IN"
                      : "en-US",
                    {
                      dateStyle: "medium",
                    },
                  )
                : null,
              estimatedDeliveryDate: saved!.estimatedDeliveryDate,
            };

            if (input.status === "shipped") {
              queuedEmailIds.push(
                await this.notificationsService.recordEmailEventTx(tx, {
                  idempotencyKey: `shipment:shipped:${saved!.id}`,
                  templateKey: "order_shipped",
                  category: "transactional",
                  recipientEmail: order.customerEmail,
                  recipientName: order.customerName,
                  customerId: order.customerId,
                  orderId: order.id,
                  shipmentId: saved!.id,
                  variables: emailVars,
                }),
              );
            } else if (input.status === "delivered") {
              queuedEmailIds.push(
                await this.notificationsService.recordEmailEventTx(tx, {
                  idempotencyKey: `shipment:delivered:${saved!.id}`,
                  templateKey: "order_delivered",
                  category: "transactional",
                  recipientEmail: order.customerEmail,
                  recipientName: order.customerName,
                  customerId: order.customerId,
                  orderId: order.id,
                  shipmentId: saved!.id,
                  variables: emailVars,
                }),
              );
            }
          }
        }

        await this.auditService.record(
          {
            actor,
            action: "shipment.status",
            entityType: "shipment",
            entityId: existing.id,
            summary: `${existing.shipmentCode}: ${existing.status} -> ${input.status}`,
          },
          tx,
        );

        return { updatedRow: saved!, emailIds: queuedEmailIds };
      },
    );

    await this.notificationsService.dispatchOutboxAfterCommit(emailIds);
    return this.getAdminShipmentById(updatedRow.id);
  }

  async listAdminShipments(query: AdminShipmentsQueryInput) {
    const conditions = [];
    if (query.status) {
      conditions.push(eq(shipments.status, query.status));
    }
    if (query.orderId) {
      conditions.push(eq(shipments.orderId, query.orderId));
    }
    if (query.q) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(
          ilike(shipments.shipmentCode, pattern),
          ilike(shipments.courierCompanyName, pattern),
          ilike(shipments.trackingNumber, pattern),
          ilike(orders.orderNumber, pattern),
          ilike(orders.customerName, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [rows, totalRows] = await Promise.all([
      this.dbService.db
        .select({ shipment: shipments })
        .from(shipments)
        .innerJoin(orders, eq(shipments.orderId, orders.id))
        .where(whereClause)
        .orderBy(desc(shipments.createdAt))
        .limit(query.limit)
        .offset(offset),
      this.dbService.db
        .select({ count: sql<number>`count(*)::int` })
        .from(shipments)
        .innerJoin(orders, eq(shipments.orderId, orders.id))
        .where(whereClause),
    ]);

    const hydrated = await this.hydrateAdminShipments(
      rows.map((r) => r.shipment),
    );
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

  async listOrderShipmentsForAdmin(orderId: string): Promise<ShipmentAdminDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(shipments)
      .where(eq(shipments.orderId, orderId))
      .orderBy(asc(shipments.createdAt));
    return this.hydrateAdminShipments(rows);
  }

  async getAdminShipmentById(shipmentId: string): Promise<ShipmentAdminDto> {
    const [row] = await this.dbService.db
      .select()
      .from(shipments)
      .where(eq(shipments.id, shipmentId))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "SHIPMENT_NOT_FOUND",
        message: "Shipment not found",
      });
    }

    const list = await this.hydrateAdminShipments([row]);
    return list[0]!;
  }

  async listOrderShipmentsForCustomer(
    owner: StoreOwnerContext | null,
    orderIdOrNumber: string,
  ): Promise<ShipmentPublicDto[]> {
    if (!owner) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Authentication or active order session required",
      });
    }

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        orderIdOrNumber.trim(),
      );
    const refCond = isUuid
      ? eq(orders.id, orderIdOrNumber.trim())
      : eq(orders.orderNumber, orderIdOrNumber.trim().toUpperCase());

    const ownerCond =
      owner.kind === "customer"
        ? eq(orders.customerId, owner.customerId)
        : eq(orders.guestTokenHash, owner.guestTokenHash);

    const [orderRow] = await this.dbService.db
      .select()
      .from(orders)
      .where(and(refCond, ownerCond))
      .limit(1);

    if (!orderRow) {
      throw new NotFoundException({
        code: "ORDER_NOT_FOUND",
        message: "Order not found for current customer session",
      });
    }

    const rows = await this.dbService.db
      .select()
      .from(shipments)
      .where(eq(shipments.orderId, orderRow.id))
      .orderBy(asc(shipments.createdAt));

    const adminDtos = await this.hydrateAdminShipments(rows);
    return adminDtos.map((d) => this.toPublicDto(d));
  }

  async getPublicShipmentsByOrderIds(
    orderIds: string[],
    db: DrizzleDb = this.dbService.db,
  ): Promise<Map<string, ShipmentPublicDto[]>> {
    const map = new Map<string, ShipmentPublicDto[]>();
    if (orderIds.length === 0) return map;

    const rows = await db
      .select()
      .from(shipments)
      .where(inArray(shipments.orderId, orderIds))
      .orderBy(asc(shipments.createdAt));

    if (rows.length === 0) return map;
    const hydrated = await this.hydrateAdminShipments(rows, db);
    for (const s of hydrated) {
      const list = map.get(s.orderId) ?? [];
      list.push(this.toPublicDto(s));
      map.set(s.orderId, list);
    }
    return map;
  }

  async getAdminShipmentsByOrderIds(
    orderIds: string[],
    db: DrizzleDb = this.dbService.db,
  ): Promise<Map<string, ShipmentAdminDto[]>> {
    const map = new Map<string, ShipmentAdminDto[]>();
    if (orderIds.length === 0) return map;

    const rows = await db
      .select()
      .from(shipments)
      .where(inArray(shipments.orderId, orderIds))
      .orderBy(asc(shipments.createdAt));

    if (rows.length === 0) return map;
    const hydrated = await this.hydrateAdminShipments(rows, db);
    for (const s of hydrated) {
      const list = map.get(s.orderId) ?? [];
      list.push(s);
      map.set(s.orderId, list);
    }
    return map;
  }

  toPublicDto(admin: ShipmentAdminDto): ShipmentPublicDto {
    const {
      customerName: _cn,
      customerEmail: _ce,
      destination: _dest,
      internalNotes: _inotes,
      createdByStaffId: _cbs,
      createdByLabel: _cbl,
      updatedByStaffId: _ubs,
      updatedByLabel: _ubl,
      history,
      ...rest
    } = admin;

    return {
      ...rest,
      history: history.map<ShipmentEventPublicDto>((h) => ({
        id: h.id,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        location: h.location,
        customerNote: h.customerNote,
        eventAt: h.eventAt,
        createdAt: h.createdAt,
      })),
    };
  }

  private async hydrateAdminShipments(
    rows: Array<typeof shipments.$inferSelect>,
    db: DrizzleDb = this.dbService.db,
  ): Promise<ShipmentAdminDto[]> {
    if (rows.length === 0) return [];
    const orderIds = [...new Set(rows.map((r) => r.orderId))];
    const shipmentIds = rows.map((r) => r.id);

    const orderRows = await db
      .select()
      .from(orders)
      .where(inArray(orders.id, orderIds));
    const addrRows = await db
      .select()
      .from(orderAddresses)
      .where(inArray(orderAddresses.orderId, orderIds));
    const histRows = await db
      .select()
      .from(shipmentHistory)
      .where(inArray(shipmentHistory.shipmentId, shipmentIds))
      .orderBy(asc(shipmentHistory.eventAt));

    const orderById = new Map(orderRows.map((o) => [o.id, o]));
    const addrByOrderId = new Map(addrRows.map((a) => [a.orderId, a]));
    const histByShipment = new Map<string, ShipmentEventAdminDto[]>();

    for (const h of histRows) {
      const list = histByShipment.get(h.shipmentId) ?? [];
      list.push({
        id: h.id,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        location: h.location,
        customerNote: h.customerNote,
        internalNote: h.internalNote,
        changesJson: h.changesJson,
        actorStaffId: h.actorStaffId,
        actorLabel: h.actorLabel,
        eventAt: h.eventAt.toISOString(),
        createdAt: h.createdAt.toISOString(),
      });
      histByShipment.set(h.shipmentId, list);
    }

    return rows.map((r) => {
      const ord = orderById.get(r.orderId);
      const addr = addrByOrderId.get(r.orderId);
      const countryCode = (addr?.countryCode || "IN").trim().toUpperCase();
      const countryName = addr?.country?.trim() || "India";
      const destination = addr
        ? countryCode !== "IN"
          ? `${addr.city}, ${addr.state}${addr.pincode ? ` – ${addr.pincode}` : ""}, ${countryName}`
          : `${addr.city}, ${addr.state} – ${addr.pincode}`
        : "India";

      return {
        id: r.id,
        shipmentCode: r.shipmentCode,
        orderId: r.orderId,
        orderNumber: ord?.orderNumber ?? r.orderId,
        customerName: ord?.customerName ?? "Customer",
        customerEmail: ord?.customerEmail ?? "",
        destination,
        courierCompanyName: r.courierCompanyName,
        trackingNumber: r.trackingNumber,
        trackingUrl: r.trackingUrl,
        status: r.status,
        dispatchDate: r.dispatchDate ? r.dispatchDate.toISOString() : null,
        estimatedDeliveryDate: r.estimatedDeliveryDate ?? null,
        deliveredAt: r.deliveredAt ? r.deliveredAt.toISOString() : null,
        itemIds: r.itemIdsJson ?? null,
        internalNotes: r.internalNotes,
        createdByStaffId: r.createdByStaffId,
        createdByLabel: r.createdByLabel,
        updatedByStaffId: r.updatedByStaffId,
        updatedByLabel: r.updatedByLabel,
        history: histByShipment.get(r.id) ?? [],
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }
}

