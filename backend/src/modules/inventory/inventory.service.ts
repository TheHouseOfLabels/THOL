import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import type {
  AdjustInventoryInput,
  AdminBackInStockAlertsQueryInput,
  ApiPaginatedEnvelope,
  AuthenticatedActorDto,
  BackInStockAlertAdminDto,
  BackInStockAlertsSummaryDto,
  BulkAdjustInventoryInput,
  InventoryBalanceAdminDto,
  InventoryMovementAdminDto,
  InventoryMovementsQueryInput,
  InventoryOverviewSummaryDto,
  InventoryQueryInput,
  NotifyBackInStockAlertsInput,
  NotifyBackInStockAlertsResponseDto,
  OpeningStockImportErrorDto,
  OpeningStockImportInput,
  OpeningStockImportReportDto,
  PublicProductAvailabilityDto,
  PublicVariantAvailabilityDto,
  UpdateInventoryThresholdInput,
  VerifyInventoryInput,
} from "@thol/contracts";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  backInStockAlerts,
  categories,
  emailSuppressions,
  inventoryBalances,
  inventoryMovements,
  productMedia,
  products,
  productVariants,
  stockReservations,
  storeSettings,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import { NotificationsService } from "../notifications/notifications.service";
import { resolvePublicAvailability } from "./inventory-availability.util";

