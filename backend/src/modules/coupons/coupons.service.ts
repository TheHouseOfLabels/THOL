import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  formatMoneyMinor,
  type AdminCouponsQueryInput,
  type AuthenticatedActorDto,
  type CouponAdminDto,
  type CouponValidationResultDto,
  type CreateCouponInput,
  type UpdateCouponInput,
} from "@thol/contracts";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  cartItems,
  carts,
  collectionProducts,
  couponRedemptions,
  coupons,
  productCategories,
  productMarketPrices,
  products,
  productVariants,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { MarketsService } from "../markets/markets.service";

export interface EvaluableCartLine {
  productId: string;
  lineSubtotalPaise: number;
  categoryIds: string[];
  collectionIds: string[];
}

export interface EvaluatedCouponAllocation {
  valid: boolean;
  coupon: typeof coupons.$inferSelect | null;
  code: string;
  discountPaise: number;
  eligibleSubtotalPaise: number;
  lineAllocationsPaise: Map<number, number>;
  message: string;
}

function mapCouponToDto(row: typeof coupons.$inferSelect): CouponAdminDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    discountType: row.discountType,
    discountValue: row.discountValue,
    minOrderPaise: row.minOrderPaise,
    maxDiscountPaise: row.maxDiscountPaise,
    startsAt: row.startsAt ? row.startsAt.toISOString() : null,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    usageLimit: row.usageLimit,
    perCustomerLimit: row.perCustomerLimit,
    timesUsed: row.timesUsed,
    applicableProductIds: row.applicableProductIds ?? [],
    applicableCategoryIds: row.applicableCategoryIds ?? [],
    applicableCollectionIds: row.applicableCollectionIds ?? [],
    marketScope: (row.marketScope as "all" | "selected") ?? "all",
    allowedCountryCodes: row.allowedCountryCodes ?? [],
    currencyCode: row.currencyCode ? row.currencyCode.trim() : null,
    isActive: row.isActive,
    createdByStaffId: row.createdByStaffId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class CouponsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly marketsService: MarketsService,
  ) {}

  async listCoupons(query: AdminCouponsQueryInput) {
    const conditions = [];
    if (query.q) {
      const pattern = `%${query.q}%`;
      conditions.push(or(ilike(coupons.code, pattern), ilike(coupons.name, pattern)));
    }
    if (query.active !== undefined) {
      conditions.push(eq(coupons.isActive, query.active));
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [rows, totalRows] = await Promise.all([
      this.dbService.db
        .select()
        .from(coupons)
        .where(whereClause)
        .orderBy(desc(coupons.createdAt))
        .limit(query.limit)
        .offset(offset),
      this.dbService.db
        .select({ count: sql<number>`count(*)::int` })
        .from(coupons)
        .where(whereClause),
    ]);

    const total = totalRows[0]?.count ?? 0;
    return {
      data: rows.map(mapCouponToDto),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getCouponById(couponId: string): Promise<CouponAdminDto> {
    const [row] = await this.dbService.db
      .select()
      .from(coupons)
      .where(eq(coupons.id, couponId))
      .limit(1);

    if (!row) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Coupon not found",
      });
    }
    return mapCouponToDto(row);
  }

  async createCoupon(
    actor: AuthenticatedActorDto,
    input: CreateCouponInput,
  ): Promise<CouponAdminDto> {
    try {
      const created = await this.dbService.withTransaction(async (tx) => {
        const [row] = await tx
          .insert(coupons)
          .values({
            code: input.code.toUpperCase().trim(),
            name: input.name,
            description: input.description ?? null,
            discountType: input.discountType,
            discountValue: input.discountValue,
            minOrderPaise: input.minOrderPaise,
            maxDiscountPaise: input.maxDiscountPaise ?? null,
            startsAt: input.startsAt ? new Date(input.startsAt) : null,
            expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
            usageLimit: input.usageLimit ?? null,
            perCustomerLimit: input.perCustomerLimit ?? null,
            applicableProductIds: input.applicableProductIds ?? [],
            applicableCategoryIds: input.applicableCategoryIds ?? [],
            applicableCollectionIds: input.applicableCollectionIds ?? [],
            marketScope: input.marketScope ?? "all",
            allowedCountryCodes: (input.allowedCountryCodes ?? []).map((c) =>
              c.toUpperCase(),
            ),
            currencyCode: input.currencyCode
              ? input.currencyCode.toUpperCase()
              : input.discountType === "fixed" ||
                  input.minOrderPaise > 0 ||
                  input.maxDiscountPaise
                ? "INR"
                : null,
            isActive: input.isActive,
            createdByStaffId: actor.staffId,
          })
          .returning();

        await this.auditService.record(
          {
            actor,
            action: "coupon.create",
            entityType: "coupon",
            entityId: row!.id,
            summary: `Created coupon ${row!.code}`,
            changesJson: {
              code: row!.code,
              discountType: row!.discountType,
              discountValue: row!.discountValue,
              usageLimit: row!.usageLimit,
            },
          },
          tx,
        );

        return row!;
      });

      return mapCouponToDto(created);
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === "23505") {
        throw new ConflictException({
          code: "DUPLICATE_COUPON_CODE",
          message: `Coupon code ${input.code} already exists`,
        });
      }
      throw err;
    }
  }

  async updateCoupon(
    actor: AuthenticatedActorDto,
    couponId: string,
    input: UpdateCouponInput,
  ): Promise<CouponAdminDto> {
    const updated = await this.dbService.withTransaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(coupons)
        .where(eq(coupons.id, couponId))
        .for("update")
        .limit(1);

      if (!existing) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Coupon not found",
        });
      }

      const nextType = input.discountType ?? existing.discountType;
      const nextValue = input.discountValue ?? existing.discountValue;
      const nextStartsAt =
        input.startsAt !== undefined
          ? input.startsAt
            ? new Date(input.startsAt)
            : null
          : existing.startsAt;
      const nextExpiresAt =
        input.expiresAt !== undefined
          ? input.expiresAt
            ? new Date(input.expiresAt)
            : null
          : existing.expiresAt;
      const nextCurrencyCode =
        input.currencyCode !== undefined
          ? input.currencyCode
            ? input.currencyCode.trim().toUpperCase()
            : null
          : existing.currencyCode
            ? existing.currencyCode.trim().toUpperCase()
            : null;

      if (nextType === "percentage" && nextValue > 90) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Percentage coupon discount cannot exceed 90%",
        });
      }

      if (nextStartsAt && nextExpiresAt && nextStartsAt >= nextExpiresAt) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Coupon start date must be earlier than expiration date",
        });
      }

      if (nextType === "fixed" && !nextCurrencyCode) {
        throw new BadRequestException({
          code: "VALIDATION_ERROR",
          message: "Fixed-discount coupons require a non-null currencyCode",
        });
      }

      if (
        input.usageLimit !== undefined &&
        input.usageLimit !== null &&
        input.usageLimit < existing.timesUsed
      ) {
        throw new ConflictException({
          code: "USAGE_LIMIT_BELOW_USED",
          message: `Usage limit cannot be lower than current redemptions (${existing.timesUsed})`,
        });
      }

      const [row] = await tx
        .update(coupons)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.discountType !== undefined
            ? { discountType: input.discountType }
            : {}),
          ...(input.discountValue !== undefined
            ? { discountValue: input.discountValue }
            : {}),
          ...(input.minOrderPaise !== undefined
            ? { minOrderPaise: input.minOrderPaise }
            : {}),
          ...(input.maxDiscountPaise !== undefined
            ? { maxDiscountPaise: input.maxDiscountPaise }
            : {}),
          ...(input.startsAt !== undefined
            ? { startsAt: input.startsAt ? new Date(input.startsAt) : null }
            : {}),
          ...(input.expiresAt !== undefined
            ? { expiresAt: input.expiresAt ? new Date(input.expiresAt) : null }
            : {}),
          ...(input.usageLimit !== undefined
            ? { usageLimit: input.usageLimit }
            : {}),
          ...(input.perCustomerLimit !== undefined
            ? { perCustomerLimit: input.perCustomerLimit }
            : {}),
          ...(input.applicableProductIds !== undefined
            ? { applicableProductIds: input.applicableProductIds }
            : {}),
          ...(input.applicableCategoryIds !== undefined
            ? { applicableCategoryIds: input.applicableCategoryIds }
            : {}),
          ...(input.applicableCollectionIds !== undefined
            ? { applicableCollectionIds: input.applicableCollectionIds }
            : {}),
          ...(input.marketScope !== undefined
            ? { marketScope: input.marketScope }
            : {}),
          ...(input.allowedCountryCodes !== undefined
            ? {
                allowedCountryCodes: input.allowedCountryCodes.map((c) =>
                  c.toUpperCase(),
                ),
              }
            : {}),
          ...(input.currencyCode !== undefined
            ? {
                currencyCode: input.currencyCode
                  ? input.currencyCode.toUpperCase()
                  : null,
              }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(eq(coupons.id, couponId))
        .returning();

      await this.auditService.record(
        {
          actor,
          action: "coupon.update",
          entityType: "coupon",
          entityId: couponId,
          summary: `Updated coupon ${row!.code}`,
          changesJson: input as Record<string, unknown>,
        },
        tx,
      );

      return row!;
    });

    return mapCouponToDto(updated);
  }

  /**
   * Authoritative server-side coupon evaluation. When `lockRow` is true (during checkout submit),
   * locks the coupon row with FOR UPDATE inside the active transaction to serialize redemptions.
   */
  async evaluateCouponForLines(
    db: DrizzleDb,
    params: {
      code: string;
      lines: EvaluableCartLine[];
      customerId?: string | null;
      customerEmail?: string | null;
      guestTokenHash?: string | null;
      marketCountryCode?: string;
      currencyCode?: string;
      currencyMinorUnit?: number;
      locale?: string;
      lockRow?: boolean;
      now?: Date;
    },
  ): Promise<EvaluatedCouponAllocation> {
    const normalizedCode = params.code.trim().toUpperCase();
    const emptyAlloc = new Map<number, number>();
    if (!normalizedCode) {
      return {
        valid: false,
        coupon: null,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        lineAllocationsPaise: emptyAlloc,
        message: "Coupon code cannot be empty",
      };
    }

    const baseQuery = db
      .select()
      .from(coupons)
      .where(eq(coupons.code, normalizedCode));
    const rows = params.lockRow
      ? await baseQuery.for("update").limit(1)
      : await baseQuery.limit(1);

    const coupon = rows[0];
    if (!coupon) {
      return {
        valid: false,
        coupon: null,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        lineAllocationsPaise: emptyAlloc,
        message: `Coupon code ${normalizedCode} does not exist`,
      };
    }

    const now = params.now ?? new Date();
    if (!coupon.isActive) {
      return {
        valid: false,
        coupon,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        lineAllocationsPaise: emptyAlloc,
        message: `Coupon ${normalizedCode} is currently inactive`,
      };
    }

    if (coupon.startsAt && now < coupon.startsAt) {
      return {
        valid: false,
        coupon,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        lineAllocationsPaise: emptyAlloc,
        message: `Coupon ${normalizedCode} is not active yet`,
      };
    }

    if (coupon.expiresAt && now > coupon.expiresAt) {
      return {
        valid: false,
        coupon,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        lineAllocationsPaise: emptyAlloc,
        message: `Coupon ${normalizedCode} has expired`,
      };
    }

    // Strict market & currency isolation: never apply INR fixed amount/cap/min-order against USD/CAD/AUD!
    const targetMarket = (params.marketCountryCode || "IN").toUpperCase();
    const targetCurrency = (params.currencyCode || "INR").toUpperCase();
    if (
      coupon.marketScope === "selected" &&
      !(coupon.allowedCountryCodes ?? [])
        .map((c) => c.toUpperCase())
        .includes(targetMarket)
    ) {
      return {
        valid: false,
        coupon,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        lineAllocationsPaise: emptyAlloc,
        message: `Coupon ${normalizedCode} is not valid for orders shipped to ${targetMarket}.`,
      };
    }

    const couponCurrency = coupon.currencyCode
      ? coupon.currencyCode.trim().toUpperCase()
      : null;
    const hasMonetaryRule =
      coupon.discountType === "fixed" ||
      coupon.minOrderPaise > 0 ||
      coupon.maxDiscountPaise !== null;
    if (hasMonetaryRule) {
      const effectiveRuleCurrency = couponCurrency ?? "INR";
      if (effectiveRuleCurrency !== targetCurrency) {
        return {
          valid: false,
          coupon,
          code: normalizedCode,
          discountPaise: 0,
          eligibleSubtotalPaise: 0,
          lineAllocationsPaise: emptyAlloc,
          message: `Coupon ${normalizedCode} is denominated in ${effectiveRuleCurrency} and cannot be applied to ${targetCurrency} orders.`,
        };
      }
    }

    if (coupon.usageLimit !== null && coupon.timesUsed >= coupon.usageLimit) {
      return {
        valid: false,
        coupon,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        lineAllocationsPaise: emptyAlloc,
        message: `Coupon ${normalizedCode} redemption limit has been reached`,
      };
    }

    if (coupon.perCustomerLimit !== null) {
      const identityClauses = [];
      if (params.customerId) {
        identityClauses.push(eq(couponRedemptions.customerId, params.customerId));
      }
      if (params.customerEmail) {
        identityClauses.push(
          sql`LOWER(${couponRedemptions.customerEmail}) = ${params.customerEmail.trim().toLowerCase()}`,
        );
      }
      if (params.guestTokenHash) {
        identityClauses.push(
          eq(couponRedemptions.guestTokenHash, params.guestTokenHash),
        );
      }

      if (identityClauses.length > 0) {
        const [usedRow] = await db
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
          return {
            valid: false,
            coupon,
            code: normalizedCode,
            discountPaise: 0,
            eligibleSubtotalPaise: 0,
            lineAllocationsPaise: emptyAlloc,
            message: `Per-customer redemption limit reached for ${normalizedCode}`,
          };
        }
      }
    }

    const prodSet = new Set(coupon.applicableProductIds ?? []);
    const catSet = new Set(coupon.applicableCategoryIds ?? []);
    const colSet = new Set(coupon.applicableCollectionIds ?? []);
    const hasScopeFilter = prodSet.size > 0 || catSet.size > 0 || colSet.size > 0;

    const eligibleIndexes: number[] = [];
    let eligibleSubtotalPaise = 0;

    params.lines.forEach((line, idx) => {
      const isEligible = !hasScopeFilter
        ? true
        : prodSet.has(line.productId) ||
          line.categoryIds.some((cId) => catSet.has(cId)) ||
          line.collectionIds.some((cId) => colSet.has(cId));

      if (isEligible) {
        eligibleIndexes.push(idx);
        eligibleSubtotalPaise += line.lineSubtotalPaise;
      }
    });

    if (eligibleIndexes.length === 0 || eligibleSubtotalPaise === 0) {
      return {
        valid: false,
        coupon,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        lineAllocationsPaise: emptyAlloc,
        message: `Coupon ${normalizedCode} does not apply to items in this bag`,
      };
    }

    if (eligibleSubtotalPaise < coupon.minOrderPaise) {
      return {
        valid: false,
        coupon,
        code: normalizedCode,
        discountPaise: 0,
        eligibleSubtotalPaise,
        lineAllocationsPaise: emptyAlloc,
        message: `Minimum eligible order value of ${formatMoneyMinor(
          coupon.minOrderPaise,
          targetCurrency,
          params.locale || (targetCurrency === "INR" ? "en-IN" : "en-US"),
          params.currencyMinorUnit ?? 2,
          { trimZeroDecimals: true },
        )} required for ${normalizedCode}`,
      };
    }

    let rawDiscountPaise =
      coupon.discountType === "fixed"
        ? coupon.discountValue
        : Math.round((eligibleSubtotalPaise * coupon.discountValue) / 100);

    if (coupon.maxDiscountPaise !== null) {
      rawDiscountPaise = Math.min(rawDiscountPaise, coupon.maxDiscountPaise);
    }

    const totalDiscountPaise = Math.max(
      0,
      Math.min(rawDiscountPaise, eligibleSubtotalPaise),
    );

    const allocations = new Map<number, number>();
    let allocatedSoFar = 0;
    for (const lineIdx of eligibleIndexes) {
      const lineSub = params.lines[lineIdx]!.lineSubtotalPaise;
      const rawPart = Math.floor(
        (totalDiscountPaise * lineSub) / eligibleSubtotalPaise,
      );
      const cappedPart = Math.min(rawPart, lineSub);
      allocations.set(lineIdx, cappedPart);
      allocatedSoFar += cappedPart;
    }

    let remainder = totalDiscountPaise - allocatedSoFar;
    for (const lineIdx of eligibleIndexes) {
      if (remainder <= 0) break;
      const lineSub = params.lines[lineIdx]!.lineSubtotalPaise;
      const current = allocations.get(lineIdx) ?? 0;
      const headroom = lineSub - current;
      if (headroom > 0) {
        allocations.set(lineIdx, current + 1);
        remainder -= 1;
      }
    }

    return {
      valid: true,
      coupon,
      code: normalizedCode,
      discountPaise: totalDiscountPaise,
      eligibleSubtotalPaise,
      lineAllocationsPaise: allocations,
      message: `${normalizedCode} applied`,
    };
  }

  toPublicValidationDto(res: EvaluatedCouponAllocation): CouponValidationResultDto {
    return {
      valid: res.valid,
      code: res.code,
      discountType: res.coupon?.discountType ?? null,
      discountPaise: res.discountPaise,
      eligibleSubtotalPaise: res.eligibleSubtotalPaise,
      message: res.message,
    };
  }

  async consumeRedemptionTx(
    tx: DrizzleDb,
    params: {
      couponId: string;
      orderId: string;
      customerId: string | null;
      customerEmail: string;
      guestTokenHash: string | null;
      discountAppliedPaise: number;
    },
  ): Promise<void> {
    const updatedRows = await tx
      .update(coupons)
      .set({
        timesUsed: sql`${coupons.timesUsed} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(coupons.id, params.couponId),
          sql`(${coupons.usageLimit} IS NULL OR ${coupons.timesUsed} < ${coupons.usageLimit})`,
        ),
      )
      .returning({ id: coupons.id });

    if (updatedRows.length === 0) {
      throw new ConflictException({
        code: "COUPON_EXHAUSTED",
        message: "Coupon usage limit reached during checkout confirmation",
      });
    }

    await tx.insert(couponRedemptions).values({
      couponId: params.couponId,
      orderId: params.orderId,
      customerId: params.customerId,
      customerEmail: params.customerEmail.toLowerCase(),
      guestTokenHash: params.guestTokenHash,
      discountAppliedPaise: params.discountAppliedPaise,
    });
  }

  async releaseRedemptionTx(tx: DrizzleDb, orderId: string): Promise<void> {
    const releasedRows = await tx
      .update(couponRedemptions)
      .set({ releasedAt: new Date() })
      .where(
        and(
          eq(couponRedemptions.orderId, orderId),
          isNull(couponRedemptions.releasedAt),
        ),
      )
      .returning({ couponId: couponRedemptions.couponId });

      for (const rel of releasedRows) {
        await tx
          .update(coupons)
          .set({
            timesUsed: sql`GREATEST(0, ${coupons.timesUsed} - 1)`,
            updatedAt: new Date(),
          })
          .where(eq(coupons.id, rel.couponId));
      }
  }

  async validateCartCoupon(
    owner: StoreOwnerContext | null,
    code: string,
    countryCode?: string | null,
  ): Promise<CouponValidationResultDto> {
    if (!owner) {
      return {
        valid: false,
        code: code.trim().toUpperCase(),
        discountType: null,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        message: "Add garments to your bag before applying a promo code",
      };
    }

    const [activeCart] = await this.dbService.db
      .select()
      .from(carts)
      .where(
        owner.kind === "customer"
          ? and(eq(carts.customerId, owner.customerId), eq(carts.status, "active"))
          : and(
              eq(carts.guestTokenHash, owner.guestTokenHash),
              eq(carts.status, "active"),
            ),
      )
      .limit(1);

    if (!activeCart) {
      return {
        valid: false,
        code: code.trim().toUpperCase(),
        discountType: null,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        message: "Add garments to your bag before applying a promo code",
      };
    }

    const rows = await this.dbService.db
      .select({
        item: cartItems,
        variant: productVariants,
        product: products,
      })
      .from(cartItems)
      .innerJoin(productVariants, eq(cartItems.variantId, productVariants.id))
      .innerJoin(products, eq(cartItems.productId, products.id))
      .where(eq(cartItems.cartId, activeCart.id))
      .orderBy(asc(cartItems.createdAt));

    if (rows.length === 0) {
      return {
        valid: false,
        code: code.trim().toUpperCase(),
        discountType: null,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        message: "Shopping bag is empty",
      };
    }

    const market = await this.marketsService.resolveActiveMarket(countryCode);
    const productIds = Array.from(new Set(rows.map((r) => r.product.id)));
    const [extraCats, colRows, mpRows] = await Promise.all([
      this.dbService.db
        .select()
        .from(productCategories)
        .where(inArray(productCategories.productId, productIds)),
      this.dbService.db
        .select()
        .from(collectionProducts)
        .where(inArray(collectionProducts.productId, productIds)),
      this.dbService.db
        .select()
        .from(productMarketPrices)
        .where(
          and(
            inArray(productMarketPrices.productId, productIds),
            eq(productMarketPrices.countryCode, market.countryCode),
          ),
        ),
    ]);
    const mpMap = new Map(mpRows.map((m) => [m.productId, m]));

    const catMap = new Map<string, string[]>();
    for (const r of rows) {
      const s = new Set<string>([r.product.mainCategoryId]);
      if (r.product.subcategoryId) s.add(r.product.subcategoryId);
      catMap.set(r.product.id, Array.from(s));
    }
    for (const ec of extraCats) {
      const list = catMap.get(ec.productId) ?? [];
      if (!list.includes(ec.categoryId)) list.push(ec.categoryId);
      catMap.set(ec.productId, list);
    }

    const colMap = new Map<string, string[]>();
    for (const cp of colRows) {
      const list = colMap.get(cp.productId) ?? [];
      if (!list.includes(cp.collectionId)) list.push(cp.collectionId);
      colMap.set(cp.productId, list);
    }

    const lines: EvaluableCartLine[] = [];
    for (const { item, variant, product } of rows) {
      if (
        product.status !== "active" ||
        product.deletedAt !== null ||
        variant.status !== "active" ||
        variant.deletedAt !== null
      ) {
        continue;
      }
      const resolved = this.marketsService.resolveProductPrice({
        market,
        productSellingPricePaise: product.sellingPricePaise,
        productCompareAtPricePaise: product.compareAtPricePaise,
        productCustomTailoringSurchargePaise:
          product.customTailoringSurchargePaise,
        variantPriceOverridePaise: variant.priceOverridePaise,
        marketPriceRow: mpMap.get(product.id) ?? null,
      });
      if (!resolved.availableInMarket) continue;
      const surcharge = variant.isCustomTailoring
        ? resolved.customTailoringSurchargeMinor
        : 0;
      lines.push({
        productId: product.id,
        lineSubtotalPaise: (resolved.sellingPriceMinor + surcharge) * item.quantity,
        categoryIds: catMap.get(product.id) ?? [],
        collectionIds: colMap.get(product.id) ?? [],
      });
    }

    if (lines.length === 0) {
      return {
        valid: false,
        code: code.trim().toUpperCase(),
        discountType: null,
        discountPaise: 0,
        eligibleSubtotalPaise: 0,
        message: `No items in your bag are available for ${market.countryName}`,
      };
    }

    const res = await this.evaluateCouponForLines(this.dbService.db, {
      code,
      lines,
      customerId: owner.kind === "customer" ? owner.customerId : null,
      customerEmail: owner.kind === "customer" ? owner.email : null,
      guestTokenHash: owner.kind === "guest" ? owner.guestTokenHash : null,
      marketCountryCode: market.countryCode,
      currencyCode: market.currencyCode,
      currencyMinorUnit: market.currencyMinorUnit,
      locale: market.locale,
      lockRow: false,
    });
    return this.toPublicValidationDto(res);
  }
}
