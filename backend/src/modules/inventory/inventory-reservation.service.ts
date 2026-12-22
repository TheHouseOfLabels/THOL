import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type {
  CreateReservationInput,
  InventoryReservationsQueryInput,
  StockReservationAdminDto,
} from "@thol/contracts";
import { and, asc, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import type { PoolClient } from "pg";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  inventoryBalances,
  inventoryMovements,
  products,
  productVariants,
  stockReservations,
} from "../../database/schema";
import { InventoryQueueService } from "./inventory-queue.service";
import { InventoryService } from "./inventory.service";

@Injectable()
export class InventoryReservationService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly inventoryService: InventoryService,
    private readonly inventoryQueueService: InventoryQueueService,
  ) {}

  async listReservations(query: InventoryReservationsQueryInput): Promise<{
    items: StockReservationAdminDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const conditions = [];
    if (query.status) {
      conditions.push(eq(stockReservations.status, query.status));
    }
    if (query.variantId) {
      conditions.push(eq(stockReservations.variantId, query.variantId));
    }
    if (query.cartId) {
      conditions.push(eq(stockReservations.cartId, query.cartId));
    }

    const rows = await this.dbService.db
      .select({
        reservation: stockReservations,
        sku: productVariants.sku,
        productName: products.name,
      })
      .from(stockReservations)
      .innerJoin(products, eq(stockReservations.productId, products.id))
      .innerJoin(
        productVariants,
        eq(stockReservations.variantId, productVariants.id),
      )
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(stockReservations.createdAt));

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    const offset = (query.page - 1) * query.limit;

    return {
      items: rows.slice(offset, offset + query.limit).map((r) => ({
        id: r.reservation.id,
        reservationGroupId: r.reservation.reservationGroupId,
        variantId: r.reservation.variantId,
        sku: r.sku,
        productId: r.reservation.productId,
        productName: r.productName,
        quantity: r.reservation.quantity,
        customerId: r.reservation.customerId,
        cartId: r.reservation.cartId,
        checkoutReference: r.reservation.checkoutReference,
        idempotencyKey: r.reservation.idempotencyKey,
        status: r.reservation.status,
        failureReason: r.reservation.failureReason,
        expiresAt: r.reservation.expiresAt.toISOString(),
        createdAt: r.reservation.createdAt.toISOString(),
        releasedAt: r.reservation.releasedAt
          ? r.reservation.releasedAt.toISOString()
          : null,
        consumedAt: r.reservation.consumedAt
          ? r.reservation.consumedAt.toISOString()
          : null,
      })),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  /**
   * Atomically creates reservations using sorted variant-ID PostgreSQL row locks (`FOR UPDATE`)
   * to prevent double-selling and eliminate AB-BA deadlocks under concurrent load.
   */
  async createReservations(input: CreateReservationInput & {
    actorLabel?: string;
    ttlSecondsOverride?: number;
  }): Promise<{
    idempotent: boolean;
    reservationGroupId: string;
    expiresAt: string;
    reservations: Array<typeof stockReservations.$inferSelect>;
  }> {
    // Aggregate duplicate variant quantities cleanly and sort ascending for global lock order
    const aggregated = new Map<string, number>();
    for (const item of input.items) {
      aggregated.set(
        item.variantId,
        (aggregated.get(item.variantId) ?? 0) + item.quantity,
      );
    }
    const sortedVariantIds = Array.from(aggregated.keys()).sort((a, b) =>
      a.localeCompare(b),
    );

    const policy = await this.inventoryService.getStoreInventoryPolicy();
    const ttlSeconds =
      input.ttlSecondsOverride ?? policy.reservationTtlSeconds ?? 900;

    const committed = await this.dbService.withTransaction(
      async (tx, rawClient) => {
        // Serialize identical concurrent requests by caller idempotencyKey
        await rawClient.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`res-create:${input.idempotencyKey}`],
        );

        const existingGroup = await tx
          .select()
          .from(stockReservations)
          .where(eq(stockReservations.idempotencyKey, input.idempotencyKey))
          .orderBy(asc(stockReservations.variantId));

        if (existingGroup.length > 0) {
          return {
            idempotent: true,
            reservationGroupId: existingGroup[0]!.reservationGroupId,
            expiresAt: existingGroup[0]!.expiresAt,
            reservations: existingGroup,
          };
        }

        // Lock inventory balance rows strictly in sorted ascending variantId order
        const lockedBalances = await tx
          .select()
          .from(inventoryBalances)
          .where(inArray(inventoryBalances.variantId, sortedVariantIds))
          .orderBy(asc(inventoryBalances.variantId))
          .for("update");

        const balanceMap = new Map(
          lockedBalances.map((b) => [b.variantId, b]),
        );

        const variantRows = await tx
          .select({
            variant: productVariants,
            product: products,
          })
          .from(productVariants)
          .innerJoin(products, eq(productVariants.productId, products.id))
          .where(inArray(productVariants.id, sortedVariantIds));

        const variantMap = new Map(
          variantRows.map((v) => [v.variant.id, v]),
        );

        const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
        const now = new Date();
        const groupId = randomUUID();
        const createdRows: Array<typeof stockReservations.$inferSelect> = [];

        for (const variantId of sortedVariantIds) {
          const requestedQty = aggregated.get(variantId)!;
          const vInfo = variantMap.get(variantId);
          const bal = balanceMap.get(variantId);

          if (
            !vInfo ||
            vInfo.product.status !== "active" ||
            vInfo.product.deletedAt !== null ||
            vInfo.variant.status !== "active" ||
            vInfo.variant.deletedAt !== null
          ) {
            throw new ConflictException({
              code: "CONFLICT",
              message: `Variant ${variantId} is not published or active for reservation.`,
            });
          }

          if (!bal || bal.verificationStatus !== "verified") {
            throw new ConflictException({
              code: "CONFLICT",
              message: `SKU '${vInfo.variant.sku}' has unverified physical inventory and cannot be reserved.`,
            });
          }

          if (bal.comingSoon) {
            throw new ConflictException({
              code: "CONFLICT",
              message: `SKU '${vInfo.variant.sku}' is marked coming soon and cannot be reserved.`,
            });
          }

          if (!bal.isTracked && vInfo.variant.isCustomTailoring) {
            continue;
          }

          const prevOnHand = bal.onHandQty;
          const prevReserved = bal.reservedQty;
          const prevAvailable = prevOnHand - prevReserved;

          if (prevAvailable < requestedQty) {
            throw new ConflictException({
              code: "CONFLICT",
              message: `Insufficient stock for SKU '${vInfo.variant.sku}': requested ${requestedQty}, available ${prevAvailable}.`,
            });
          }

          const nextReserved = prevReserved + requestedQty;
          const nextAvailable = prevOnHand - nextReserved;

          await tx
            .update(inventoryBalances)
            .set({
              reservedQty: nextReserved,
              version: bal.version + 1,
              lastStockUpdateAt: now,
              updatedAt: now,
            })
            .where(eq(inventoryBalances.variantId, variantId));

          const [resRow] = await tx
            .insert(stockReservations)
            .values({
              reservationGroupId: groupId,
              variantId,
              productId: vInfo.product.id,
              quantity: requestedQty,
              customerId: input.customerId ?? null,
              cartId: input.cartId ?? null,
              checkoutReference: input.checkoutReference ?? null,
              idempotencyKey: input.idempotencyKey,
              status: "active",
              expiresAt,
            })
            .returning();

          await tx.insert(inventoryMovements).values({
            productId: vInfo.product.id,
            variantId,
            movementType: "reservation",
            quantityChange: -requestedQty,
            previousBalance: prevAvailable,
            resultingBalance: nextAvailable,
            previousOnHand: prevOnHand,
            resultingOnHand: prevOnHand,
            previousReserved: prevReserved,
            resultingReserved: nextReserved,
            reason: `Stock reserved (${ttlSeconds}s TTL hold)`,
            referenceType: "reservation",
            referenceId: resRow!.id,
            idempotencyKey: `res:${resRow!.id}`,
            actorType: input.customerId ? "customer" : "system",
            actorLabel: input.actorLabel ?? input.checkoutReference ?? "checkout",
          });

          createdRows.push(resRow!);
        }

        return {
          idempotent: false,
          reservationGroupId: groupId,
          expiresAt,
          reservations: createdRows,
        };
      },
    );

    if (!committed.idempotent) {
      const delayMs = Math.max(
        1000,
        committed.expiresAt.getTime() - Date.now(),
      );
      for (const row of committed.reservations) {
        await this.inventoryQueueService.enqueueReservationExpiry(
          row.id,
          delayMs,
        );
      }
    }

    return {
      ...committed,
      expiresAt: committed.expiresAt.toISOString(),
    };
  }

  /**
   * Releases an active reservation back to available stock safely (idempotent).
   */
  async releaseReservation(
    reservationId: string,
    reason = "Reservation released",
    actorLabel = "system",
  ): Promise<{ released: boolean; status: string }> {
    return this.dbService.withTransaction(async (tx) => {
      const [resRow] = await tx
        .select()
        .from(stockReservations)
        .where(eq(stockReservations.id, reservationId))
        .for("update");

      if (!resRow) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Stock reservation not found",
        });
      }

      if (resRow.status !== "active") {
        return { released: false, status: resRow.status };
      }

      const [bal] = await tx
        .select()
        .from(inventoryBalances)
        .where(eq(inventoryBalances.variantId, resRow.variantId))
        .for("update");

      if (!bal) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Inventory balance not found",
        });
      }

      const prevReserved = bal.reservedQty;
      const prevAvailable = bal.onHandQty - prevReserved;
      const nextReserved = Math.max(0, prevReserved - resRow.quantity);
      const nextAvailable = bal.onHandQty - nextReserved;
      const now = new Date();

      await tx
        .update(inventoryBalances)
        .set({
          reservedQty: nextReserved,
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, resRow.variantId));

      await tx
        .update(stockReservations)
        .set({
          status: "released",
          releasedAt: now,
        })
        .where(eq(stockReservations.id, resRow.id));

      await tx
        .insert(inventoryMovements)
        .values({
          productId: resRow.productId,
          variantId: resRow.variantId,
          movementType: "reservation_release",
          quantityChange: resRow.quantity,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: bal.onHandQty,
          resultingOnHand: bal.onHandQty,
          previousReserved: prevReserved,
          resultingReserved: nextReserved,
          reason,
          referenceType: "reservation",
          referenceId: resRow.id,
          idempotencyKey: `rel:${resRow.id}`,
          actorType: "system",
          actorLabel,
        })
        .onConflictDoNothing();

      return { released: true, status: "released" };
    });
  }

  /**
   * Transitions an active reservation into a confirmed physical sale deduction (for Phase 4.3 Order confirmation).
   */
  async consumeReservation(
    reservationId: string,
    orderReference: string,
    actorLabel = "checkout",
  ): Promise<{ consumed: boolean; status: string }> {
    return this.dbService.withTransaction(async (tx) => {
      const [resRow] = await tx
        .select()
        .from(stockReservations)
        .where(eq(stockReservations.id, reservationId))
        .for("update");

      if (!resRow) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Stock reservation not found",
        });
      }

      if (resRow.status === "consumed") {
        return { consumed: false, status: "consumed" };
      }
      if (resRow.status !== "active") {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Cannot consume reservation ${resRow.id}: status is '${resRow.status}'`,
        });
      }

      const [bal] = await tx
        .select()
        .from(inventoryBalances)
        .where(eq(inventoryBalances.variantId, resRow.variantId))
        .for("update");

      if (!bal) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Inventory balance not found",
        });
      }

      const prevOnHand = bal.onHandQty;
      const prevReserved = bal.reservedQty;
      const prevAvailable = prevOnHand - prevReserved;
      const nextOnHand = prevOnHand - resRow.quantity;
      const nextReserved = prevReserved - resRow.quantity;
      const nextAvailable = nextOnHand - nextReserved;
      const now = new Date();

      await tx
        .update(inventoryBalances)
        .set({
          onHandQty: nextOnHand,
          reservedQty: nextReserved,
          soldQty: bal.soldQty + resRow.quantity,
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, resRow.variantId));

      await tx
        .update(stockReservations)
        .set({
          status: "consumed",
          checkoutReference: orderReference,
          consumedAt: now,
        })
        .where(eq(stockReservations.id, resRow.id));

      await tx
        .insert(inventoryMovements)
        .values({
          productId: resRow.productId,
          variantId: resRow.variantId,
          movementType: "sale",
          quantityChange: -resRow.quantity,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: prevOnHand,
          resultingOnHand: nextOnHand,
          previousReserved: prevReserved,
          resultingReserved: nextReserved,
          reason: `Reservation committed to order ${orderReference}`,
          referenceType: "order",
          referenceId: orderReference,
          idempotencyKey: `sale:${resRow.id}`,
          actorType: "system",
          actorLabel,
        })
        .onConflictDoNothing();

      return { consumed: true, status: "consumed" };
    });
  }

  /**
   * Idempotent single-reservation expiry worker handler.
   * Safe under duplicate BullMQ deliveries or overlap with the periodic DB sweep.
   */
  async expireReservationById(
    reservationId: string,
  ): Promise<{ expired: boolean; status: string }> {
    return this.dbService.withTransaction(async (tx) => {
      const [resRow] = await tx
        .select()
        .from(stockReservations)
        .where(eq(stockReservations.id, reservationId))
        .for("update");

      if (!resRow) {
        return { expired: false, status: "not_found" };
      }
      if (resRow.status !== "active") {
        return { expired: false, status: resRow.status };
      }
      if (resRow.expiresAt.getTime() > Date.now()) {
        return { expired: false, status: "active_not_expired" };
      }

      const [bal] = await tx
        .select()
        .from(inventoryBalances)
        .where(eq(inventoryBalances.variantId, resRow.variantId))
        .for("update");

      if (!bal) {
        return { expired: false, status: "balance_missing" };
      }

      const prevReserved = bal.reservedQty;
      const prevAvailable = bal.onHandQty - prevReserved;
      const nextReserved = Math.max(0, prevReserved - resRow.quantity);
      const nextAvailable = bal.onHandQty - nextReserved;
      const now = new Date();

      await tx
        .update(inventoryBalances)
        .set({
          reservedQty: nextReserved,
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, resRow.variantId));

      await tx
        .update(stockReservations)
        .set({
          status: "expired",
          releasedAt: now,
        })
        .where(eq(stockReservations.id, resRow.id));

      await tx
        .insert(inventoryMovements)
        .values({
          productId: resRow.productId,
          variantId: resRow.variantId,
          movementType: "reservation_release",
          quantityChange: resRow.quantity,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: bal.onHandQty,
          resultingOnHand: bal.onHandQty,
          previousReserved: prevReserved,
          resultingReserved: nextReserved,
          reason: "Reservation TTL expired — reserved hold released automatically",
          referenceType: "reservation",
          referenceId: resRow.id,
          idempotencyKey: `exp:${resRow.id}`,
          actorType: "system",
          actorLabel: "reservation-expiry-worker",
        })
        .onConflictDoNothing();

      await this.releaseCouponsForExpiredGroupsTx(tx, [
        resRow.reservationGroupId,
      ]);

      return { expired: true, status: "expired" };
    });
  }

  /**
   * Releases coupon redemptions for expired unpaid online orders without importing
   * CouponsService (avoids circular module dependencies).
   */
  private async releaseCouponsForExpiredGroupsTx(
    tx: DrizzleDb,
    reservationGroupIds: string[],
  ): Promise<void> {
    const uniqueGroupIds = Array.from(new Set(reservationGroupIds.filter(Boolean)));
    if (uniqueGroupIds.length === 0) return;

    for (const groupId of uniqueGroupIds) {
      const remaining = await tx.execute(sql`
        SELECT 1 FROM stock_reservations
        WHERE reservation_group_id = ${groupId}
          AND status IN ('active', 'consumed')
        LIMIT 1
      `);
      if (remaining.rows.length > 0) continue;

      const unpaidOrders = await tx.execute<{ id: string }>(sql`
        SELECT id FROM orders
        WHERE reservation_group_id = ${groupId}
          AND order_status = 'pending'
          AND payment_method <> 'cod'
          AND payment_status IN ('pending', 'initiated', 'failed')
      `);

      for (const ord of unpaidOrders.rows) {
        const released = await tx.execute<{ coupon_id: string }>(sql`
          UPDATE coupon_redemptions
          SET released_at = NOW()
          WHERE order_id = ${ord.id}
            AND released_at IS NULL
          RETURNING coupon_id
        `);
        for (const rel of released.rows) {
          await tx.execute(sql`
            UPDATE coupons
            SET times_used = GREATEST(0, times_used - 1),
                updated_at = NOW()
            WHERE id = ${rel.coupon_id}
          `);
        }
      }
    }
  }

  /**
   * Authoritative PostgreSQL sweep for expired active reservations.
   * Uses SKIP LOCKED + sorted variant locking so Redis failures never strand held stock.
   */
  async sweepExpiredReservations(
    batchSize = 100,
  ): Promise<{ expiredCount: number; releasedUnits: number }> {
    return this.dbService.withTransaction(async (tx, rawClient) => {
      const expiredResult = await rawClient.query<{
        id: string;
        reservation_group_id: string;
        variant_id: string;
        product_id: string;
        quantity: number;
      }>(
        `
        SELECT id, reservation_group_id, variant_id, product_id, quantity
        FROM stock_reservations
        WHERE status = 'active' AND expires_at <= NOW()
        ORDER BY variant_id ASC, id ASC
        LIMIT $1
        FOR UPDATE SKIP LOCKED
        `,
        [batchSize],
      );

      if (expiredResult.rows.length === 0) {
        return { expiredCount: 0, releasedUnits: 0 };
      }

      const sortedVariantIds = Array.from(
        new Set(expiredResult.rows.map((r) => r.variant_id)),
      ).sort((a, b) => a.localeCompare(b));

      const lockedBalances = await tx
        .select()
        .from(inventoryBalances)
        .where(inArray(inventoryBalances.variantId, sortedVariantIds))
        .orderBy(asc(inventoryBalances.variantId))
        .for("update");

      const runningBalance = new Map(
        lockedBalances.map((b) => [
          b.variantId,
          { onHandQty: b.onHandQty, reservedQty: b.reservedQty, version: b.version },
        ]),
      );

      const now = new Date();
      let releasedUnits = 0;

      for (const row of expiredResult.rows) {
        const bal = runningBalance.get(row.variant_id);
        if (!bal) continue;

        const prevReserved = bal.reservedQty;
        const prevAvailable = bal.onHandQty - prevReserved;
        const nextReserved = Math.max(0, prevReserved - row.quantity);
        const nextAvailable = bal.onHandQty - nextReserved;

        bal.reservedQty = nextReserved;
        bal.version += 1;
        releasedUnits += row.quantity;

        await tx
          .update(stockReservations)
          .set({
            status: "expired",
            releasedAt: now,
          })
          .where(eq(stockReservations.id, row.id));

        await tx
          .insert(inventoryMovements)
          .values({
            productId: row.product_id,
            variantId: row.variant_id,
            movementType: "reservation_release",
            quantityChange: row.quantity,
            previousBalance: prevAvailable,
            resultingBalance: nextAvailable,
            previousOnHand: bal.onHandQty,
            resultingOnHand: bal.onHandQty,
            previousReserved: prevReserved,
            resultingReserved: nextReserved,
            reason: "Periodic DB sweep expired unclaimed stock reservation",
            referenceType: "expiry_sweep",
            referenceId: row.id,
            idempotencyKey: `exp:${row.id}`,
            actorType: "system",
            actorLabel: "db-expiry-sweep",
          })
          .onConflictDoNothing();
      }

      for (const variantId of sortedVariantIds) {
        const bal = runningBalance.get(variantId);
        if (!bal) continue;
        await tx
          .update(inventoryBalances)
          .set({
            reservedQty: bal.reservedQty,
            version: bal.version,
            lastStockUpdateAt: now,
            updatedAt: now,
          })
          .where(eq(inventoryBalances.variantId, variantId));
      }

      await this.releaseCouponsForExpiredGroupsTx(
        tx,
        expiredResult.rows.map((r) => r.reservation_group_id),
      );

      return {
        expiredCount: expiredResult.rows.length,
        releasedUnits,
      };
    });
  }

  /**
   * Transaction-composable stock reservation helper for atomic Checkout Order creation.
   * Locks inventory rows in sorted ascending variantId order to eliminate AB-BA deadlocks.
   */
  async createReservationsInTx(
    tx: DrizzleDb,
    rawClient: PoolClient,
    input: CreateReservationInput & {
      actorLabel?: string;
      ttlSecondsOverride?: number;
    },
  ): Promise<{
    idempotent: boolean;
    reservationGroupId: string;
    expiresAt: Date;
    reservations: Array<typeof stockReservations.$inferSelect>;
  }> {
    const aggregated = new Map<string, number>();
    for (const item of input.items) {
      aggregated.set(
        item.variantId,
        (aggregated.get(item.variantId) ?? 0) + item.quantity,
      );
    }
    const sortedVariantIds = Array.from(aggregated.keys()).sort((a, b) =>
      a.localeCompare(b),
    );
    if (sortedVariantIds.length === 0) {
      throw new ConflictException({
        code: "EMPTY_RESERVATION",
        message: "At least one variant is required to reserve inventory",
      });
    }

    const policy = await this.inventoryService.getStoreInventoryPolicy(tx);
    const ttlSeconds =
      input.ttlSecondsOverride ?? policy.reservationTtlSeconds ?? 900;

    await rawClient.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`res-create:${input.idempotencyKey}`],
    );

    const existingGroup = await tx
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.idempotencyKey, input.idempotencyKey))
      .orderBy(asc(stockReservations.variantId));

    if (existingGroup.length > 0) {
      return {
        idempotent: true,
        reservationGroupId: existingGroup[0]!.reservationGroupId,
        expiresAt: existingGroup[0]!.expiresAt,
        reservations: existingGroup,
      };
    }

    const lockedBalances = await tx
      .select()
      .from(inventoryBalances)
      .where(inArray(inventoryBalances.variantId, sortedVariantIds))
      .orderBy(asc(inventoryBalances.variantId))
      .for("update");

    const balanceMap = new Map(lockedBalances.map((b) => [b.variantId, b]));
    const variantRows = await tx
      .select({ variant: productVariants, product: products })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(inArray(productVariants.id, sortedVariantIds));
    const variantMap = new Map(variantRows.map((v) => [v.variant.id, v]));

    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const now = new Date();
    const groupId = randomUUID();
    const createdRows: Array<typeof stockReservations.$inferSelect> = [];

    for (const variantId of sortedVariantIds) {
      const requestedQty = aggregated.get(variantId)!;
      const vInfo = variantMap.get(variantId);
      const bal = balanceMap.get(variantId);

      if (
        !vInfo ||
        vInfo.product.status !== "active" ||
        vInfo.product.deletedAt !== null ||
        vInfo.variant.status !== "active" ||
        vInfo.variant.deletedAt !== null
      ) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Variant ${variantId} is not published or active for reservation.`,
        });
      }

      if (!bal || bal.verificationStatus !== "verified") {
        throw new ConflictException({
          code: "CONFLICT",
          message: `SKU '${vInfo.variant.sku}' has unverified physical inventory and cannot be reserved.`,
        });
      }

      if (bal.comingSoon) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `SKU '${vInfo.variant.sku}' is marked coming soon and cannot be reserved.`,
        });
      }

      if (!bal.isTracked && vInfo.variant.isCustomTailoring) {
        continue;
      }

      const prevOnHand = bal.onHandQty;
      const prevReserved = bal.reservedQty;
      const prevAvailable = prevOnHand - prevReserved;
      if (prevAvailable < requestedQty) {
        throw new ConflictException({
          code: "INSUFFICIENT_STOCK",
          message: `Insufficient stock for SKU '${vInfo.variant.sku}': requested ${requestedQty}, available ${prevAvailable}.`,
        });
      }

      const nextReserved = prevReserved + requestedQty;
      const nextAvailable = prevOnHand - nextReserved;

      await tx
        .update(inventoryBalances)
        .set({
          reservedQty: nextReserved,
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, variantId));

      const [resRow] = await tx
        .insert(stockReservations)
        .values({
          reservationGroupId: groupId,
          variantId,
          productId: vInfo.product.id,
          quantity: requestedQty,
          customerId: input.customerId ?? null,
          cartId: input.cartId ?? null,
          checkoutReference: input.checkoutReference ?? null,
          idempotencyKey: input.idempotencyKey,
          status: "active",
          expiresAt,
        })
        .returning();

      await tx.insert(inventoryMovements).values({
        productId: vInfo.product.id,
        variantId,
        movementType: "reservation",
        quantityChange: -requestedQty,
        previousBalance: prevAvailable,
        resultingBalance: nextAvailable,
        previousOnHand: prevOnHand,
        resultingOnHand: prevOnHand,
        previousReserved: prevReserved,
        resultingReserved: nextReserved,
        reason: `Stock reserved (${ttlSeconds}s TTL hold)`,
        referenceType: "reservation",
        referenceId: resRow!.id,
        idempotencyKey: `res:${resRow!.id}`,
        actorType: input.customerId ? "customer" : "system",
        actorLabel: input.actorLabel ?? input.checkoutReference ?? "checkout",
      });

      createdRows.push(resRow!);
    }

    return {
      idempotent: false,
      reservationGroupId: groupId,
      expiresAt,
      reservations: createdRows,
    };
  }

  async enqueueGroupExpiries(
    reservationRows: Array<typeof stockReservations.$inferSelect>,
    expiresAt: Date,
  ): Promise<void> {
    const delayMs = Math.max(1000, expiresAt.getTime() - Date.now());
    for (const row of reservationRows) {
      await this.inventoryQueueService.enqueueReservationExpiry(row.id, delayMs);
    }
  }

  /**
   * Consumes all active reservations in a reservation group inside an active DB transaction.
   * Returns `{ status: 'consumed' | 'expired_or_missing' | 'already_consumed' }` cleanly so
   * payment verification can run late-capture recovery when reservations expired before capture.
   */
  async consumeGroupInTx(
    tx: DrizzleDb,
    reservationGroupId: string,
    orderReference: string,
    actorLabel = "payment-capture",
  ): Promise<{
    outcome: "consumed" | "already_consumed" | "expired_or_released" | "empty";
    reservations: Array<typeof stockReservations.$inferSelect>;
  }> {
    const resRows = await tx
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.reservationGroupId, reservationGroupId))
      .orderBy(asc(stockReservations.variantId))
      .for("update");

    if (resRows.length === 0) {
      return { outcome: "empty", reservations: [] };
    }

    if (resRows.every((r) => r.status === "consumed")) {
      return { outcome: "already_consumed", reservations: resRows };
    }

    const now = new Date();
    const hasExpiredOrReleased = resRows.some(
      (r) =>
        r.status === "expired" ||
        r.status === "released" ||
        r.status === "failed" ||
        (r.status === "active" && r.expiresAt <= now),
    );
    if (hasExpiredOrReleased) {
      return { outcome: "expired_or_released", reservations: resRows };
    }

    const sortedVariantIds = Array.from(
      new Set(resRows.map((r) => r.variantId)),
    ).sort((a, b) => a.localeCompare(b));

    const balances = await tx
      .select()
      .from(inventoryBalances)
      .where(inArray(inventoryBalances.variantId, sortedVariantIds))
      .orderBy(asc(inventoryBalances.variantId))
      .for("update");
    const balMap = new Map(balances.map((b) => [b.variantId, b]));

    for (const resRow of resRows) {
      if (resRow.status !== "active") continue;
      const bal = balMap.get(resRow.variantId);
      if (!bal) {
        return { outcome: "expired_or_released", reservations: resRows };
      }

      const prevOnHand = bal.onHandQty;
      const prevReserved = bal.reservedQty;
      const prevAvailable = prevOnHand - prevReserved;
      const nextOnHand = prevOnHand - resRow.quantity;
      const nextReserved = prevReserved - resRow.quantity;
      const nextAvailable = nextOnHand - nextReserved;

      await tx
        .update(inventoryBalances)
        .set({
          onHandQty: nextOnHand,
          reservedQty: nextReserved,
          soldQty: bal.soldQty + resRow.quantity,
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, resRow.variantId));

      bal.onHandQty = nextOnHand;
      bal.reservedQty = nextReserved;
      bal.soldQty += resRow.quantity;
      bal.version += 1;

      await tx
        .update(stockReservations)
        .set({
          status: "consumed",
          checkoutReference: orderReference,
          consumedAt: now,
        })
        .where(eq(stockReservations.id, resRow.id));

      await tx
        .insert(inventoryMovements)
        .values({
          productId: resRow.productId,
          variantId: resRow.variantId,
          movementType: "sale",
          quantityChange: -resRow.quantity,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: prevOnHand,
          resultingOnHand: nextOnHand,
          previousReserved: prevReserved,
          resultingReserved: nextReserved,
          reason: `Reservation committed to order ${orderReference}`,
          referenceType: "order",
          referenceId: orderReference,
          idempotencyKey: `sale:${resRow.id}`,
          actorType: "system",
          actorLabel,
        })
        .onConflictDoNothing();
    }

    return { outcome: "consumed", reservations: resRows };
  }

  /**
   * Releases any still-active reservations in a group inside an active transaction.
   */
  async releaseGroupInTx(
    tx: DrizzleDb,
    reservationGroupId: string,
    reason: string,
    actorLabel = "order-cancel",
  ): Promise<void> {
    const resRows = await tx
      .select()
      .from(stockReservations)
      .where(eq(stockReservations.reservationGroupId, reservationGroupId))
      .orderBy(asc(stockReservations.variantId))
      .for("update");

    const activeRows = resRows.filter((r) => r.status === "active");
    if (activeRows.length === 0) return;

    const sortedVariantIds = Array.from(
      new Set(activeRows.map((r) => r.variantId)),
    ).sort((a, b) => a.localeCompare(b));
    const balances = await tx
      .select()
      .from(inventoryBalances)
      .where(inArray(inventoryBalances.variantId, sortedVariantIds))
      .orderBy(asc(inventoryBalances.variantId))
      .for("update");
    const balMap = new Map(balances.map((b) => [b.variantId, b]));
    const now = new Date();

    for (const row of activeRows) {
      const bal = balMap.get(row.variantId);
      if (!bal) continue;
      const prevReserved = bal.reservedQty;
      const prevAvailable = bal.onHandQty - prevReserved;
      const nextReserved = Math.max(0, prevReserved - row.quantity);
      const nextAvailable = bal.onHandQty - nextReserved;

      await tx
        .update(inventoryBalances)
        .set({
          reservedQty: nextReserved,
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, row.variantId));

      bal.reservedQty = nextReserved;
      bal.version += 1;

      await tx
        .update(stockReservations)
        .set({ status: "released", releasedAt: now })
        .where(eq(stockReservations.id, row.id));

      await tx
        .insert(inventoryMovements)
        .values({
          productId: row.productId,
          variantId: row.variantId,
          movementType: "reservation_release",
          quantityChange: row.quantity,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: bal.onHandQty,
          resultingOnHand: bal.onHandQty,
          previousReserved: prevReserved,
          resultingReserved: nextReserved,
          reason,
          referenceType: "reservation",
          referenceId: row.id,
          idempotencyKey: `rel:${row.id}`,
          actorType: "system",
          actorLabel,
        })
        .onConflictDoNothing();
    }
  }

  /**
   * Late-capture recovery: if reservations expired before payment confirmation, tries to
   * atomically allocate stock directly (releasing any lingering active lines in the group first).
   * Returns false if ANY required tracked item lacks available stock (caller initiates auto-refund).
   */
  async tryReallocateAfterExpiryInTx(
    tx: DrizzleDb,
    reservationGroupId: string | null,
    items: Array<{ productId: string; variantId: string; quantity: number }>,
    orderReference: string,
  ): Promise<{ allocated: boolean; failureReason?: string }> {
    const activeRows = reservationGroupId
      ? (
          await tx
            .select()
            .from(stockReservations)
            .where(eq(stockReservations.reservationGroupId, reservationGroupId))
            .orderBy(asc(stockReservations.variantId))
            .for("update")
        ).filter((r) => r.status === "active")
      : [];

    const aggregated = new Map<string, { productId: string; quantity: number }>();
    for (const item of items) {
      const prev = aggregated.get(item.variantId);
      aggregated.set(item.variantId, {
        productId: item.productId,
        quantity: (prev?.quantity ?? 0) + item.quantity,
      });
    }

    const sortedOrderVariantIds = Array.from(aggregated.keys()).sort((a, b) =>
      a.localeCompare(b),
    );
    const unionVariantIds = Array.from(
      new Set([
        ...activeRows.map((r) => r.variantId),
        ...sortedOrderVariantIds,
      ]),
    ).sort((a, b) => a.localeCompare(b));

    if (unionVariantIds.length === 0) {
      return { allocated: true };
    }

    // Lock the union of active reservation variant IDs and order item variant IDs once in ascending order
    const balances = await tx
      .select()
      .from(inventoryBalances)
      .where(inArray(inventoryBalances.variantId, unionVariantIds))
      .orderBy(asc(inventoryBalances.variantId))
      .for("update");
    const balMap = new Map(balances.map((b) => [b.variantId, b]));
    const now = new Date();

    // Release any lingering active holds in the group using the already-locked balance rows
    for (const row of activeRows) {
      const bal = balMap.get(row.variantId);
      if (!bal) continue;
      const prevReserved = bal.reservedQty;
      const prevAvailable = bal.onHandQty - prevReserved;
      const nextReserved = Math.max(0, prevReserved - row.quantity);
      const nextAvailable = bal.onHandQty - nextReserved;

      await tx
        .update(inventoryBalances)
        .set({
          reservedQty: nextReserved,
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, row.variantId));

      bal.reservedQty = nextReserved;
      bal.version += 1;

      await tx
        .update(stockReservations)
        .set({ status: "released", releasedAt: now })
        .where(eq(stockReservations.id, row.id));

      await tx
        .insert(inventoryMovements)
        .values({
          productId: row.productId,
          variantId: row.variantId,
          movementType: "reservation_release",
          quantityChange: row.quantity,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: bal.onHandQty,
          resultingOnHand: bal.onHandQty,
          previousReserved: prevReserved,
          resultingReserved: nextReserved,
          reason: `Expired hold released prior to late capture revalidation for ${orderReference}`,
          referenceType: "reservation",
          referenceId: row.id,
          idempotencyKey: `rel:${row.id}`,
          actorType: "system",
          actorLabel: "late-payment-recovery",
        })
        .onConflictDoNothing();
    }

    if (sortedOrderVariantIds.length === 0) {
      return { allocated: true };
    }

    const variants = await tx
      .select()
      .from(productVariants)
      .where(inArray(productVariants.id, sortedOrderVariantIds));
    const varMap = new Map(variants.map((v) => [v.id, v]));

    for (const variantId of sortedOrderVariantIds) {
      const req = aggregated.get(variantId)!;
      const bal = balMap.get(variantId);
      const variant = varMap.get(variantId);
      if (!variant || !bal || bal.verificationStatus !== "verified" || bal.comingSoon) {
        return {
          allocated: false,
          failureReason: `Variant ${variantId} is no longer active or verified`,
        };
      }
      if (!bal.isTracked && variant.isCustomTailoring) {
        continue;
      }
      const available = bal.onHandQty - bal.reservedQty;
      if (available < req.quantity) {
        return {
          allocated: false,
          failureReason: `Insufficient remaining stock for SKU '${variant.sku}' (available ${available}, needed ${req.quantity})`,
        };
      }
    }

    for (const variantId of sortedOrderVariantIds) {
      const req = aggregated.get(variantId)!;
      const bal = balMap.get(variantId)!;
      const variant = varMap.get(variantId)!;
      if (!bal.isTracked && variant.isCustomTailoring) {
        continue;
      }

      const prevOnHand = bal.onHandQty;
      const prevReserved = bal.reservedQty;
      const prevAvailable = prevOnHand - prevReserved;
      const nextOnHand = prevOnHand - req.quantity;
      const nextAvailable = nextOnHand - prevReserved;

      await tx
        .update(inventoryBalances)
        .set({
          onHandQty: nextOnHand,
          soldQty: bal.soldQty + req.quantity,
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, variantId));

      bal.onHandQty = nextOnHand;
      bal.soldQty += req.quantity;
      bal.version += 1;

      await tx
        .insert(inventoryMovements)
        .values({
          productId: req.productId,
          variantId,
          movementType: "sale",
          quantityChange: -req.quantity,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: prevOnHand,
          resultingOnHand: nextOnHand,
          previousReserved: prevReserved,
          resultingReserved: prevReserved,
          reason: `Late payment recovery stock allocation for ${orderReference}`,
          referenceType: "order_recovery",
          referenceId: orderReference,
          idempotencyKey: `recover-sale:${orderReference}:${variantId}`,
          actorType: "system",
          actorLabel: "late-payment-recovery",
        })
        .onConflictDoNothing();
    }

    return { allocated: true };
  }

  /**
   * Restores physical inventory cleanly for pre-dispatch cancellations of confirmed orders
   * whose stock had already been committed (`sale` movements). Idempotent per order+variant.
   */
  async restockCancelledOrderInTx(
    tx: DrizzleDb,
    orderReference: string,
    items: Array<{ productId: string; variantId: string; quantity: number }>,
    actorLabel: string,
  ): Promise<void> {
    const aggregated = new Map<string, { productId: string; quantity: number }>();
    for (const item of items) {
      const prev = aggregated.get(item.variantId);
      aggregated.set(item.variantId, {
        productId: item.productId,
        quantity: (prev?.quantity ?? 0) + item.quantity,
      });
    }

    const sortedVariantIds = Array.from(aggregated.keys()).sort((a, b) =>
      a.localeCompare(b),
    );
    if (sortedVariantIds.length === 0) return;

    const balances = await tx
      .select()
      .from(inventoryBalances)
      .where(inArray(inventoryBalances.variantId, sortedVariantIds))
      .orderBy(asc(inventoryBalances.variantId))
      .for("update");
    const balMap = new Map(balances.map((b) => [b.variantId, b]));
    const now = new Date();

    for (const variantId of sortedVariantIds) {
      const req = aggregated.get(variantId)!;
      const bal = balMap.get(variantId);
      if (!bal || !bal.isTracked) continue;

      const idemKey = `cancel-restock:${orderReference}:${variantId}`;
      const existingMov = await tx
        .select({ id: inventoryMovements.id })
        .from(inventoryMovements)
        .where(eq(inventoryMovements.idempotencyKey, idemKey))
        .limit(1);
      if (existingMov.length > 0) continue;

      const prevOnHand = bal.onHandQty;
      const prevReserved = bal.reservedQty;
      const prevAvailable = prevOnHand - prevReserved;
      const nextOnHand = prevOnHand + req.quantity;
      const nextAvailable = nextOnHand - prevReserved;

      await tx
        .update(inventoryBalances)
        .set({
          onHandQty: nextOnHand,
          soldQty: Math.max(0, bal.soldQty - req.quantity),
          version: bal.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, variantId));

      await tx.insert(inventoryMovements).values({
        productId: req.productId,
        variantId,
        movementType: "stock_correction",
        quantityChange: req.quantity,
        previousBalance: prevAvailable,
        resultingBalance: nextAvailable,
        previousOnHand: prevOnHand,
        resultingOnHand: nextOnHand,
        previousReserved: prevReserved,
        resultingReserved: prevReserved,
        reason: `Pre-dispatch order cancellation stock restoration for ${orderReference}`,
        referenceType: "order_cancellation",
        referenceId: orderReference,
        idempotencyKey: idemKey,
        actorType: "system",
        actorLabel,
      });
    }
  }
}