interface StoreInventoryPolicy {
  lowStockThreshold: number;
  revealLowStockPublicly: boolean;
  reservationTtlSeconds: number;
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly notificationsService: NotificationsService,
    private readonly hotCache: HotCacheService,
  ) { }

  private async invalidateCatalogCaches(): Promise<void> {
    await Promise.all([
      this.hotCache.invalidatePrefix("catalog:list:"),
      this.hotCache.invalidatePrefix("catalog:pdp:"),
      this.hotCache.invalidatePrefix("catalog:col"),
    ]);
  }

  async getStoreInventoryPolicy(db: DrizzleDb = this.dbService.db): Promise<StoreInventoryPolicy> {
    const [settings] = await db
      .select({
        lowStockThreshold: storeSettings.lowStockThreshold,
        revealLowStockPublicly: storeSettings.revealLowStockPublicly,
        reservationTtlSeconds: storeSettings.reservationTtlSeconds,
      })
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1);

    return {
      lowStockThreshold: settings?.lowStockThreshold ?? 3,
      revealLowStockPublicly: settings?.revealLowStockPublicly ?? false,
      reservationTtlSeconds: settings?.reservationTtlSeconds ?? 900,
    };
  }

  private computeUnitPricePaise(
    sellingPricePaise: number,
    priceOverridePaise: number | null,
    isCustomTailoring: boolean,
    customTailoringSurchargePaise: number,
  ): number {
    const base = priceOverridePaise ?? sellingPricePaise;
    return isCustomTailoring ? base + customTailoringSurchargePaise : base;
  }

  private async ensureBalanceRowForVariant(
    tx: DrizzleDb,
    variantId: string,
    productId: string,
  ): Promise<void> {
    await tx
      .insert(inventoryBalances)
      .values({
        variantId,
        productId,
        onHandQty: 0,
        reservedQty: 0,
        verificationStatus: "unverified",
      })
      .onConflictDoNothing({ target: inventoryBalances.variantId });
  }

  private async fetchPrimaryImagesByProductIds(
    db: DrizzleDb,
    productIds: string[],
  ): Promise<Map<string, string>> {
    const primaryImages = new Map<string, string>();
    const uniqueIds = Array.from(new Set(productIds));
    if (uniqueIds.length === 0) {
      return primaryImages;
    }
    const mediaRows = await db
      .select({
        productId: productMedia.productId,
        publicUrl: productMedia.publicUrl,
        isPrimary: productMedia.isPrimary,
        displayOrder: productMedia.displayOrder,
      })
      .from(productMedia)
      .where(
        and(
          inArray(productMedia.productId, uniqueIds),
          eq(productMedia.uploadStatus, "ready"),
        ),
      )
      .orderBy(desc(productMedia.isPrimary), asc(productMedia.displayOrder));

    for (const m of mediaRows) {
      if (!primaryImages.has(m.productId)) {
        primaryImages.set(m.productId, m.publicUrl);
      }
    }
    return primaryImages;
  }

  private mapHydratedAdminBalance(
    row: {
      variant: typeof productVariants.$inferSelect;
      product: typeof products.$inferSelect;
      balance: typeof inventoryBalances.$inferSelect | null;
    },
    policy: StoreInventoryPolicy,
    primaryImages: Map<string, string>,
  ): InventoryBalanceAdminDto {
    const { variant, product, balance } = row;
    const onHandQty = balance?.onHandQty ?? 0;
    const reservedQty = balance?.reservedQty ?? 0;
    const availableQty = Math.max(0, onHandQty - reservedQty);
    const verificationStatus = balance?.verificationStatus ?? "unverified";
    const isTracked = balance?.isTracked ?? true;
    const comingSoon = balance?.comingSoon ?? false;
    const lowStockThreshold = balance?.lowStockThreshold ?? null;

    const resolved = resolvePublicAvailability({
      productStatus: product.status,
      productDeletedAt: product.deletedAt,
      variantStatus: variant.status,
      variantDeletedAt: variant.deletedAt,
      isCustomTailoring: variant.isCustomTailoring,
      onHandQty,
      reservedQty,
      verificationStatus,
      isTracked,
      comingSoon,
      lowStockThreshold,
      globalLowStockThreshold: policy.lowStockThreshold,
      revealLowStockPublicly: true,
    });

    return {
      variantId: variant.id,
      productId: product.id,
      productSlug: product.slug,
      productName: product.name,
      productStatus: product.status,
      primaryImageUrl:
        primaryImages.get(product.id) ?? product.socialImageUrl ?? null,
      sku: variant.sku,
      size: variant.size,
      colourName: variant.colourName,
      colourHex: variant.colourHex,
      fabric: variant.fabric ?? product.fabric,
      variantStatus: variant.status,
      unitPricePaise: this.computeUnitPricePaise(
        product.sellingPricePaise,
        variant.priceOverridePaise,
        variant.isCustomTailoring,
        product.customTailoringSurchargePaise,
      ),
      onHandQty,
      reservedQty,
      availableQty,
      soldQty: balance?.soldQty ?? 0,
      returnedQty: balance?.returnedQty ?? 0,
      lowStockThreshold,
      effectiveThreshold: resolved.effectiveThreshold,
      verificationStatus,
      isTracked,
      comingSoon,
      publicAvailability: resolved.availabilityStatus,
      verifiedAt: balance?.verifiedAt ? balance.verifiedAt.toISOString() : null,
      verifiedByStaffId: balance?.verifiedByStaffId ?? null,
      version: balance?.version ?? 1,
      lastStockUpdateAt: (
        balance?.lastStockUpdateAt ?? variant.updatedAt
      ).toISOString(),
      updatedAt: (balance?.updatedAt ?? variant.updatedAt).toISOString(),
    };
  }

  private async fetchHydratedAdminBalances(
    db: DrizzleDb,
    policy: StoreInventoryPolicy,
    filterVariantIds?: string[],
  ): Promise<InventoryBalanceAdminDto[]> {
    const whereClause = filterVariantIds
      ? and(
        inArray(productVariants.id, filterVariantIds),
        isNull(productVariants.deletedAt),
        isNull(products.deletedAt),
      )
      : and(isNull(productVariants.deletedAt), isNull(products.deletedAt));

    const rows = await db
      .select({
        variant: productVariants,
        product: products,
        balance: inventoryBalances,
      })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .leftJoin(
        inventoryBalances,
        eq(inventoryBalances.variantId, productVariants.id),
      )
      .where(whereClause)
      .orderBy(asc(products.name), asc(productVariants.displayOrder));

    const primaryImages = await this.fetchPrimaryImagesByProductIds(
      db,
      rows.map((r) => r.product.id),
    );
    return rows.map((row) =>
      this.mapHydratedAdminBalance(row, policy, primaryImages),
    );
  }

  async listAdminInventory(
    query: InventoryQueryInput,
    requestId = "unknown",
  ): Promise<
    ApiPaginatedEnvelope<InventoryBalanceAdminDto> & {
      summary: InventoryOverviewSummaryDto;
    }
  > {
    const policy = await this.getStoreInventoryPolicy();

    const emptySummary: InventoryOverviewSummaryDto = {
      totalSkus: 0,
      verifiedSkus: 0,
      unverifiedSkus: 0,
      totalOnHand: 0,
      totalReserved: 0,
      totalAvailable: 0,
      totalSold: 0,
      totalReturned: 0,
      lowStockCount: 0,
      outOfStockCount: 0,
      retailValuationPaise: 0,
    };

    const baseConditions = [
      isNull(productVariants.deletedAt),
      isNull(products.deletedAt),
    ];

    if (query.category) {
      const [cat] = await this.dbService.db
        .select({ id: categories.id })
        .from(categories)
        .where(eq(categories.slug, query.category))
        .limit(1);
      if (!cat) {
        return {
          success: true,
          data: [],
          meta: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
          summary: emptySummary,
          requestId,
        };
      }
      baseConditions.push(eq(products.mainCategoryId, cat.id));
    }

    const onHandExpr = sql`COALESCE(${inventoryBalances.onHandQty}, 0)`;
    const reservedExpr = sql`COALESCE(${inventoryBalances.reservedQty}, 0)`;
    const availExpr = sql`GREATEST(0, ${onHandExpr} - ${reservedExpr})`;
    const effThresholdExpr = sql`COALESCE(${inventoryBalances.lowStockThreshold}, ${policy.lowStockThreshold})`;
    const unitPriceExpr = sql`(COALESCE(${productVariants.priceOverridePaise}, ${products.sellingPricePaise}) + CASE WHEN ${productVariants.isCustomTailoring} THEN ${products.customTailoringSurchargePaise} ELSE 0 END)`;
    const isLowStockExpr = sql`${inventoryBalances.verificationStatus} = 'verified' AND ${availExpr} > 0 AND ${availExpr} <= ${effThresholdExpr}`;
    const isOutOfStockExpr = sql`(${availExpr} = 0 OR ${productVariants.status} = 'out_of_stock')`;

    const filterConditions = [...baseConditions];
    if (query.status === "low_stock") {
      filterConditions.push(isLowStockExpr);
    } else if (query.status === "out_of_stock") {
      filterConditions.push(isOutOfStockExpr);
    } else if (query.status === "unverified") {
      filterConditions.push(
        sql`COALESCE(${inventoryBalances.verificationStatus}, 'unverified') = 'unverified'`,
      );
    } else if (query.status === "verified") {
      filterConditions.push(
        eq(inventoryBalances.verificationStatus, "verified"),
      );
    }

    const needle = query.q?.trim();
    if (needle) {
      const pattern = `%${escapeLikePattern(needle)}%`;
      filterConditions.push(
        sql`(${products.name} || ' ' || ${productVariants.sku} || ' ' || ${productVariants.colourName} || ' ' || ${productVariants.size}::text) ILIKE ${pattern} ESCAPE '\\'`,
      );
    }

    const baseWhere = and(...baseConditions);
    const filterWhere = and(...filterConditions);
    const offset = (query.page - 1) * query.limit;

    const [summaryRows, countRows, pageRows] = await Promise.all([
      this.dbService.db
        .select({
          totalSkus: sql<number>`COUNT(*)::int`,
          verifiedSkus: sql<number>`COUNT(*) FILTER (WHERE ${inventoryBalances.verificationStatus} = 'verified')::int`,
          unverifiedSkus: sql<number>`COUNT(*) FILTER (WHERE COALESCE(${inventoryBalances.verificationStatus}, 'unverified') <> 'verified')::int`,
          totalOnHand: sql<number>`COALESCE(SUM(${onHandExpr}), 0)::int`,
          totalReserved: sql<number>`COALESCE(SUM(${reservedExpr}), 0)::int`,
          totalAvailable: sql<number>`COALESCE(SUM(${availExpr}), 0)::int`,
          totalSold: sql<number>`COALESCE(SUM(COALESCE(${inventoryBalances.soldQty}, 0)), 0)::int`,
          totalReturned: sql<number>`COALESCE(SUM(COALESCE(${inventoryBalances.returnedQty}, 0)), 0)::int`,
          lowStockCount: sql<number>`COUNT(*) FILTER (WHERE ${isLowStockExpr})::int`,
          outOfStockCount: sql<number>`COUNT(*) FILTER (WHERE ${isOutOfStockExpr})::int`,
          retailValuationPaise: sql<string>`COALESCE(SUM(${onHandExpr}::bigint * (${unitPriceExpr})::bigint), 0)::text`,
        })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .leftJoin(
          inventoryBalances,
          eq(inventoryBalances.variantId, productVariants.id),
        )
        .where(baseWhere),
      this.dbService.db
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .leftJoin(
          inventoryBalances,
          eq(inventoryBalances.variantId, productVariants.id),
        )
        .where(filterWhere),
      this.dbService.db
        .select({
          variant: productVariants,
          product: products,
          balance: inventoryBalances,
        })
        .from(productVariants)
        .innerJoin(products, eq(productVariants.productId, products.id))
        .leftJoin(
          inventoryBalances,
          eq(inventoryBalances.variantId, productVariants.id),
        )
        .where(filterWhere)
        .orderBy(asc(products.name), asc(productVariants.displayOrder))
        .limit(query.limit)
        .offset(offset),
    ]);

    const s = summaryRows[0];
    const summary: InventoryOverviewSummaryDto = s
      ? {
          totalSkus: Number(s.totalSkus ?? 0),
          verifiedSkus: Number(s.verifiedSkus ?? 0),
          unverifiedSkus: Number(s.unverifiedSkus ?? 0),
          totalOnHand: Number(s.totalOnHand ?? 0),
          totalReserved: Number(s.totalReserved ?? 0),
          totalAvailable: Number(s.totalAvailable ?? 0),
          totalSold: Number(s.totalSold ?? 0),
          totalReturned: Number(s.totalReturned ?? 0),
          lowStockCount: Number(s.lowStockCount ?? 0),
          outOfStockCount: Number(s.outOfStockCount ?? 0),
          retailValuationPaise: Number(s.retailValuationPaise ?? "0"),
        }
      : emptySummary;

    const primaryImages = await this.fetchPrimaryImagesByProductIds(
      this.dbService.db,
      pageRows.map((r) => r.product.id),
    );
    const total = Number(countRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / query.limit));

    return {
      success: true,
      data: pageRows.map((row) =>
        this.mapHydratedAdminBalance(row, policy, primaryImages),
      ),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
      summary,
      requestId,
    };
  }

  async getVariantInventoryDetail(variantId: string) {
    const policy = await this.getStoreInventoryPolicy();
    const [balance] = await this.fetchHydratedAdminBalances(
      this.dbService.db,
      policy,
      [variantId],
    );
    if (!balance) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product variant not found",
      });
    }

    const [recentMovements, activeReservations] = await Promise.all([
      this.listMovements({ variantId, page: 1, limit: 25 }),
      this.dbService.db
        .select()
        .from(stockReservations)
        .where(
          and(
            eq(stockReservations.variantId, variantId),
            eq(stockReservations.status, "active"),
          ),
        )
        .orderBy(asc(stockReservations.expiresAt)),
    ]);

    return {
      balance,
      recentMovements: recentMovements.items,
      activeReservations: activeReservations.map((r) => ({
        ...r,
        expiresAt: r.expiresAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
        releasedAt: r.releasedAt ? r.releasedAt.toISOString() : null,
        consumedAt: r.consumedAt ? r.consumedAt.toISOString() : null,
      })),
    };
  }

  async listLowStockInventory(query: InventoryQueryInput, requestId = "unknown") {
    return this.listAdminInventory({ ...query, status: "low_stock" }, requestId);
  }

  async listOutOfStockInventory(
    query: InventoryQueryInput,
    requestId = "unknown",
  ) {
    return this.listAdminInventory(
      { ...query, status: "out_of_stock" },
      requestId,
    );
  }

  async listMovements(query: InventoryMovementsQueryInput): Promise<{
    items: InventoryMovementAdminDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const conditions = [];
    if (query.variantId) {
      conditions.push(eq(inventoryMovements.variantId, query.variantId));
    }
    if (query.productId) {
      conditions.push(eq(inventoryMovements.productId, query.productId));
    }
    if (query.movementType) {
      conditions.push(eq(inventoryMovements.movementType, query.movementType));
    }
    const needle = query.q?.trim();
    if (needle) {
      const pattern = `%${escapeLikePattern(needle)}%`;
      conditions.push(
        sql`(${products.name} || ' ' || ${productVariants.sku} || ' ' || ${inventoryMovements.reason} || ' ' || ${inventoryMovements.idempotencyKey}) ILIKE ${pattern} ESCAPE '\\'`,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [countRows, pagedRows] = await Promise.all([
      this.dbService.db
        .select({ total: sql<number>`COUNT(*)::int` })
        .from(inventoryMovements)
        .innerJoin(products, eq(inventoryMovements.productId, products.id))
        .innerJoin(
          productVariants,
          eq(inventoryMovements.variantId, productVariants.id),
        )
        .where(whereClause),
      this.dbService.db
        .select({
          movement: inventoryMovements,
          productName: products.name,
          sku: productVariants.sku,
          size: productVariants.size,
          colourName: productVariants.colourName,
        })
        .from(inventoryMovements)
        .innerJoin(products, eq(inventoryMovements.productId, products.id))
        .innerJoin(
          productVariants,
          eq(inventoryMovements.variantId, productVariants.id),
        )
        .where(whereClause)
        .orderBy(desc(inventoryMovements.createdAt))
        .limit(query.limit)
        .offset(offset),
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / query.limit));

    return {
      items: pagedRows.map((r) => ({
        id: r.movement.id,
        productId: r.movement.productId,
        productName: r.productName,
        variantId: r.movement.variantId,
        sku: r.sku,
        variantLabel: `${r.size} · ${r.colourName}`,
        movementType: r.movement.movementType,
        quantityChange: r.movement.quantityChange,
        previousBalance: r.movement.previousBalance,
        resultingBalance: r.movement.resultingBalance,
        previousOnHand: r.movement.previousOnHand,
        resultingOnHand: r.movement.resultingOnHand,
        previousReserved: r.movement.previousReserved,
        resultingReserved: r.movement.resultingReserved,
        reason: r.movement.reason,
        referenceType: r.movement.referenceType,
        referenceId: r.movement.referenceId,
        idempotencyKey: r.movement.idempotencyKey,
        inspectionApproved: r.movement.inspectionApproved,
        actorType: r.movement.actorType,
        actorStaffId: r.movement.actorStaffId,
        actorLabel: r.movement.actorLabel,
        createdAt: r.movement.createdAt.toISOString(),
      })),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  private assertReturnRestockApproval(params: {
    movementType: AdjustInventoryInput["movementType"];
    inspectionApproved?: boolean;
    referenceType?: string | null;
    referenceId?: string | null;
  }) {
    if (params.movementType !== "return_restock") {
      return;
    }
    if (
      params.inspectionApproved !== true ||
      params.referenceType !== "return_inspection" ||
      !params.referenceId?.trim()
    ) {
      throw new UnprocessableEntityException({
        code: "CONFLICT",
        message:
          "Return stock cannot be restocked before inspection approval (inspectionApproved=true, referenceType='return_inspection', and referenceId are required).",
      });
    }
  }

  async adjustSingleStock(
    actor: AuthenticatedActorDto,
    input: AdjustInventoryInput,
    requestId?: string,
  ): Promise<{
    idempotent: boolean;
    balance: InventoryBalanceAdminDto;
    movement: InventoryMovementAdminDto;
  }> {
    this.assertReturnRestockApproval(input);
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `manual-${input.variantId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const txResult = await this.dbService.withTransaction(async (tx, rawClient) => {
      await rawClient.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`inv-adj:${idempotencyKey}`],
      );

      const [existingMove] = await tx
        .select()
        .from(inventoryMovements)
        .where(eq(inventoryMovements.idempotencyKey, idempotencyKey))
        .limit(1);

      if (existingMove) {
        return { idempotent: true, variantId: existingMove.variantId, movementId: existingMove.id };
      }

      const [variant] = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.id, input.variantId),
            isNull(productVariants.deletedAt),
          ),
        )
        .limit(1);

      if (!variant) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Product variant not found",
        });
      }

      await this.ensureBalanceRowForVariant(tx, variant.id, variant.productId);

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

      const nextOnHand = prevOnHand + input.quantityDelta;
      if (nextOnHand < 0) {
        throw new UnprocessableEntityException({
          code: "CONFLICT",
          message: `Adjustment would cause negative on-hand stock (${nextOnHand}) for SKU ${variant.sku}.`,
        });
      }
      if (nextOnHand < prevReserved) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Cannot reduce on-hand stock (${nextOnHand}) below active reserved quantity (${prevReserved}) for SKU ${variant.sku}.`,
        });
      }

      const nextAvailable = nextOnHand - prevReserved;
      const returnedIncrement =
        input.movementType === "return_restock" && input.quantityDelta > 0
          ? input.quantityDelta
          : input.movementType === "return_received" && input.quantityDelta > 0
            ? input.quantityDelta
            : 0;

      const now = new Date();
      await tx
        .update(inventoryBalances)
        .set({
          onHandQty: nextOnHand,
          returnedQty: lockedBalance.returnedQty + returnedIncrement,
          version: lockedBalance.version + 1,
          lastStockUpdateAt: now,
          updatedAt: now,
        })
        .where(eq(inventoryBalances.variantId, variant.id));

      if (lockedBalance.verificationStatus === "verified" && lockedBalance.isTracked) {
        if (nextAvailable === 0 && variant.status === "active") {
          await tx
            .update(productVariants)
            .set({ status: "out_of_stock", updatedAt: now })
            .where(eq(productVariants.id, variant.id));
        } else if (nextAvailable > 0 && variant.status === "out_of_stock") {
          await tx
            .update(productVariants)
            .set({ status: "active", updatedAt: now })
            .where(eq(productVariants.id, variant.id));
        }
      }

      const [movementRow] = await tx
        .insert(inventoryMovements)
        .values({
          productId: variant.productId,
          variantId: variant.id,
          movementType: input.movementType,
          quantityChange: input.quantityDelta,
          previousBalance: prevAvailable,
          resultingBalance: nextAvailable,
          previousOnHand: prevOnHand,
          resultingOnHand: nextOnHand,
          previousReserved: prevReserved,
          resultingReserved: prevReserved,
          reason: input.reason,
          referenceType: input.referenceType ?? "manual_adjustment",
          referenceId: input.referenceId ?? variant.id,
          idempotencyKey,
          inspectionApproved:
            input.movementType === "return_restock"
              ? input.inspectionApproved === true
              : null,
          actorType: "staff",
          actorStaffId: actor.staffId,
          actorLabel: actor.email,
        })
        .returning();

      await this.auditService.record(
        {
          actor,
          action: `inventory.${input.movementType}`,
          entityType: "inventory_balance",
          entityId: variant.id,
          summary: `${input.movementType} on SKU '${variant.sku}': ${prevOnHand} -> ${nextOnHand} (${input.quantityDelta >= 0 ? "+" : ""}${input.quantityDelta}) — ${input.reason}`,
          changesJson: {
            sku: variant.sku,
            previousOnHand: prevOnHand,
            resultingOnHand: nextOnHand,
            quantityDelta: input.quantityDelta,
            idempotencyKey,
          },
          requestId,
        },
        tx,
      );

      return { idempotent: false, variantId: variant.id, movementId: movementRow!.id };
    });

    const policy = await this.getStoreInventoryPolicy();
    const [balance] = await this.fetchHydratedAdminBalances(
      this.dbService.db,
      policy,
      [txResult.variantId],
    );
    const movementsRes = await this.listMovements({
      variantId: txResult.variantId,
      page: 1,
      limit: 50,
    });
    const movement =
      movementsRes.items.find((m) => m.id === txResult.movementId) ??
      movementsRes.items[0]!;

    await this.invalidateCatalogCaches();

    return {
      idempotent: txResult.idempotent,
      balance: balance!,
      movement,
    };
  }

  async adjustBulkStock(
    actor: AuthenticatedActorDto,
    input: BulkAdjustInventoryInput,
    requestId?: string,
  ): Promise<{ idempotent: boolean; updated: InventoryBalanceAdminDto[] }> {
    const batchKey =
      input.idempotencyKey?.trim() ||
      `bulk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const updatedVariantIds = await this.dbService.withTransaction(
      async (tx, rawClient) => {
        await rawClient.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`inv-bulk:${batchKey}`],
        );

        const existingMoves = await tx
          .select({ variantId: inventoryMovements.variantId })
          .from(inventoryMovements)
          .where(
            sql`${inventoryMovements.idempotencyKey} LIKE ${`${escapeLikePattern(batchKey)}:%`} ESCAPE '\\'`,
          );

        if (existingMoves.length > 0) {
          return {
            idempotent: true,
            variantIds: Array.from(new Set(existingMoves.map((m) => m.variantId))),
          };
        }

        const resolvedItems: Array<{
          variantId: string;
          productId: string;
          sku: string;
          variantStatus: "active" | "out_of_stock" | "discontinued";
          movementType: AdjustInventoryInput["movementType"];
          quantityDelta: number;
          reason: string;
          referenceType: string | null;
          referenceId: string | null;
          inspectionApproved?: boolean;
          lineKey: string;
        }> = [];

        const seenVariantIds = new Set<string>();
        for (let idx = 0; idx < input.items.length; idx++) {
          const item = input.items[idx]!;
          const movementType = item.movementType ?? input.defaultMovementType;
          this.assertReturnRestockApproval({
            movementType,
            inspectionApproved: item.inspectionApproved,
            referenceType: item.referenceType,
            referenceId: item.referenceId,
          });

          const [variant] = await tx
            .select()
            .from(productVariants)
            .where(
              item.variantId
                ? and(
                  eq(productVariants.id, item.variantId),
                  isNull(productVariants.deletedAt),
                )
                : and(
                  sql`LOWER(${productVariants.sku}) = ${item.sku!.trim().toLowerCase()}`,
                  isNull(productVariants.deletedAt),
                ),
            )
            .limit(1);

          if (!variant) {
            throw new BadRequestException({
              code: "VALIDATION_ERROR",
              message: `Invalid or deleted variant identifier at index ${idx}: ${item.variantId ?? item.sku}`,
            });
          }
          if (seenVariantIds.has(variant.id)) {
            throw new BadRequestException({
              code: "VALIDATION_ERROR",
              message: `Duplicate SKU/variant in bulk adjustment batch: ${variant.sku}`,
            });
          }
          seenVariantIds.add(variant.id);

          resolvedItems.push({
            variantId: variant.id,
            productId: variant.productId,
            sku: variant.sku,
            variantStatus: variant.status,
            movementType,
            quantityDelta: item.quantityDelta,
            reason: item.reason ?? input.reason,
            referenceType: item.referenceType ?? "bulk_adjustment",
            referenceId: item.referenceId ?? batchKey,
            inspectionApproved: item.inspectionApproved,
            lineKey: `${batchKey}:${variant.id}`,
          });
        }

        // Lock in ascending sorted variantId order to eliminate AB-BA deadlocks
        resolvedItems.sort((a, b) => a.variantId.localeCompare(b.variantId));
        for (const item of resolvedItems) {
          await this.ensureBalanceRowForVariant(tx, item.variantId, item.productId);
        }

        const lockedBalances = await tx
          .select()
          .from(inventoryBalances)
          .where(
            inArray(
              inventoryBalances.variantId,
              resolvedItems.map((i) => i.variantId),
            ),
          )
          .orderBy(asc(inventoryBalances.variantId))
          .for("update");

        const balanceByVarId = new Map(
          lockedBalances.map((b) => [b.variantId, b]),
        );

        const now = new Date();
        for (const item of resolvedItems) {
          const bal = balanceByVarId.get(item.variantId)!;
          const nextOnHand = bal.onHandQty + item.quantityDelta;
          if (nextOnHand < 0) {
            throw new UnprocessableEntityException({
              code: "CONFLICT",
              message: `Bulk adjustment would yield negative stock (${nextOnHand}) for SKU ${item.sku}.`,
            });
          }
          if (nextOnHand < bal.reservedQty) {
            throw new ConflictException({
              code: "CONFLICT",
              message: `Bulk adjustment reduces on-hand (${nextOnHand}) below reserved (${bal.reservedQty}) for SKU ${item.sku}.`,
            });
          }

          const prevAvailable = bal.onHandQty - bal.reservedQty;
          const nextAvailable = nextOnHand - bal.reservedQty;
          const returnedIncrement =
            (item.movementType === "return_restock" ||
              item.movementType === "return_received") &&
            item.quantityDelta > 0
              ? item.quantityDelta
              : 0;

          await tx
            .update(inventoryBalances)
            .set({
              onHandQty: nextOnHand,
              returnedQty: bal.returnedQty + returnedIncrement,
              version: bal.version + 1,
              lastStockUpdateAt: now,
              updatedAt: now,
            })
            .where(eq(inventoryBalances.variantId, item.variantId));

          if (bal.verificationStatus === "verified" && bal.isTracked) {
            if (nextAvailable === 0 && item.variantStatus === "active") {
              await tx
                .update(productVariants)
                .set({ status: "out_of_stock", updatedAt: now })
                .where(eq(productVariants.id, item.variantId));
            } else if (
              nextAvailable > 0 &&
              item.variantStatus === "out_of_stock"
            ) {
              await tx
                .update(productVariants)
                .set({ status: "active", updatedAt: now })
                .where(eq(productVariants.id, item.variantId));
            }
          }

          await tx.insert(inventoryMovements).values({
            productId: item.productId,
            variantId: item.variantId,
            movementType: item.movementType,
            quantityChange: item.quantityDelta,
            previousBalance: prevAvailable,
            resultingBalance: nextAvailable,
            previousOnHand: bal.onHandQty,
            resultingOnHand: nextOnHand,
            previousReserved: bal.reservedQty,
            resultingReserved: bal.reservedQty,
            reason: item.reason,
            referenceType: item.referenceType,
            referenceId: item.referenceId,
            idempotencyKey: item.lineKey,
            inspectionApproved:
              item.movementType === "return_restock"
                ? item.inspectionApproved === true
                : null,
            actorType: "staff",
            actorStaffId: actor.staffId,
            actorLabel: actor.email,
          });
        }

        await this.auditService.record(
          {
            actor,
            action: "inventory.bulk_adjusted",
            entityType: "inventory_balance",
            entityId: batchKey,
            summary: `Bulk stock adjustment across ${resolvedItems.length} SKUs — ${input.reason}`,
            changesJson: {
              batchKey,
              skus: resolvedItems.map((i) => ({
                sku: i.sku,
                quantityDelta: i.quantityDelta,
              })),
            },
            requestId,
          },
          tx,
        );

        return {
          idempotent: false,
          variantIds: resolvedItems.map((i) => i.variantId),
        };
      },
    );

    const policy = await this.getStoreInventoryPolicy();
    const updated = await this.fetchHydratedAdminBalances(
      this.dbService.db,
      policy,
      updatedVariantIds.variantIds,
    );
    await this.invalidateCatalogCaches();
    return {
      idempotent: updatedVariantIds.idempotent,
      updated,
    };
  }

  async importOpeningStock(
    actor: AuthenticatedActorDto,
    input: OpeningStockImportInput,
    requestId?: string,
  ): Promise<OpeningStockImportReportDto> {
    const importKey =
      input.idempotencyKey?.trim() ||
      `open-import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const skuKeysLower = Array.from(
      new Set(
        input.items
          .map((i) => i.sku?.trim().toLowerCase())
          .filter((s): s is string => Boolean(s)),
      ),
    );
    const idKeys = Array.from(
      new Set(
        input.items
          .map((i) => i.variantId)
          .filter((v): v is string => Boolean(v)),
      ),
    );

    const candidateVariants =
      skuKeysLower.length > 0 || idKeys.length > 0
        ? await this.dbService.db
          .select()
          .from(productVariants)
          .where(
            and(
              isNull(productVariants.deletedAt),
              skuKeysLower.length > 0 && idKeys.length > 0
                ? or(
                  inArray(sql`LOWER(${productVariants.sku})`, skuKeysLower),
                  inArray(productVariants.id, idKeys),
                )
                : skuKeysLower.length > 0
                  ? inArray(sql`LOWER(${productVariants.sku})`, skuKeysLower)
                  : inArray(productVariants.id, idKeys),
            ),
          )
        : [];

    const existingBalances =
      candidateVariants.length > 0
        ? await this.dbService.db
            .select()
            .from(inventoryBalances)
            .where(
              inArray(
                inventoryBalances.variantId,
                candidateVariants.map((v) => v.id),
              ),
            )
        : [];
    const existingBalanceByVarId = new Map(
      existingBalances.map((b) => [b.variantId, b]),
    );

    const byId = new Map(candidateVariants.map((v) => [v.id, v]));
    const bySku = new Map(
      candidateVariants.map((v) => [v.sku.toLowerCase(), v]),
    );

    const seenVariants = new Set<string>();
    const duplicateSkus: string[] = [];
    const invalidSkus: string[] = [];
    const errors: OpeningStockImportErrorDto[] = [];
    let hasValidationError = false;
    let hasConflictError = false;
    const validRows: Array<{
      variant: typeof productVariants.$inferSelect;
      quantity: number;
      lowStockThreshold: number | null | undefined;
      comingSoon: boolean | undefined;
      reason: string;
    }> = [];

    input.items.forEach((item, idx) => {
      const identifier = item.sku ?? item.variantId ?? `row-${idx + 1}`;
      if (item.quantity < 0) {
        hasValidationError = true;
        errors.push({
          rowIndex: idx,
          identifier,
          code: "NEGATIVE_QUANTITY",
          message: `Quantity (${item.quantity}) cannot be negative`,
        });
        return;
      }
      const matched = item.variantId
        ? byId.get(item.variantId)
        : item.sku
          ? bySku.get(item.sku.trim().toLowerCase())
          : undefined;
      if (!matched) {
        hasValidationError = true;
        invalidSkus.push(identifier);
        errors.push({
          rowIndex: idx,
          identifier,
          code: "INVALID_VARIANT",
          message: `Unknown or discontinued SKU/variant '${identifier}'`,
        });
        return;
      }
      if (seenVariants.has(matched.id)) {
        hasValidationError = true;
        duplicateSkus.push(matched.sku);
        errors.push({
          rowIndex: idx,
          identifier: matched.sku,
          code: "DUPLICATE_SKU",
          message: `Duplicate SKU '${matched.sku}' inside opening stock batch`,
        });
        return;
      }
      const currentBal = existingBalanceByVarId.get(matched.id);
      if (currentBal?.verificationStatus === "verified") {
        hasConflictError = true;
        errors.push({
          rowIndex: idx,
          identifier: matched.sku,
          code: "ALREADY_VERIFIED",
          message: `SKU '${matched.sku}' is already verified; use stock adjustments instead of opening stock import.`,
        });
        return;
      }
      if (currentBal && item.quantity < currentBal.reservedQty) {
        hasConflictError = true;
        errors.push({
          rowIndex: idx,
          identifier: matched.sku,
          code: "BELOW_RESERVED",
          message: `Opening quantity (${item.quantity}) cannot be less than reserved (${currentBal.reservedQty}) for SKU '${matched.sku}'.`,
        });
        return;
      }
      seenVariants.add(matched.id);
      validRows.push({
        variant: matched,
        quantity: item.quantity,
        lowStockThreshold: item.lowStockThreshold,
        comingSoon: item.comingSoon,
        reason: item.reason ?? input.reason,
      });
    });

    const reportBase: OpeningStockImportReportDto = {
      dryRun: input.dryRun,
      idempotencyKey: importKey,
      totalRows: input.items.length,
      appliedCount: 0,
      skippedCount: errors.length,
      duplicateSkus: Array.from(new Set(duplicateSkus)),
      invalidSkus: Array.from(new Set(invalidSkus)),
      errors,
      importedItems: [],
    };

    if (input.dryRun) {
      return reportBase;
    }

    if (errors.length > 0 && !hasValidationError && hasConflictError) {
      const replayCheck = await this.dbService.db
        .select({ variantId: inventoryMovements.variantId })
        .from(inventoryMovements)
        .where(
          sql`${inventoryMovements.idempotencyKey} LIKE ${`${escapeLikePattern(importKey)}:%`} ESCAPE '\\'`,
        );
      if (replayCheck.length > 0) {
        const replayIds = Array.from(new Set(replayCheck.map((r) => r.variantId)));
        const replayBalances = await this.dbService.db
          .select({
            variantId: inventoryBalances.variantId,
            sku: productVariants.sku,
            onHandQty: inventoryBalances.onHandQty,
            verificationStatus: inventoryBalances.verificationStatus,
          })
          .from(inventoryBalances)
          .innerJoin(
            productVariants,
            eq(inventoryBalances.variantId, productVariants.id),
          )
          .where(inArray(inventoryBalances.variantId, replayIds));
        return {
          ...reportBase,
          skippedCount: 0,
          errors: [],
          appliedCount: replayBalances.length,
          importedItems: replayBalances.map((b) => ({
            variantId: b.variantId,
            sku: b.sku,
            onHandQty: b.onHandQty,
            verificationStatus: b.verificationStatus,
          })),
        };
      }
      throw new ConflictException({
        code: "CONFLICT",
        message: errors[0]!.message,
        details: { report: reportBase },
      });
    }

    if (errors.length > 0) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: `Opening stock import validation failed with ${errors.length} error(s)`,
        details: { report: reportBase },
      });
    }

    validRows.sort((a, b) => a.variant.id.localeCompare(b.variant.id));

    const importedItems = await this.dbService.withTransaction(
      async (tx, rawClient) => {
        await rawClient.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`inv-open:${importKey}`],
        );

        const existingMoves = await tx
          .select({ variantId: inventoryMovements.variantId })
          .from(inventoryMovements)
          .where(
            sql`${inventoryMovements.idempotencyKey} LIKE ${`${escapeLikePattern(importKey)}:%`} ESCAPE '\\'`,
          );
        if (existingMoves.length > 0) {
          const replayIds = Array.from(
            new Set(existingMoves.map((m) => m.variantId)),
          );
          const replayBalances = await tx
            .select({
              variantId: inventoryBalances.variantId,
              sku: productVariants.sku,
              onHandQty: inventoryBalances.onHandQty,
              verificationStatus: inventoryBalances.verificationStatus,
            })
            .from(inventoryBalances)
            .innerJoin(
              productVariants,
              eq(inventoryBalances.variantId, productVariants.id),
            )
            .where(inArray(inventoryBalances.variantId, replayIds));
          return replayBalances.map((b) => ({
            variantId: b.variantId,
            sku: b.sku,
            onHandQty: b.onHandQty,
            verificationStatus: b.verificationStatus,
          }));
        }

        for (const row of validRows) {
          await this.ensureBalanceRowForVariant(
            tx,
            row.variant.id,
            row.variant.productId,
          );
        }

        const locked = await tx
          .select()
          .from(inventoryBalances)
          .where(
            inArray(
              inventoryBalances.variantId,
              validRows.map((r) => r.variant.id),
            ),
          )
          .orderBy(asc(inventoryBalances.variantId))
          .for("update");

        const balanceMap = new Map(locked.map((b) => [b.variantId, b]));
        const now = new Date();
        const applied: OpeningStockImportReportDto["importedItems"] = [];

        for (const row of validRows) {
          const current = balanceMap.get(row.variant.id)!;
          if (current.verificationStatus === "verified") {
            throw new ConflictException({
              code: "CONFLICT",
              message: `SKU '${row.variant.sku}' is already verified; use stock adjustments instead of opening stock import.`,
            });
          }

          if (row.quantity < current.reservedQty) {
            throw new ConflictException({
              code: "CONFLICT",
              message: `Opening quantity (${row.quantity}) cannot be less than reserved (${current.reservedQty}) for SKU '${row.variant.sku}'.`,
            });
          }

          const delta = row.quantity - current.onHandQty;
          await tx
            .update(inventoryBalances)
            .set({
              onHandQty: row.quantity,
              verificationStatus: "unverified",
              lowStockThreshold:
                row.lowStockThreshold !== undefined
                  ? row.lowStockThreshold
                  : current.lowStockThreshold,
              comingSoon:
                row.comingSoon !== undefined
                  ? row.comingSoon
                  : current.comingSoon,
              version: current.version + 1,
              lastStockUpdateAt: now,
              updatedAt: now,
            })
            .where(eq(inventoryBalances.variantId, row.variant.id));

          if (delta !== 0) {
            await tx
              .insert(inventoryMovements)
              .values({
                productId: row.variant.productId,
                variantId: row.variant.id,
                movementType: "opening_stock",
                quantityChange: delta,
                previousBalance: current.onHandQty - current.reservedQty,
                resultingBalance: row.quantity - current.reservedQty,
                previousOnHand: current.onHandQty,
                resultingOnHand: row.quantity,
                previousReserved: current.reservedQty,
                resultingReserved: current.reservedQty,
                reason: `${row.reason} (unverified until showroom sign-off)`,
                referenceType: "opening_stock",
                referenceId: importKey,
                idempotencyKey: `${importKey}:${row.variant.id}`,
                actorType: "staff",
                actorStaffId: actor.staffId,
                actorLabel: actor.email,
              })
              .onConflictDoNothing();
          }

          applied.push({
            variantId: row.variant.id,
            sku: row.variant.sku,
            onHandQty: row.quantity,
            verificationStatus: "unverified",
          });
        }

        await this.auditService.record(
          {
            actor,
            action: "inventory.opening_stock_imported",
            entityType: "inventory_balance",
            entityId: importKey,
            summary: `Imported opening unverified balances for ${applied.length} SKUs (awaiting showroom verification)`,
            changesJson: {
              importKey,
              count: applied.length,
            },
            requestId,
          },
          tx,
        );

        return applied;
      },
    );

    await this.invalidateCatalogCaches();

    return {
      ...reportBase,
      appliedCount: importedItems.length,
      importedItems,
    };
  }

  async verifyOpeningStock(
    actor: AuthenticatedActorDto,
    input: VerifyInventoryInput,
    requestId?: string,
  ): Promise<{ verifiedCount: number; balances: InventoryBalanceAdminDto[] }> {
    const verifyKey =
      input.idempotencyKey?.trim() ||
      `verify-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const verifiedVariantIds = await this.dbService.withTransaction(
      async (tx, rawClient) => {
        await rawClient.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`inv-verify:${verifyKey}`],
        );

        const existingVerifyMoves = await tx
          .select({ variantId: inventoryMovements.variantId })
          .from(inventoryMovements)
          .where(
            sql`${inventoryMovements.idempotencyKey} LIKE ${`${escapeLikePattern(verifyKey)}:%`} ESCAPE '\\'`,
          );
        if (existingVerifyMoves.length > 0) {
          return Array.from(
            new Set(existingVerifyMoves.map((m) => m.variantId)),
          );
        }

        const resolved: Array<{
          variant: typeof productVariants.$inferSelect;
          confirmedOnHandQty?: number;
        }> = [];
        const seen = new Set<string>();

        for (const item of input.items) {
          const [variant] = await tx
            .select()
            .from(productVariants)
            .where(
              item.variantId
                ? and(
                  eq(productVariants.id, item.variantId),
                  isNull(productVariants.deletedAt),
                )
                : and(
                  sql`LOWER(${productVariants.sku}) = ${item.sku!.trim().toLowerCase()}`,
                  isNull(productVariants.deletedAt),
                ),
            )
            .limit(1);

          if (!variant) {
            throw new NotFoundException({
              code: "NOT_FOUND",
              message: `Variant not found for verification: ${item.variantId ?? item.sku}`,
            });
          }
          if (!seen.has(variant.id)) {
            seen.add(variant.id);
            resolved.push({ variant, confirmedOnHandQty: item.confirmedOnHandQty });
          }
        }

        resolved.sort((a, b) => a.variant.id.localeCompare(b.variant.id));

        for (const item of resolved) {
          await this.ensureBalanceRowForVariant(
            tx,
            item.variant.id,
            item.variant.productId,
          );
        }

        const locked = await tx
          .select()
          .from(inventoryBalances)
          .where(
            inArray(
              inventoryBalances.variantId,
              resolved.map((r) => r.variant.id),
            ),
          )
          .orderBy(asc(inventoryBalances.variantId))
          .for("update");

        const balMap = new Map(locked.map((b) => [b.variantId, b]));
        const now = new Date();

        for (const item of resolved) {
          const current = balMap.get(item.variant.id)!;
          const nextOnHand =
            item.confirmedOnHandQty !== undefined
              ? item.confirmedOnHandQty
              : current.onHandQty;

          if (nextOnHand < current.reservedQty) {
            throw new ConflictException({
              code: "CONFLICT",
              message: `Verified quantity (${nextOnHand}) cannot be below reserved stock (${current.reservedQty}) for SKU ${item.variant.sku}.`,
            });
          }

          const delta = nextOnHand - current.onHandQty;
          await tx
            .update(inventoryBalances)
            .set({
              onHandQty: nextOnHand,
              verificationStatus: "verified",
              verifiedAt: now,
              verifiedByStaffId: actor.staffId,
              version: current.version + 1,
              lastStockUpdateAt: now,
              updatedAt: now,
            })
            .where(eq(inventoryBalances.variantId, item.variant.id));

          const nextAvailable = nextOnHand - current.reservedQty;
          if (current.isTracked && item.variant.status !== "discontinued") {
            await tx
              .update(productVariants)
              .set({
                status: nextAvailable === 0 ? "out_of_stock" : "active",
                updatedAt: now,
              })
              .where(eq(productVariants.id, item.variant.id));
          }

          if (delta !== 0) {
            await tx
              .insert(inventoryMovements)
              .values({
                productId: item.variant.productId,
                variantId: item.variant.id,
                movementType:
                  current.onHandQty === 0 ? "opening_stock" : "stock_correction",
                quantityChange: delta,
                previousBalance: current.onHandQty - current.reservedQty,
                resultingBalance: nextAvailable,
                previousOnHand: current.onHandQty,
                resultingOnHand: nextOnHand,
                previousReserved: current.reservedQty,
                resultingReserved: current.reservedQty,
                reason: `${input.notes} (SKU verified)`,
                referenceType: "verification",
                referenceId: verifyKey,
                idempotencyKey: `${verifyKey}:${item.variant.id}`,
                actorType: "staff",
                actorStaffId: actor.staffId,
                actorLabel: actor.email,
              })
              .onConflictDoNothing();
          }
        }

        await this.auditService.record(
          {
            actor,
            action: "inventory.verified",
            entityType: "inventory_balance",
            entityId: verifyKey,
            summary: `Showroom verified ${resolved.length} SKU(s) for live availability — ${input.notes}`,
            changesJson: {
              verifyKey,
              skus: resolved.map((r) => ({
                sku: r.variant.sku,
                confirmedOnHandQty: r.confirmedOnHandQty,
              })),
            },
            requestId,
          },
          tx,
        );

        return resolved.map((r) => r.variant.id);
      },
    );

    const policy = await this.getStoreInventoryPolicy();
    const balances = await this.fetchHydratedAdminBalances(
      this.dbService.db,
      policy,
      verifiedVariantIds,
    );
    await this.invalidateCatalogCaches();

    return {
      verifiedCount: balances.length,
      balances,
    };
  }

  async updateVariantThreshold(
    actor: AuthenticatedActorDto,
    variantId: string,
    input: UpdateInventoryThresholdInput,
    requestId?: string,
  ): Promise<InventoryBalanceAdminDto> {
    await this.dbService.withTransaction(async (tx) => {
      const [variant] = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.id, variantId),
            isNull(productVariants.deletedAt),
          ),
        )
        .limit(1);

      if (!variant) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Product variant not found",
        });
      }

      await this.ensureBalanceRowForVariant(tx, variant.id, variant.productId);

      await tx
        .update(inventoryBalances)
        .set({
          ...(input.lowStockThreshold !== undefined
            ? { lowStockThreshold: input.lowStockThreshold }
            : {}),
          ...(input.isTracked !== undefined
            ? { isTracked: input.isTracked }
            : {}),
          ...(input.comingSoon !== undefined
            ? { comingSoon: input.comingSoon }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(inventoryBalances.variantId, variantId));

      await this.auditService.record(
        {
          actor,
          action: "inventory.threshold_updated",
          entityType: "inventory_balance",
          entityId: variantId,
          summary: `Updated inventory configuration for SKU '${variant.sku}'`,
          changesJson: input as Record<string, unknown>,
          requestId,
        },
        tx,
      );
    });

    const policy = await this.getStoreInventoryPolicy();
    const [balance] = await this.fetchHydratedAdminBalances(
      this.dbService.db,
      policy,
      [variantId],
    );
    await this.invalidateCatalogCaches();
    return balance!;
  }

  // --- PUBLIC STOREFRONT AVAILABILITY (ZERO STOCK COUNTS EXPOSED) ---

  async getPublicProductAvailability(
    slugOrId: string,
  ): Promise<PublicProductAvailabilityDto> {
    const policy = await this.getStoreInventoryPolicy();
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        slugOrId,
      );

    const [product] = await this.dbService.db
      .select()
      .from(products)
      .where(
        and(
          isUuid ? eq(products.id, slugOrId) : eq(products.slug, slugOrId),
          eq(products.status, "active"),
          isNull(products.deletedAt),
        ),
      )
      .limit(1);

    if (!product) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    const rows = await this.dbService.db
      .select({
        variant: productVariants,
        balance: inventoryBalances,
      })
      .from(productVariants)
      .leftJoin(
        inventoryBalances,
        eq(inventoryBalances.variantId, productVariants.id),
      )
      .where(
        and(
          eq(productVariants.productId, product.id),
          isNull(productVariants.deletedAt),
        ),
      )
      .orderBy(asc(productVariants.displayOrder));

    const variants: PublicVariantAvailabilityDto[] = rows.map(
      ({ variant, balance }) => {
        const res = resolvePublicAvailability({
          productStatus: product.status,
          productDeletedAt: product.deletedAt,
          variantStatus: variant.status,
          variantDeletedAt: variant.deletedAt,
          isCustomTailoring: variant.isCustomTailoring,
          onHandQty: balance?.onHandQty ?? 0,
          reservedQty: balance?.reservedQty ?? 0,
          verificationStatus: balance?.verificationStatus ?? "unverified",
          isTracked: balance?.isTracked ?? true,
          comingSoon: balance?.comingSoon ?? false,
          lowStockThreshold: balance?.lowStockThreshold ?? null,
          globalLowStockThreshold: policy.lowStockThreshold,
          revealLowStockPublicly: policy.revealLowStockPublicly,
        });
        return {
          variantId: variant.id,
          productId: product.id,
          sku: variant.sku,
          size: variant.size,
          colourName: variant.colourName,
          availabilityStatus: res.availabilityStatus,
          purchasable: res.purchasable,
        };
      },
    );

    const anyPurchasable = variants.some((v) => v.purchasable);
    const anyLow = variants.some((v) => v.availabilityStatus === "low_stock");
    const anyInStock = variants.some((v) => v.availabilityStatus === "in_stock");
    const anyComingSoon = variants.some(
      (v) => v.availabilityStatus === "coming_soon",
    );
    const anyOos = variants.some((v) => v.availabilityStatus === "out_of_stock");

    let productStatus: PublicVariantAvailabilityDto["availabilityStatus"] =
      "unavailable";
    if (anyInStock) productStatus = "in_stock";
    else if (anyLow) productStatus = "low_stock";
    else if (anyComingSoon) productStatus = "coming_soon";
    else if (anyOos) productStatus = "out_of_stock";

    return {
      productId: product.id,
      slug: product.slug,
      availabilityStatus: productStatus,
      purchasable: anyPurchasable,
      variants,
    };
  }

  async getPublicVariantAvailability(
    variantId: string,
  ): Promise<PublicVariantAvailabilityDto> {
    const [result] = await this.checkPublicAvailabilityBatch([variantId]);
    if (!result) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product variant not found",
      });
    }
    return result;
  }

  async checkPublicAvailabilityBatch(
    variantIds: string[],
  ): Promise<PublicVariantAvailabilityDto[]> {
    if (variantIds.length === 0) return [];
    const policy = await this.getStoreInventoryPolicy();

    const rows = await this.dbService.db
      .select({
        variant: productVariants,
        product: products,
        balance: inventoryBalances,
      })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .leftJoin(
        inventoryBalances,
        eq(inventoryBalances.variantId, productVariants.id),
      )
      .where(
        and(
          inArray(productVariants.id, variantIds),
          eq(products.status, "active"),
          isNull(products.deletedAt),
          isNull(productVariants.deletedAt),
          ne(productVariants.status, "discontinued"),
        ),
      );

    return rows.map(({ variant, product, balance }) => {
      const res = resolvePublicAvailability({
        productStatus: product.status,
        productDeletedAt: product.deletedAt,
        variantStatus: variant.status,
        variantDeletedAt: variant.deletedAt,
        isCustomTailoring: variant.isCustomTailoring,
        onHandQty: balance?.onHandQty ?? 0,
        reservedQty: balance?.reservedQty ?? 0,
        verificationStatus: balance?.verificationStatus ?? "unverified",
        isTracked: balance?.isTracked ?? true,
        comingSoon: balance?.comingSoon ?? false,
        lowStockThreshold: balance?.lowStockThreshold ?? null,
        globalLowStockThreshold: policy.lowStockThreshold,
        revealLowStockPublicly: policy.revealLowStockPublicly,
      });

      return {
        variantId: variant.id,
        productId: product.id,
        sku: variant.sku,
        size: variant.size,
        colourName: variant.colourName,
        availabilityStatus: res.availabilityStatus,
        purchasable: res.purchasable,
      };
    });
  }

  async listBackInStockAlerts(
    query: AdminBackInStockAlertsQueryInput,
  ): Promise<{
    data: BackInStockAlertAdminDto[];
    meta: { page: number; limit: number; total: number; totalPages: number };
    summary: BackInStockAlertsSummaryDto;
  }> {
    const policy = await this.getStoreInventoryPolicy();
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (query.status) {
      conditions.push(eq(backInStockAlerts.status, query.status));
    }
    if (query.q?.trim()) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(
        or(
          ilike(backInStockAlerts.email, pattern),
          ilike(products.name, pattern),
          ilike(productVariants.sku, pattern),
          ilike(productVariants.colourName, pattern),
        ),
      );
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, allActiveRows, summaryCounts] = await Promise.all([
      this.dbService.db
        .select({
          alert: backInStockAlerts,
          product: products,
          variant: productVariants,
          balance: inventoryBalances,
        })
        .from(backInStockAlerts)
        .innerJoin(products, eq(backInStockAlerts.productId, products.id))
        .innerJoin(
          productVariants,
          eq(backInStockAlerts.variantId, productVariants.id),
        )
        .leftJoin(
          inventoryBalances,
          eq(inventoryBalances.variantId, productVariants.id),
        )
        .where(whereClause)
        .orderBy(desc(backInStockAlerts.createdAt))
        .limit(limit)
        .offset(offset),
      this.dbService.db
        .select({
          product: products,
          variant: productVariants,
          balance: inventoryBalances,
        })
        .from(backInStockAlerts)
        .innerJoin(products, eq(backInStockAlerts.productId, products.id))
        .innerJoin(
          productVariants,
          eq(backInStockAlerts.variantId, productVariants.id),
        )
        .leftJoin(
          inventoryBalances,
          eq(inventoryBalances.variantId, productVariants.id),
        )
        .where(eq(backInStockAlerts.status, "active")),
      this.dbService.db
        .select({
          total: sql<number>`count(*)::int`,
          activeCount: sql<number>`count(*) filter (where ${backInStockAlerts.status} = 'active')::int`,
          notifiedCount: sql<number>`count(*) filter (where ${backInStockAlerts.status} = 'notified')::int`,
          cancelledCount: sql<number>`count(*) filter (where ${backInStockAlerts.status} = 'cancelled')::int`,
        })
        .from(backInStockAlerts),
    ]);

    const filteredTotalRes = await this.dbService.db
      .select({ total: sql<number>`count(*)::int` })
      .from(backInStockAlerts)
      .innerJoin(products, eq(backInStockAlerts.productId, products.id))
      .innerJoin(
        productVariants,
        eq(backInStockAlerts.variantId, productVariants.id),
      )
      .where(whereClause);

    const readyToNotifyCount = allActiveRows.filter(({ product, variant, balance }) =>
      resolvePublicAvailability({
        productStatus: product.status,
        productDeletedAt: product.deletedAt,
        variantStatus: variant.status,
        variantDeletedAt: variant.deletedAt,
        isCustomTailoring: variant.isCustomTailoring,
        onHandQty: balance?.onHandQty ?? 0,
        reservedQty: balance?.reservedQty ?? 0,
        verificationStatus: balance?.verificationStatus ?? "unverified",
        isTracked: balance?.isTracked ?? true,
        comingSoon: balance?.comingSoon ?? false,
        lowStockThreshold: balance?.lowStockThreshold ?? null,
        globalLowStockThreshold: policy.lowStockThreshold,
        revealLowStockPublicly: policy.revealLowStockPublicly,
      }).purchasable,
    ).length;

    const total = filteredTotalRes[0]?.total ?? 0;
    const sc = summaryCounts[0];

    return {
      data: rows.map(({ alert, product, variant, balance }) => {
        const res = resolvePublicAvailability({
          productStatus: product.status,
          productDeletedAt: product.deletedAt,
          variantStatus: variant.status,
          variantDeletedAt: variant.deletedAt,
          isCustomTailoring: variant.isCustomTailoring,
          onHandQty: balance?.onHandQty ?? 0,
          reservedQty: balance?.reservedQty ?? 0,
          verificationStatus: balance?.verificationStatus ?? "unverified",
          isTracked: balance?.isTracked ?? true,
          comingSoon: balance?.comingSoon ?? false,
          lowStockThreshold: balance?.lowStockThreshold ?? null,
          globalLowStockThreshold: policy.lowStockThreshold,
          revealLowStockPublicly: policy.revealLowStockPublicly,
        });
        const onHand = balance?.onHandQty ?? 0;
        const reserved = balance?.reservedQty ?? 0;
        return {
          id: alert.id,
          productId: product.id,
          productSlug: product.slug,
          productName: product.name,
          variantId: variant.id,
          sku: variant.sku,
          size: variant.size,
          colourName: variant.colourName,
          email: alert.email,
          status: alert.status as BackInStockAlertAdminDto["status"],
          availableQty: Math.max(0, onHand - reserved),
          verificationStatus: balance?.verificationStatus ?? "unverified",
          publicAvailability: res.availabilityStatus,
          purchasable: res.purchasable,
          createdAt: alert.createdAt.toISOString(),
          notifiedAt: alert.notifiedAt ? alert.notifiedAt.toISOString() : null,
          updatedAt: alert.updatedAt.toISOString(),
        };
      }),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary: {
        activeCount: sc?.activeCount ?? 0,
        readyToNotifyCount,
        notifiedCount: sc?.notifiedCount ?? 0,
        cancelledCount: sc?.cancelledCount ?? 0,
      },
    };
  }

  async notifyBackInStockAlerts(
    actor: AuthenticatedActorDto,
    input: NotifyBackInStockAlertsInput,
    requestId?: string,
  ): Promise<NotifyBackInStockAlertsResponseDto> {
    const policy = await this.getStoreInventoryPolicy();
    const channelPolicy = this.notificationsService.getChannelPolicy();
    const emailChannelReady =
      channelPolicy.emailConfigured && channelPolicy.sendingDomainVerified;

    const conditions = [eq(backInStockAlerts.status, "active")];
    if (input.alertIds?.length) {
      conditions.push(inArray(backInStockAlerts.id, input.alertIds));
    } else if (input.variantId) {
      conditions.push(eq(backInStockAlerts.variantId, input.variantId));
    }

    const candidates = await this.dbService.db
      .select({
        alert: backInStockAlerts,
        product: products,
        variant: productVariants,
        balance: inventoryBalances,
      })
      .from(backInStockAlerts)
      .innerJoin(products, eq(backInStockAlerts.productId, products.id))
      .innerJoin(
        productVariants,
        eq(backInStockAlerts.variantId, productVariants.id),
      )
      .leftJoin(
        inventoryBalances,
        eq(inventoryBalances.variantId, productVariants.id),
      )
      .where(and(...conditions));

    let skippedNotPurchasableCount = 0;
    const ready: typeof candidates = [];
    for (const row of candidates) {
      const avail = resolvePublicAvailability({
        productStatus: row.product.status,
        productDeletedAt: row.product.deletedAt,
        variantStatus: row.variant.status,
        variantDeletedAt: row.variant.deletedAt,
        isCustomTailoring: row.variant.isCustomTailoring,
        onHandQty: row.balance?.onHandQty ?? 0,
        reservedQty: row.balance?.reservedQty ?? 0,
        verificationStatus: row.balance?.verificationStatus ?? "unverified",
        isTracked: row.balance?.isTracked ?? true,
        comingSoon: row.balance?.comingSoon ?? false,
        lowStockThreshold: row.balance?.lowStockThreshold ?? null,
        globalLowStockThreshold: policy.lowStockThreshold,
        revealLowStockPublicly: policy.revealLowStockPublicly,
      });
      if (avail.purchasable) {
        ready.push(row);
      } else {
        skippedNotPurchasableCount += 1;
      }
    }

    if (ready.length === 0) {
      return {
        notifiedCount: 0,
        skippedNotPurchasableCount,
        alertIds: [],
        emailChannelReady,
        message:
          skippedNotPurchasableCount > 0
            ? "Skipped alerts because selected SKU(s) are not yet verified and available for purchase."
            : "No active matching back-in-stock alerts found.",
      };
    }

    const emailEventIds: Array<string | null> = [];
    const notifiedIds: string[] = [];
    const now = new Date();

    const candidateEmails = Array.from(
      new Set(ready.map((r) => r.alert.email.trim().toLowerCase())),
    );
    const suppressedRows =
      candidateEmails.length > 0
        ? await this.dbService.db
            .select({ email: emailSuppressions.email })
            .from(emailSuppressions)
            .where(
              inArray(
                sql`LOWER(${emailSuppressions.email})`,
                candidateEmails,
              ),
            )
        : [];
    const suppressedSet = new Set(
      suppressedRows.map((s) => s.email.trim().toLowerCase()),
    );
    const deliverable = ready.filter(
      (r) => !suppressedSet.has(r.alert.email.trim().toLowerCase()),
    );

    if (deliverable.length === 0) {
      return {
        notifiedCount: 0,
        skippedNotPurchasableCount,
        alertIds: [],
        emailChannelReady,
        message:
          "Skipped matching restock alerts because recipient email(s) are suppressed.",
      };
    }

    await this.dbService.withTransaction(async (tx) => {
      for (const row of deliverable) {
        const [updated] = await tx
          .update(backInStockAlerts)
          .set({ status: "notified", notifiedAt: now, updatedAt: now })
          .where(
            and(
              eq(backInStockAlerts.id, row.alert.id),
              eq(backInStockAlerts.status, "active"),
            ),
          )
          .returning({ id: backInStockAlerts.id });
        if (!updated) continue;

        notifiedIds.push(updated.id);
        const eventId = await this.notificationsService.recordEmailEventTx(tx, {
          idempotencyKey: `back-in-stock:${row.alert.id}:${now.toISOString().slice(0, 10)}`,
          templateKey: "back_in_stock",
          category: "transactional",
          recipientEmail: row.alert.email,
          variables: {
            productName: row.product.name,
            productSlug: row.product.slug,
            size: row.variant.size,
            colourName: row.variant.colourName,
            sku: row.variant.sku,
          },
        });
        emailEventIds.push(eventId);
      }

      if (notifiedIds.length > 0) {
        await this.auditService.record(
          {
            actor,
            action: "inventory.stock_alerts.notified",
            entityType: "back_in_stock_alert",
            entityId: notifiedIds[0]!,
            summary: `Queued restock notifications for ${notifiedIds.length} back-in-stock waitlist alert(s)`,
            changesJson: {
              alertIds: notifiedIds,
              skippedNotPurchasableCount,
              emailChannelReady,
            },
            requestId,
          },
          tx,
        );
      }
    });

    await this.notificationsService.dispatchOutboxAfterCommit(emailEventIds);

    return {
      notifiedCount: notifiedIds.length,
      skippedNotPurchasableCount,
      alertIds: notifiedIds,
      emailChannelReady,
      message: emailChannelReady
        ? `Queued ${notifiedIds.length} restock email(s) via Resend.`
        : `Recorded ${notifiedIds.length} restock email event(s) in the outbox (Resend credentials/domain verification required to transmit externally).`,
    };
  }
}

