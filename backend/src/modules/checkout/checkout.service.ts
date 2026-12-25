import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  formatMoneyMinor,
  validatePostalCodeForMarket,
  type AuthenticatedActorDto,
  type CheckoutQuoteDto,
  type CheckoutQuoteLineItemDto,
  type CheckoutQuoteRequestInput,
  type CheckoutSubmitRequestInput,
  type CheckoutSubmitResponseDto,
  type OrderStatus,
  type RegionalShippingRule,
  type TaxPricingMode,
} from "@thol/contracts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, lte } from "drizzle-orm";
import type { BackendEnv } from "../../config/env.schema";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  cartItems,
  carts,
  checkoutAttempts,
  checkoutQuotes,
  collectionProducts,
  customerAddresses,
  idempotencyRecords,
  inventoryBalances,
  orderAddresses,
  orderItemCustomizations,
  orderItems,
  orders,
  orderStatusHistory,
  productCategories,
  productMarketPrices,
  productMedia,
  products,
  productVariants,
  storeSettings,
  taxClasses,
  userProfiles,
} from "../../database/schema";
import type { StoreOwnerContext } from "../commerce/store-session.service";
import { CouponsService, type EvaluableCartLine } from "../coupons/coupons.service";
import { InventoryReservationService } from "../inventory/inventory-reservation.service";
import {
  MarketsService,
  type ResolvedMarketContext,
} from "../markets/markets.service";
import { NotificationsService } from "../notifications/notifications.service";
import { OrdersService, recomputeCustomerStatsTx } from "../orders/orders.service";
import { PaymentGatewayRegistry } from "../payments/payment-gateway.registry";
import { PaymentsService } from "../payments/payments.service";

interface ComputedCheckoutBreakdown {
  cart: typeof carts.$inferSelect;
  settings: typeof storeSettings.$inferSelect;
  market: ResolvedMarketContext;
  quoteItems: CheckoutQuoteLineItemDto[];
  lineMeta: Array<{
    product: typeof products.$inferSelect;
    variant: typeof productVariants.$inferSelect;
    customMeasurements: string | null;
    imageUrl: string | null;
    taxClass: typeof taxClasses.$inferSelect | null;
    customTailoringSurchargeMinor: number;
  }>;
  couponId: string | null;
  couponCode: string | null;
  couponMessage: string | null;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  shippingPaise: number;
  shippingSurchargeTotalMinor: number;
  codFeePaise: number;
  roundingAdjustmentPaise: number;
  totalPayablePaise: number;
  taxPricingMode: TaxPricingMode;
  hasCustomTailoring: boolean;
  codEligibility: {
    eligible: boolean;
    reason: string | null;
  };
  policyNotices: string[];
}

function stableOwnerKey(owner: StoreOwnerContext): string {
  return owner.kind === "customer"
    ? `cust:${owner.customerId}`
    : `guest:${owner.guestTokenHash}`;
}

function sha256Json(obj: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(obj ?? {}))
    .digest("hex");
}

@Injectable()
export class CheckoutService {
  constructor(
    private readonly configService: ConfigService<BackendEnv, true>,
    private readonly dbService: DatabaseService,
    private readonly couponsService: CouponsService,
    private readonly reservationService: InventoryReservationService,
    private readonly ordersService: OrdersService,
    private readonly paymentsService: PaymentsService,
    private readonly gatewayRegistry: PaymentGatewayRegistry,
    private readonly notificationsService: NotificationsService,
    private readonly marketsService: MarketsService,
  ) {}

  private computeUnitPricePaise(params: {
    sellingPricePaise: number;
    priceOverridePaise: number | null;
    isCustomTailoring: boolean;
    customTailoringSurchargePaise: number;
  }): number {
    const base = params.priceOverridePaise ?? params.sellingPricePaise;
    const surcharge = params.isCustomTailoring
      ? params.customTailoringSurchargePaise
      : 0;
    return base + surcharge;
  }

  private resolveRegionalRule(
    rules: RegionalShippingRule[] | null | undefined,
    stateName: string | undefined,
  ): RegionalShippingRule | null {
    if (!rules || rules.length === 0 || !stateName) return null;
    const normalized = stateName.trim().toLowerCase();
    return (
      rules.find((r) =>
        r.states.some((st) => st.trim().toLowerCase() === normalized),
      ) ?? null
    );
  }

  private async evaluateAuthoritativeCheckout(
    db: DrizzleDb,
    owner: StoreOwnerContext,
    input: {
      shippingMethod: "standard" | "expedited" | "atelier_pickup";
      paymentMethod: "upi" | "card" | "netbanking" | "cod";
      shippingState?: string;
      shippingCountryCode?: string;
      couponCode?: string | null;
      customerEmail?: string | null;
      lockCoupon?: boolean;
    },
  ): Promise<ComputedCheckoutBreakdown> {
    const [settings] = await db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1);

    if (!settings) {
      throw new UnprocessableEntityException({
        code: "STORE_SETTINGS_MISSING",
        message: "Store checkout settings are not initialized",
      });
    }

    const requestedCode = (input.shippingCountryCode || "IN")
      .trim()
      .toUpperCase();
    const market =
      requestedCode === "IN"
        ? await this.marketsService.getDefaultMarket(db)
        : await this.marketsService.getMarketByCode(requestedCode, db);
    if (!market || !market.isActive) {
      throw new UnprocessableEntityException({
        code: "MARKET_NOT_ACTIVE",
        message: `Shipping and checkout are not currently enabled for destination country '${requestedCode}'.`,
      });
    }

    const isForeignMarket = !market.isDefault;

    const [activeCart] = await db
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
      throw new BadRequestException({
        code: "EMPTY_CART",
        message: "Shopping bag is empty",
      });
    }

    const rows = await db
      .select({
        item: cartItems,
        variant: productVariants,
        product: products,
        balance: inventoryBalances,
      })
      .from(cartItems)
      .innerJoin(productVariants, eq(cartItems.variantId, productVariants.id))
      .innerJoin(products, eq(cartItems.productId, products.id))
      .leftJoin(
        inventoryBalances,
        eq(inventoryBalances.variantId, productVariants.id),
      )
      .where(eq(cartItems.cartId, activeCart.id))
      .orderBy(asc(cartItems.createdAt));

    if (rows.length === 0) {
      throw new BadRequestException({
        code: "EMPTY_CART",
        message: "Shopping bag is empty",
      });
    }

    const productIds = Array.from(new Set(rows.map((r) => r.product.id)));
    const taxClassIds = Array.from(
      new Set(
        [
          settings.defaultTaxClassId,
          ...rows.map((r) => r.product.taxClassId),
        ].filter((id): id is string => Boolean(id)),
      ),
    );

    const extraCats = await db
      .select()
      .from(productCategories)
      .where(inArray(productCategories.productId, productIds));
    const cols = await db
      .select()
      .from(collectionProducts)
      .where(inArray(collectionProducts.productId, productIds));
    const mediaRows = await db
      .select()
      .from(productMedia)
      .where(
        and(
          inArray(productMedia.productId, productIds),
          eq(productMedia.uploadStatus, "ready"),
        ),
      )
      .orderBy(desc(productMedia.isPrimary), asc(productMedia.displayOrder));
    const taxClassRows =
      taxClassIds.length > 0
        ? await db
            .select()
            .from(taxClasses)
            .where(inArray(taxClasses.id, taxClassIds))
        : [];
    const marketPriceRows = await db
      .select()
      .from(productMarketPrices)
      .where(
        and(
          inArray(productMarketPrices.productId, productIds),
          eq(productMarketPrices.countryCode, market.countryCode),
        ),
      );

    const marketPriceMap = new Map(
      marketPriceRows.map((mp) => [mp.productId, mp]),
    );

    const taxMap = new Map(taxClassRows.map((t) => [t.id, t]));
    const imageMap = new Map<string, string>();
    for (const m of mediaRows) {
      if (!imageMap.has(m.productId)) {
        imageMap.set(m.productId, m.publicUrl);
      }
    }

    const catIdsByProduct = new Map<string, string[]>();
    for (const r of rows) {
      const set = new Set<string>([r.product.mainCategoryId]);
      if (r.product.subcategoryId) set.add(r.product.subcategoryId);
      catIdsByProduct.set(r.product.id, Array.from(set));
    }
    for (const c of extraCats) {
      const list = catIdsByProduct.get(c.productId) ?? [];
      if (!list.includes(c.categoryId)) list.push(c.categoryId);
      catIdsByProduct.set(c.productId, list);
    }

    const colIdsByProduct = new Map<string, string[]>();
    for (const cl of cols) {
      const list = colIdsByProduct.get(cl.productId) ?? [];
      if (!list.includes(cl.collectionId)) list.push(cl.collectionId);
      colIdsByProduct.set(cl.productId, list);
    }

    // 1. Validate item availability, stock verification, and verified CA tax classification
    const policyNotices: string[] = [];
    const evaluableLines: EvaluableCartLine[] = [];
    const rawLineCalcs: Array<{
      row: (typeof rows)[number];
      taxClass: typeof taxClasses.$inferSelect | null;
      unitPricePaise: number;
      lineSubtotalPaise: number;
      shippingSurchargeMinor: number;
      customTailoringSurchargeMinor: number;
      imageUrl: string | null;
      returnEligible: boolean;
      codEligible: boolean;
      cancellationAllowed: boolean;
    }> = [];

    if (!isForeignMarket && !settings.taxConfigured) {
      throw new UnprocessableEntityException({
        code: "TAX_CONFIGURATION_REQUIRED",
        message:
          "Checkout is locked until Chartered Accountant tax classification and GST rules are verified in Store Settings",
      });
    }
    if (isForeignMarket && market.taxRegime === "unconfigured") {
      throw new UnprocessableEntityException({
        code: "TAX_CONFIGURATION_REQUIRED",
        message: `Tax regime is unconfigured for destination market '${market.countryCode}'.`,
      });
    }

    const unavailableInMarketNames: string[] = [];
    let totalWeightGrams = 0;
    let shippingSurchargeTotalMinor = 0;

    for (const r of rows) {
      const { item, variant, product, balance } = r;
      if (
        product.status !== "active" ||
        product.deletedAt !== null ||
        variant.status !== "active" ||
        variant.deletedAt !== null
      ) {
        throw new ConflictException({
          code: "UNAVAILABLE_CART_ITEM",
          message: `'${product.name}' (${variant.size}) is no longer active for purchase`,
        });
      }

      if (!balance || balance.verificationStatus !== "verified") {
        throw new ConflictException({
          code: "UNVERIFIED_INVENTORY",
          message: `SKU '${variant.sku}' has unverified inventory and cannot be checked out`,
        });
      }

      if (balance.comingSoon) {
        throw new ConflictException({
          code: "COMING_SOON_ITEM",
          message: `'${product.name}' is marked Coming Soon`,
        });
      }

      const available = balance.onHandQty - balance.reservedQty;
      if (
        !(!balance.isTracked && variant.isCustomTailoring) &&
        available < item.quantity
      ) {
        throw new ConflictException({
          code: "INSUFFICIENT_STOCK",
          message: `Only ${Math.max(0, available)} unit(s) available for '${product.name}' (${variant.sku})`,
        });
      }

      if (
        product.isShippingRestricted &&
        input.shippingMethod !== "atelier_pickup"
      ) {
        throw new UnprocessableEntityException({
          code: "SHIPPING_RESTRICTED_ITEM",
          message: `'${product.name}' is restricted to showroom pickup`,
        });
      }

      const marketPrice = marketPriceMap.get(product.id) ?? null;
      const resolvedPrice = this.marketsService.resolveProductPrice({
        market,
        productSellingPricePaise: product.sellingPricePaise,
        productCompareAtPricePaise: product.compareAtPricePaise,
        productCustomTailoringSurchargePaise:
          product.customTailoringSurchargePaise,
        variantPriceOverridePaise: variant.priceOverridePaise,
        marketPriceRow: marketPrice,
      });

      if (!resolvedPrice.availableInMarket) {
        unavailableInMarketNames.push(`${product.name} (${variant.sku})`);
        continue;
      }

      const resolvedTaxId = product.taxClassId ?? settings.defaultTaxClassId;
      const taxClass = resolvedTaxId ? taxMap.get(resolvedTaxId) ?? null : null;
      const requiresVerifiedTaxClass =
        !isForeignMarket ||
        market.taxRegime === "export_with_igst" ||
        market.taxRegime === "custom_market_tax";
      if (requiresVerifiedTaxClass) {
        if (!taxClass || !taxClass.isActive || !taxClass.isVerifiedByCa) {
          throw new UnprocessableEntityException({
            code: "TAX_CONFIGURATION_REQUIRED",
            message: `Verified HSN & GST tax class missing for '${product.name}'`,
          });
        }
      }

      const unitPricePaise =
        resolvedPrice.sellingPriceMinor +
        (variant.isCustomTailoring
          ? resolvedPrice.customTailoringSurchargeMinor
          : 0);
      const lineSubtotalPaise = unitPricePaise * item.quantity;
      const lineShippingSurcharge =
        resolvedPrice.shippingSurchargeMinor * item.quantity;
      shippingSurchargeTotalMinor += lineShippingSurcharge;
      totalWeightGrams += (product.weightGrams ?? 0) * item.quantity;

      const isCustom = variant.isCustomTailoring;
      const effectiveReturnWindow = isForeignMarket
        ? market.returnWindowDays
        : settings.defaultReturnWindowDays;
      const returnEligible =
        effectiveReturnWindow === 0
          ? false
          : isCustom
            ? Boolean(settings.customTailoringReturnEligible)
            : product.returnEligible;
      const codEligible = isForeignMarket
        ? Boolean(market.codEnabled && product.codEligible)
        : isCustom
          ? Boolean(product.codEligible && settings.customTailoringCodEligible)
          : product.codEligible;
      const cancellationAllowed = isCustom
        ? settings.customTailoringCancellationAllowed !== false
        : true;

      evaluableLines.push({
        productId: product.id,
        lineSubtotalPaise,
        categoryIds: catIdsByProduct.get(product.id) ?? [],
        collectionIds: colIdsByProduct.get(product.id) ?? [],
      });

      rawLineCalcs.push({
        row: r,
        taxClass,
        unitPricePaise,
        lineSubtotalPaise,
        shippingSurchargeMinor: lineShippingSurcharge,
        customTailoringSurchargeMinor: resolvedPrice.customTailoringSurchargeMinor,
        imageUrl: imageMap.get(product.id) ?? product.socialImageUrl ?? null,
        returnEligible,
        codEligible,
        cancellationAllowed,
      });
    }

    if (unavailableInMarketNames.length > 0) {
      throw new UnprocessableEntityException({
        code: "ITEMS_NOT_AVAILABLE_IN_MARKET",
        message: `These items are not available for delivery in ${market.countryName}: ${unavailableInMarketNames.join(", ")}.`,
        details: { items: unavailableInMarketNames, countryCode: market.countryCode },
      });
    }

    // 2. Validate and allocate coupon discount proportionally
    let couponId: string | null = null;
    let appliedCouponCode: string | null = null;
    let couponMessage: string | null = null;
    let discountPaise = 0;
    let lineAllocations = new Map<number, number>();

    const trimmedCoupon = input.couponCode?.trim();
    if (trimmedCoupon) {
      const evaluated = await this.couponsService.evaluateCouponForLines(db, {
        code: trimmedCoupon,
        lines: evaluableLines,
        customerId: owner.kind === "customer" ? owner.customerId : null,
        customerEmail:
          input.customerEmail ??
          (owner.kind === "customer" ? owner.email : null),
        guestTokenHash: owner.kind === "guest" ? owner.guestTokenHash : null,
        marketCountryCode: market.countryCode,
        currencyCode: market.currencyCode,
        currencyMinorUnit: market.currencyMinorUnit,
        locale: market.locale,
        lockRow: Boolean(input.lockCoupon),
      });

      if (!evaluated.valid || !evaluated.coupon) {
        throw new UnprocessableEntityException({
          code: "COUPON_INVALID",
          message: evaluated.message,
        });
      }

      couponId = evaluated.coupon.id;
      appliedCouponCode = evaluated.code;
      couponMessage = evaluated.message;
      discountPaise = evaluated.discountPaise;
      lineAllocations = evaluated.lineAllocationsPaise;
    }

    // 3. Calculate line-level GST tax snapshots (inclusive vs exclusive)
    let subtotalPaise = 0;
    let taxPaise = 0;
    let linesNetTotalPaise = 0;
    let hasCustomTailoring = false;

    const quoteItems: CheckoutQuoteLineItemDto[] = rawLineCalcs.map(
      (calc, idx) => {
        const { item, variant, product } = calc.row;
        if (variant.isCustomTailoring) {
          hasCustomTailoring = true;
        }
        const discAlloc = lineAllocations.get(idx) ?? 0;
        const netAfterDisc = Math.max(0, calc.lineSubtotalPaise - discAlloc);
        const pricingMode =
          calc.taxClass?.pricingMode ?? settings.taxPricingMode;
        const rateBps =
          isForeignMarket && market.taxRegime === "export_zero_rated"
            ? 0
            : (calc.taxClass?.rateBps ?? 0);

        let taxableAmountPaise = netAfterDisc;
        let itemTaxPaise = 0;
        let lineTotalPaise = netAfterDisc;

        if (rateBps === 0) {
          taxableAmountPaise = netAfterDisc;
          itemTaxPaise = 0;
          lineTotalPaise = netAfterDisc;
        } else if (pricingMode === "exclusive") {
          taxableAmountPaise = netAfterDisc;
          itemTaxPaise = Math.round((taxableAmountPaise * rateBps) / 10000);
          lineTotalPaise = taxableAmountPaise + itemTaxPaise;
        } else {
          // Inclusive: extract GST cleanly from inclusive tax-paid price
          taxableAmountPaise = Math.round(
            (netAfterDisc * 10000) / (10000 + rateBps),
          );
          itemTaxPaise = netAfterDisc - taxableAmountPaise;
          lineTotalPaise = netAfterDisc;
        }

        subtotalPaise += calc.lineSubtotalPaise;
        taxPaise += itemTaxPaise;
        linesNetTotalPaise += lineTotalPaise;

        return {
          cartItemId: item.id,
          productId: product.id,
          variantId: variant.id,
          productName: product.name,
          productSlug: product.slug,
          sku: variant.sku,
          size: variant.size,
          colourName: variant.colourName,
          fabric: variant.fabric ?? product.fabric ?? null,
          isCustomTailoring: variant.isCustomTailoring,
          customMeasurements: item.customMeasurements,
          quantity: item.quantity,
          unitPricePaise: calc.unitPricePaise,
          lineSubtotalPaise: calc.lineSubtotalPaise,
          discountAllocationPaise: discAlloc,
          taxableAmountPaise,
          taxClassCode:
            isForeignMarket && market.taxRegime === "export_zero_rated"
              ? "EXPORT_ZERO_RATED"
              : (calc.taxClass?.code ?? "UNCLASSIFIED"),
          hsnCode: calc.taxClass?.hsnCode ?? null,
          gstRateBps: rateBps,
          taxPricingMode: pricingMode,
          taxAmountPaise: itemTaxPaise,
          lineTotalPaise,
          returnEligible: calc.returnEligible,
          codEligible: calc.codEligible,
          cancellationAllowed: calc.cancellationAllowed,
        };
      },
    );

    // 4. Configurable Shipping Policy Evaluation (no hardcoded fallback rates!)
    let shippingPaise = 0;
    let appliedSurchargeMinor = 0;
    if (input.shippingMethod === "atelier_pickup") {
      if (isForeignMarket) {
        throw new UnprocessableEntityException({
          code: "ATELIER_PICKUP_INDIA_ONLY",
          message: "Amritsar showroom pickup is available only for India orders.",
        });
      }
      shippingPaise = 0;
      policyNotices.push("Complimentary Amritsar Showroom Trial & Pickup selected");
    } else if (isForeignMarket) {
      if (!market.shippingPolicyConfigured) {
        throw new UnprocessableEntityException({
          code: "SHIPPING_POLICY_REQUIRED",
          message: `International shipping policy is not yet configured for ${market.countryName}.`,
        });
      }
      const discountedMerchandise = Math.max(0, subtotalPaise - discountPaise);
      const calcShip = this.marketsService.resolveShippingCharge({
        market,
        method: input.shippingMethod,
        subtotalMinor: discountedMerchandise,
        totalWeightGrams,
        regionCode: input.shippingState,
        productSurchargeTotalMinor: shippingSurchargeTotalMinor,
      });
      if (!calcShip.found) {
        throw new UnprocessableEntityException({
          code: "SHIPPING_POLICY_REQUIRED",
          message: `No active ${input.shippingMethod} shipping rate configured for ${market.countryName}.`,
        });
      }
      shippingPaise = calcShip.totalFeeMinor;
      appliedSurchargeMinor = calcShip.surchargeMinor;
      if (market.dutiesNoticeText) {
        policyNotices.push(market.dutiesNoticeText);
      } else if (market.dutiesMode === "ddu") {
        policyNotices.push(
          "Import duties and local taxes may be collected by customs upon delivery.",
        );
      }
    } else {
      if (!settings.shippingPolicyConfigured) {
        throw new UnprocessableEntityException({
          code: "SHIPPING_POLICY_REQUIRED",
          message:
            "Shipping rates and free-shipping thresholds must be confirmed in Store Settings before checkout",
        });
      }

      const regionalRule = this.resolveRegionalRule(
        settings.regionalShippingRules,
        input.shippingState,
      );

      if (input.shippingMethod === "expedited") {
        const expFee =
          regionalRule?.expeditedShippingFeePaise ??
          settings.expeditedShippingFeePaise;
        if (expFee === null || expFee === undefined) {
          throw new UnprocessableEntityException({
            code: "EXPEDITED_SHIPPING_NOT_CONFIGURED",
            message:
              "Expedited shipping charge is not configured in Store Settings",
          });
        }
        shippingPaise = expFee;
      } else {
        const stdFee =
          regionalRule?.shippingFeePaise ?? settings.shippingFeePaise;
        if (stdFee === null || stdFee === undefined) {
          throw new UnprocessableEntityException({
            code: "SHIPPING_POLICY_REQUIRED",
            message:
              "Standard shipping fee is not configured in Store Settings",
          });
        }
        const freeThreshold =
          regionalRule?.freeShippingThresholdPaise !== undefined
            ? regionalRule.freeShippingThresholdPaise
            : settings.freeShippingThresholdPaise;
        const discountedMerchandise = Math.max(0, subtotalPaise - discountPaise);
        shippingPaise =
          freeThreshold !== null &&
          freeThreshold !== undefined &&
          discountedMerchandise >= freeThreshold
            ? 0
            : stdFee;
      }
      if (shippingSurchargeTotalMinor > 0) {
        shippingPaise += shippingSurchargeTotalMinor;
        appliedSurchargeMinor = shippingSurchargeTotalMinor;
      }
    }

    const codFeePaise =
      input.paymentMethod === "cod"
        ? isForeignMarket
          ? (market.codFeeMinor ?? 0)
          : (settings.codFeePaise ?? 0)
        : 0;

    const rawPayablePaise = linesNetTotalPaise + shippingPaise + codFeePaise;
    // Keep rupee rounding for India (INR) only; international currencies preserve exact minor units
    const roundedTarget = isForeignMarket
      ? rawPayablePaise
      : Math.round(rawPayablePaise / 100) * 100;
    const roundingAdjustmentPaise = roundedTarget - rawPayablePaise;
    const totalPayablePaise = rawPayablePaise + roundingAdjustmentPaise;

    // 5. Evaluate COD Eligibility strictly from configured settings & market policies
    let codEligible = true;
    let codReason: string | null = null;
    if (isForeignMarket && !market.codEnabled) {
      codEligible = false;
      codReason = `Cash on Delivery is not available for international orders shipped to ${market.countryName}.`;
    } else if (!isForeignMarket && !settings.codEnabled) {
      codEligible = false;
      codReason = "Cash on Delivery is disabled in Store Settings";
    } else if (
      (isForeignMarket ? market.codMaxOrderMinor : settings.codMaxOrderPaise) ===
      null
    ) {
      codEligible = false;
      codReason =
        "Maximum Cash on Delivery limit has not been confirmed by business policy";
    } else {
      const codCap = isForeignMarket
        ? market.codMaxOrderMinor!
        : settings.codMaxOrderPaise!;
      if (totalPayablePaise > codCap) {
        codEligible = false;
        codReason = `Cash on Delivery is limited to orders up to ${formatMoneyMinor(
          codCap,
          market.currencyCode,
          market.locale,
          market.currencyMinorUnit,
          { trimZeroDecimals: true },
        )}`;
      } else if (rawLineCalcs.some((c) => !c.row.product.codEligible)) {
        codEligible = false;
        codReason = "One or more garments in your bag require prepaid payment";
      } else if (
        hasCustomTailoring &&
        settings.customTailoringCodEligible !== true
      ) {
        codEligible = false;
        codReason =
          "Custom tailored pieces are not eligible for Cash on Delivery under current store policy";
      }
    }

    if (hasCustomTailoring) {
      policyNotices.push(
        settings.customTailoringReturnEligible
          ? "Custom tailoring items remain return-eligible under current store policy"
          : "Custom tailoring pieces are made-to-order and non-returnable unless defective",
      );
    }

    return {
      cart: activeCart,
      settings,
      market,
      quoteItems,
      lineMeta: rawLineCalcs.map((c) => ({
        product: c.row.product,
        variant: c.row.variant,
        customMeasurements: c.row.item.customMeasurements,
        imageUrl: c.imageUrl,
        taxClass: c.taxClass,
        customTailoringSurchargeMinor: c.customTailoringSurchargeMinor,
      })),
      couponId,
      couponCode: appliedCouponCode,
      couponMessage,
      subtotalPaise,
      discountPaise,
      taxPaise,
      shippingPaise,
      shippingSurchargeTotalMinor: appliedSurchargeMinor,
      codFeePaise,
      roundingAdjustmentPaise,
      totalPayablePaise,
      taxPricingMode: settings.taxPricingMode,
      hasCustomTailoring,
      codEligibility: {
        eligible: codEligible,
        reason: codReason,
      },
      policyNotices,
    };
  }

  async generateQuote(
    owner: StoreOwnerContext | null,
    input: CheckoutQuoteRequestInput,
  ): Promise<CheckoutQuoteDto> {
    if (!owner) {
      throw new BadRequestException({
        code: "EMPTY_CART",
        message: "No active shopping bag found",
      });
    }

    let shippingState = input.shippingState;
    let shippingCountryCode = input.marketCountryCode || "IN";
    if (input.addressId && owner.kind === "customer") {
      const [addr] = await this.dbService.db
        .select({
          state: customerAddresses.state,
          countryCode: customerAddresses.countryCode,
        })
        .from(customerAddresses)
        .where(
          and(
            eq(customerAddresses.id, input.addressId),
            eq(customerAddresses.customerId, owner.customerId),
          ),
        )
        .limit(1);
      if (addr) {
        shippingState = shippingState ?? addr.state;
        shippingCountryCode = addr.countryCode.trim().toUpperCase();
      }
    }

    const breakdown = await this.evaluateAuthoritativeCheckout(
      this.dbService.db,
      owner,
      {
        shippingMethod: input.shippingMethod,
        paymentMethod: input.paymentMethod,
        shippingState,
        shippingCountryCode,
        couponCode: input.couponCode,
      },
    );

    const ttlSeconds = breakdown.settings.quoteTtlSeconds ?? 900;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const quoteId = randomUUID();
    const market = breakdown.market;
    const browsingUpper = input.browsingCountryCode?.trim().toUpperCase() || null;
    const marketChanged = Boolean(
      browsingUpper && browsingUpper !== market.countryCode,
    );
    const fxSnapshot = market.manualFxToInr;
    const baseTotalInrPaise = market.isDefault
      ? breakdown.totalPayablePaise
      : fxSnapshot
        ? Math.round(
            (breakdown.totalPayablePaise / 10 ** market.currencyMinorUnit) *
              fxSnapshot *
              100,
          )
        : null;

    const quoteDto: CheckoutQuoteDto = {
      quoteId,
      cartId: breakdown.cart.id,
      currencyCode: market.currencyCode,
      marketCode: market.countryCode,
      currencyMinorUnit: market.currencyMinorUnit,
      locale: market.locale,
      dutiesMode: market.dutiesMode,
      dutiesNoticeText: market.dutiesNoticeText,
      shippingSurchargeTotalMinor: breakdown.shippingSurchargeTotalMinor,
      marketChanged,
      browsingCountryCode: browsingUpper,
      shippingMethod: input.shippingMethod,
      paymentMethod: input.paymentMethod,
      couponCode: breakdown.couponCode,
      couponMessage: breakdown.couponMessage,
      items: breakdown.quoteItems,
      subtotalPaise: breakdown.subtotalPaise,
      discountPaise: breakdown.discountPaise,
      taxPaise: breakdown.taxPaise,
      shippingPaise: breakdown.shippingPaise,
      codFeePaise: breakdown.codFeePaise,
      roundingAdjustmentPaise: breakdown.roundingAdjustmentPaise,
      totalPayablePaise: breakdown.totalPayablePaise,
      taxPricingMode: breakdown.taxPricingMode,
      hasCustomTailoring: breakdown.hasCustomTailoring,
      codEligibility: breakdown.codEligibility,
      policyNotices: breakdown.policyNotices,
      expiresAt: expiresAt.toISOString(),
    };

    await this.dbService.db.insert(checkoutQuotes).values({
      id: quoteId,
      customerId: owner.kind === "customer" ? owner.customerId : null,
      guestTokenHash: owner.kind === "guest" ? owner.guestTokenHash : null,
      cartId: breakdown.cart.id,
      currencyCode: market.currencyCode,
      marketCode: market.countryCode,
      currencyMinorUnit: market.currencyMinorUnit,
      fxRateSnapshotToInr: fxSnapshot ? String(fxSnapshot) : null,
      baseTotalInrPaise,
      taxRegimeSnapshot: market.taxRegime,
      dutiesModeSnapshot: market.dutiesMode,
      dutiesNoticeSnapshot: market.dutiesNoticeText,
      shippingSurchargeTotalMinor: breakdown.shippingSurchargeTotalMinor,
      returnWindowDaysSnapshot: market.isDefault
        ? breakdown.settings.defaultReturnWindowDays
        : market.returnWindowDays,
      exchangeEnabledSnapshot: market.isDefault
        ? breakdown.settings.exchangeEnabled
        : market.exchangeEnabled,
      reverseShippingFeeMinorSnapshot: market.isDefault
        ? breakdown.settings.reverseShippingFeePaise
        : market.reverseShippingFeeMinor,
      shippingMethod: input.shippingMethod,
      paymentMethod: input.paymentMethod,
      couponCode: breakdown.couponCode,
      quotePayloadJson: quoteDto,
      subtotalPaise: breakdown.subtotalPaise,
      discountPaise: breakdown.discountPaise,
      taxPaise: breakdown.taxPaise,
      shippingPaise: breakdown.shippingPaise,
      codFeePaise: breakdown.codFeePaise,
      roundingAdjustmentPaise: breakdown.roundingAdjustmentPaise,
      totalPayablePaise: breakdown.totalPayablePaise,
      expiresAt,
    });

    return quoteDto;
  }

  async submitCheckout(
    owner: StoreOwnerContext | null,
    input: CheckoutSubmitRequestInput,
    idempotencyKeyHeader: string | undefined,
    _actor?: AuthenticatedActorDto,
  ): Promise<CheckoutSubmitResponseDto> {
    if (!owner) {
      throw new ForbiddenException({
        code: "SESSION_REQUIRED",
        message: "Active shopping bag session required for checkout submission",
      });
    }

    const idempotencyKey = idempotencyKeyHeader?.trim();
    if (!idempotencyKey || idempotencyKey.length < 4 || idempotencyKey.length > 150) {
      throw new BadRequestException({
        code: "IDEMPOTENCY_KEY_REQUIRED",
        message:
          "Idempotency-Key header (4-150 characters) is required for checkout submission",
      });
    }

    const ownerKey = stableOwnerKey(owner);
    const requestHash = sha256Json(input);

    // Pre-check idempotency fast path (ignore expired records)
    const [existingIdem] = await this.dbService.db
      .select()
      .from(idempotencyRecords)
      .where(
        and(
          eq(idempotencyRecords.scope, "checkout_submit"),
          eq(idempotencyRecords.ownerKey, ownerKey),
          eq(idempotencyRecords.idempotencyKey, idempotencyKey),
          gt(idempotencyRecords.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (existingIdem) {
      if (existingIdem.requestHash !== requestHash) {
        throw new ConflictException({
          code: "IDEMPOTENCY_KEY_CONFLICT",
          message:
            "Idempotency-Key was already used with different checkout parameters",
        });
      }
      if (existingIdem.responseJson) {
        return {
          ...(existingIdem.responseJson as unknown as CheckoutSubmitResponseDto),
          idempotent: true,
        };
      }
    }

    // Commit transactional order creation + stock reservation + payment initiation
    const committed = await this.dbService.withTransaction(
      async (tx, rawClient) => {
        await rawClient.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`checkout:${ownerKey}:${idempotencyKey}`],
        );

        const nowCheck = new Date();
        await tx
          .delete(idempotencyRecords)
          .where(
            and(
              eq(idempotencyRecords.scope, "checkout_submit"),
              eq(idempotencyRecords.ownerKey, ownerKey),
              eq(idempotencyRecords.idempotencyKey, idempotencyKey),
              lte(idempotencyRecords.expiresAt, nowCheck),
            ),
          );

        const [txIdem] = await tx
          .select()
          .from(idempotencyRecords)
          .where(
            and(
              eq(idempotencyRecords.scope, "checkout_submit"),
              eq(idempotencyRecords.ownerKey, ownerKey),
              eq(idempotencyRecords.idempotencyKey, idempotencyKey),
              gt(idempotencyRecords.expiresAt, nowCheck),
            ),
          )
          .limit(1);

        if (txIdem) {
          if (txIdem.requestHash !== requestHash) {
            throw new ConflictException({
              code: "IDEMPOTENCY_KEY_CONFLICT",
              message:
                "Idempotency-Key was already used with different checkout parameters",
            });
          }
          if (txIdem.responseJson) {
            return {
              idempotent: true as const,
              payload: txIdem.responseJson as unknown as CheckoutSubmitResponseDto,
              reservationsToSchedule: [] as Array<{ id: string }>,
              expiresAtDate: null as Date | null,
              emailIds: [] as Array<string | null>,
            };
          }
        }

        // Validate quote if provided (lock row and defer consumption until authoritative totals match)
        let validatedQuoteRow: typeof checkoutQuotes.$inferSelect | null = null;
        if (input.quoteId) {
          const [quoteRow] = await tx
            .select()
            .from(checkoutQuotes)
            .where(eq(checkoutQuotes.id, input.quoteId))
            .for("update")
            .limit(1);

          const quoteOwned =
            quoteRow &&
            ((owner.kind === "customer" &&
              quoteRow.customerId === owner.customerId) ||
              (owner.kind === "guest" &&
                quoteRow.guestTokenHash === owner.guestTokenHash));

          if (!quoteOwned) {
            throw new NotFoundException({
              code: "QUOTE_NOT_FOUND",
              message: "Checkout quote not found for current customer",
            });
          }
          if (quoteRow.consumedAt) {
            throw new ConflictException({
              code: "QUOTE_ALREADY_USED",
              message: "This checkout quote has already been submitted",
            });
          }
          if (quoteRow.expiresAt <= new Date()) {
            throw new GoneException({
              code: "QUOTE_EXPIRED",
              message:
                "Checkout quote expired; request a fresh quote to confirm current totals",
            });
          }

          validatedQuoteRow = quoteRow;
        }

        // Resolve delivery address snapshot cleanly
        let resolvedAddr: {
          addressType: string;
          recipientName: string;
          phone: string;
          email: string | null;
          line1: string;
          line2: string | null;
          landmark: string | null;
          city: string;
          state: string;
          pincode: string;
          countryCode: string;
          country: string;
        };

        if (input.addressId) {
          if (owner.kind !== "customer") {
            throw new ForbiddenException({
              code: "FORBIDDEN",
              message: "Saved address lookup requires authenticated customer session",
            });
          }
          const [saved] = await tx
            .select()
            .from(customerAddresses)
            .where(
              and(
                eq(customerAddresses.id, input.addressId),
                eq(customerAddresses.customerId, owner.customerId),
              ),
            )
            .limit(1);

          if (!saved) {
            throw new NotFoundException({
              code: "ADDRESS_NOT_FOUND",
              message: "Saved delivery address not found for current customer",
            });
          }

          resolvedAddr = {
            addressType: saved.label,
            recipientName: saved.recipientName,
            phone: saved.phone,
            email: saved.email ?? input.customerEmail ?? owner.email,
            line1: saved.line1,
            line2: saved.line2,
            landmark: saved.landmark,
            city: saved.city,
            state: saved.state,
            pincode: saved.pincode,
            countryCode: (saved.countryCode || "IN").trim().toUpperCase(),
            country: saved.country,
          };
        } else if (input.shippingAddress) {
          resolvedAddr = {
            addressType: input.shippingAddress.addressType,
            recipientName: input.shippingAddress.recipientName,
            phone: input.shippingAddress.phone,
            email: input.shippingAddress.email,
            line1: input.shippingAddress.line1,
            line2: input.shippingAddress.line2 ?? null,
            landmark: input.shippingAddress.landmark ?? null,
            city: input.shippingAddress.city,
            state: input.shippingAddress.state,
            pincode: input.shippingAddress.pincode,
            countryCode: (input.shippingAddress.countryCode || "IN")
              .trim()
              .toUpperCase(),
            country: input.shippingAddress.country,
          };
        } else if (input.shippingMethod === "atelier_pickup") {
          let profileName = input.customerName;
          let profilePhone = input.customerPhone;
          let profileEmail = input.customerEmail;

          if (owner.kind === "customer") {
            const [prof] = await tx
              .select()
              .from(userProfiles)
              .where(eq(userProfiles.id, owner.userId))
              .limit(1);
            profileName = profileName ?? prof?.fullName;
            profilePhone = profilePhone ?? prof?.phone ?? undefined;
            profileEmail = profileEmail ?? prof?.email ?? owner.email;
          }

          if (!profileName || !profilePhone || !profileEmail) {
            throw new BadRequestException({
              code: "CUSTOMER_CONTACT_REQUIRED",
              message:
                "Recipient name, mobile number, and email are required for showroom pickup",
            });
          }

          resolvedAddr = {
            addressType: "Other",
            recipientName: profileName,
            phone: profilePhone,
            email: profileEmail,
            line1: "1B, Hukam Singh Rd, Shivala Colony (Atelier Pickup)",
            line2: null,
            landmark: "Showroom Trial & Pickup",
            city: "Amritsar",
            state: "Punjab",
            pincode: "143001",
            countryCode: "IN",
            country: "India",
          };
        } else {
          throw new BadRequestException({
            code: "DELIVERY_ADDRESS_REQUIRED",
            message: "Delivery address is required",
          });
        }

        const customerName =
          input.customerName ?? resolvedAddr.recipientName;
        const customerEmail =
          input.customerEmail ??
          resolvedAddr.email ??
          (owner.kind === "customer" ? owner.email : null);
        const customerPhone = input.customerPhone ?? resolvedAddr.phone;

        if (!customerEmail || !customerPhone) {
          throw new BadRequestException({
            code: "CUSTOMER_CONTACT_REQUIRED",
            message: "Valid email and mobile number are required for order notifications",
          });
        }

        // Log initial attempt row (keeps diagnostic breadcrumb inside tx)
        const [attemptRow] = await tx
          .insert(checkoutAttempts)
          .values({
            idempotencyKey,
            ownerKey,
            customerId: owner.kind === "customer" ? owner.customerId : null,
            guestTokenHash: owner.kind === "guest" ? owner.guestTokenHash : null,
            quoteId: input.quoteId ?? null,
            status: "initiated",
            requestHash,
          })
          .onConflictDoUpdate({
            target: [checkoutAttempts.ownerKey, checkoutAttempts.idempotencyKey],
            set: { updatedAt: new Date() },
          })
          .returning();

        // Recompute authoritative quote against destination shipping address country & lock coupon row
        const breakdown = await this.evaluateAuthoritativeCheckout(tx, owner, {
          shippingMethod: input.shippingMethod,
          paymentMethod: input.paymentMethod,
          shippingState: resolvedAddr.state,
          shippingCountryCode: resolvedAddr.countryCode,
          couponCode: input.couponCode,
          customerEmail,
          lockCoupon: true,
        });

        if (validatedQuoteRow) {
          const quoteTotal = validatedQuoteRow.totalPayablePaise;
          const quoteCurrency = validatedQuoteRow.currencyCode
            .trim()
            .toUpperCase();
          const quoteMarket = validatedQuoteRow.marketCode.trim().toUpperCase();
          if (
            quoteTotal !== breakdown.totalPayablePaise ||
            quoteCurrency !== breakdown.market.currencyCode.toUpperCase() ||
            quoteMarket !== breakdown.market.countryCode.toUpperCase()
          ) {
            throw new ConflictException({
              code: "QUOTE_STALE",
              message:
                "Checkout quote totals, currency, or destination market have changed; request a fresh quote to confirm current totals",
            });
          }

          await tx
            .update(checkoutQuotes)
            .set({ consumedAt: new Date() })
            .where(eq(checkoutQuotes.id, validatedQuoteRow.id));
        }

        const postalCheck = validatePostalCodeForMarket(
          resolvedAddr.pincode,
          breakdown.market,
        );
        if (!postalCheck.valid) {
          throw new BadRequestException({
            code: "INVALID_POSTAL_CODE",
            message:
              postalCheck.message ??
              `Invalid postal code for ${breakdown.market.countryName}.`,
          });
        }

        // Enforce market.allowedPaymentMethods when configured non-empty
        if (
          Array.isArray(breakdown.market.allowedPaymentMethods) &&
          breakdown.market.allowedPaymentMethods.length > 0 &&
          !breakdown.market.allowedPaymentMethods
            .map((m) => m.trim().toLowerCase())
            .includes(input.paymentMethod.trim().toLowerCase())
        ) {
          throw new UnprocessableEntityException({
            code: "PAYMENT_METHOD_NOT_ALLOWED",
            message: `Payment method '${input.paymentMethod}' is not enabled for ${breakdown.market.countryName}.`,
          });
        }

        // Validate COD rules on submission
        if (input.paymentMethod === "cod" && !breakdown.codEligibility.eligible) {
          throw new UnprocessableEntityException({
            code: "COD_NOT_ELIGIBLE",
            message:
              breakdown.codEligibility.reason ??
              "Cash on Delivery is not permitted for this order",
          });
        }

        // Resolve payment adapter before reserving stock so unconfigured prod gateways fail fast
        const adapter = this.gatewayRegistry.resolveGatewayForCheckout({
          paymentMethod: input.paymentMethod,
          requestedGateway: input.paymentGateway,
          configuredPrimaryGateway:
            breakdown.settings.primaryPaymentGateway ?? null,
        });

        const orderNumber = `THOL-${new Date().getUTCFullYear()}-${randomBytes(3)
          .toString("hex")
          .toUpperCase()}`;

        // Acquire atomic sorted FOR UPDATE inventory holds
        const reservation = await this.reservationService.createReservationsInTx(
          tx,
          rawClient,
          {
            items: breakdown.quoteItems.map((it) => ({
              variantId: it.variantId,
              quantity: it.quantity,
            })),
            customerId: owner.kind === "customer" ? owner.customerId : undefined,
            cartId: breakdown.cart.id,
            checkoutReference: orderNumber,
            idempotencyKey: `chkres:${ownerKey}:${idempotencyKey}`,
            actorLabel: customerEmail,
          },
        );

        const isCod = input.paymentMethod === "cod";
        const codAutoConfirm =
          isCod && !breakdown.settings.codOtpRequired;
        const now = new Date();
        const initialOrderStatus: OrderStatus = codAutoConfirm
          ? "confirmed"
          : "pending";
        const initialPaymentStatus = isCod ? "pending" : "initiated";

        const [orderRow] = await tx
          .insert(orders)
          .values({
            orderNumber,
            customerId: owner.kind === "customer" ? owner.customerId : null,
            guestTokenHash: owner.kind === "guest" ? owner.guestTokenHash : null,
            cartId: breakdown.cart.id,
            quoteId: input.quoteId ?? null,
            reservationGroupId: reservation.reservationGroupId,
            customerName,
            customerEmail: customerEmail.toLowerCase(),
            customerPhone,
            shippingMethod: input.shippingMethod,
            paymentMethod: input.paymentMethod,
            paymentGateway: adapter.provider,
            couponCode: breakdown.couponCode,
            couponId: breakdown.couponId,
            subtotalPaise: breakdown.subtotalPaise,
            discountPaise: breakdown.discountPaise,
            taxPaise: breakdown.taxPaise,
            shippingPaise: breakdown.shippingPaise,
            codFeePaise: breakdown.codFeePaise,
            roundingAdjustmentPaise: breakdown.roundingAdjustmentPaise,
            totalPayablePaise: breakdown.totalPayablePaise,
            refundedPaise: 0,
            currencyCode: breakdown.market.currencyCode,
            marketCode: breakdown.market.countryCode,
            currencyMinorUnit: breakdown.market.currencyMinorUnit,
            fxRateSnapshotToInr: breakdown.market.manualFxToInr
              ? String(breakdown.market.manualFxToInr)
              : null,
            baseTotalInrPaise: breakdown.market.isDefault
              ? breakdown.totalPayablePaise
              : breakdown.market.manualFxToInr
                ? Math.round(
                    (breakdown.totalPayablePaise /
                      10 ** breakdown.market.currencyMinorUnit) *
                      breakdown.market.manualFxToInr *
                      100,
                  )
                : null,
            taxRegimeSnapshot: breakdown.market.taxRegime,
            dutiesModeSnapshot: breakdown.market.dutiesMode,
            dutiesNoticeSnapshot: breakdown.market.dutiesNoticeText,
            shippingSurchargeTotalMinor: breakdown.shippingSurchargeTotalMinor,
            returnWindowDaysSnapshot: breakdown.market.isDefault
              ? breakdown.settings.defaultReturnWindowDays
              : breakdown.market.returnWindowDays,
            exchangeEnabledSnapshot: breakdown.market.isDefault
              ? breakdown.settings.exchangeEnabled
              : breakdown.market.exchangeEnabled,
            reverseShippingFeeMinorSnapshot: breakdown.market.isDefault
              ? breakdown.settings.reverseShippingFeePaise
              : breakdown.market.reverseShippingFeeMinor,
            taxPricingMode: breakdown.taxPricingMode,
            orderStatus: initialOrderStatus,
            paymentStatus: initialPaymentStatus,
            fulfilmentStatus: "unfulfilled",
            shippingStatus: "not_shipped",
            codCollectionStatus: isCod
              ? codAutoConfirm
                ? "pending_collection"
                : "otp_verification_pending"
              : "not_applicable",
            customerNotes: input.customerNotes ?? null,
            placedAt: now,
            confirmedAt: codAutoConfirm ? now : null,
          })
          .returning();

        // Immutable shipping address snapshot
        await tx.insert(orderAddresses).values({
          orderId: orderRow!.id,
          addressType: resolvedAddr.addressType,
          recipientName: resolvedAddr.recipientName,
          phone: resolvedAddr.phone,
          email: resolvedAddr.email,
          line1: resolvedAddr.line1,
          line2: resolvedAddr.line2,
          landmark: resolvedAddr.landmark,
          city: resolvedAddr.city,
          state: resolvedAddr.state,
          pincode: resolvedAddr.pincode,
          countryCode: resolvedAddr.countryCode,
          country: resolvedAddr.country,
        });

        // Immutable order line item snapshots & made-to-order customizations
        for (let idx = 0; idx < breakdown.quoteItems.length; idx++) {
          const qi = breakdown.quoteItems[idx]!;
          const meta = breakdown.lineMeta[idx]!;

          const [createdItem] = await tx
            .insert(orderItems)
            .values({
              orderId: orderRow!.id,
              productId: qi.productId,
              variantId: qi.variantId,
              productName: qi.productName,
              productSlug: qi.productSlug,
              productImageUrl: meta.imageUrl,
              sku: qi.sku,
              selectedSize: qi.size as typeof orderItems.$inferInsert.selectedSize,
              selectedColour: qi.colourName,
              selectedFabric: qi.fabric,
              isCustomTailoring: qi.isCustomTailoring,
              customMeasurements: qi.customMeasurements,
              quantity: qi.quantity,
              unitPricePaise: qi.unitPricePaise,
              lineSubtotalPaise: qi.lineSubtotalPaise,
              discountAllocationPaise: qi.discountAllocationPaise,
              taxableAmountPaise: qi.taxableAmountPaise,
              taxClassCode: qi.taxClassCode,
              hsnCode: qi.hsnCode,
              gstRateBps: qi.gstRateBps,
              taxPricingMode: qi.taxPricingMode,
              taxAmountPaise: qi.taxAmountPaise,
              lineTotalPaise: qi.lineTotalPaise,
              returnEligibleSnapshot: qi.returnEligible,
              codEligibleSnapshot: qi.codEligible,
              cancellationAllowedSnapshot: qi.cancellationAllowed,
            })
            .returning();

          if (qi.isCustomTailoring) {
            await tx.insert(orderItemCustomizations).values({
              orderItemId: createdItem!.id,
              mode: "custom_measurements",
              measurementsJson: qi.customMeasurements
                ? { rawNotes: qi.customMeasurements }
                : null,
              specialInstructions: qi.customMeasurements,
              surchargePaise: meta.customTailoringSurchargeMinor,
              leadDays: meta.product.customTailoringLeadDays ?? null,
              returnEligibleSnapshot: qi.returnEligible,
              cancellationAllowedSnapshot: qi.cancellationAllowed,
              codEligibleSnapshot: qi.codEligible,
            });
          }
        }

        // Consume coupon redemption atomically inside checkout tx
        if (breakdown.couponId && breakdown.discountPaise >= 0) {
          await this.couponsService.consumeRedemptionTx(tx, {
            couponId: breakdown.couponId,
            orderId: orderRow!.id,
            customerId: owner.kind === "customer" ? owner.customerId : null,
            customerEmail,
            guestTokenHash: owner.kind === "guest" ? owner.guestTokenHash : null,
            discountAppliedPaise: breakdown.discountPaise,
          });
        }

        // Create payment attempt #1
        const paymentAttempt = await this.paymentsService.createOrderPaymentAttemptTx(
          tx,
          {
            order: orderRow!,
            attemptNumber: 1,
            provider: adapter.provider,
            method: input.paymentMethod,
            idempotencyKey: `pay-init:${ownerKey}:${idempotencyKey}:1`,
          },
        );

        // COD auto-confirmed orders immediately commit stock reservation and convert cart
        if (codAutoConfirm) {
          if (orderRow!.reservationGroupId) {
            await this.reservationService.consumeGroupInTx(
              tx,
              orderRow!.reservationGroupId,
              orderRow!.orderNumber,
              "cod-checkout",
            );
          }
          await tx
            .update(carts)
            .set({ status: "converted", updatedAt: now })
            .where(eq(carts.id, breakdown.cart.id));
        }

        // Update customer lifetime order stats lazily on customer record only when confirmed, OR track on confirmation.
        // Record initial status timeline event
        await tx.insert(orderStatusHistory).values({
          orderId: orderRow!.id,
          fromOrderStatus: null,
          toOrderStatus: initialOrderStatus,
          fromPaymentStatus: null,
          toPaymentStatus: initialPaymentStatus,
          fromFulfilmentStatus: null,
          toFulfilmentStatus: "unfulfilled",
          fromShippingStatus: null,
          toShippingStatus: "not_shipped",
          label: codAutoConfirm
            ? "Cash on Delivery order confirmed & stock allocated"
            : isCod
              ? "Cash on Delivery order placed — verification pending"
              : "Order placed — awaiting online payment confirmation",
          note: breakdown.couponCode
            ? `Coupon ${breakdown.couponCode} applied`
            : null,
          actorType: owner.kind === "customer" ? "customer" : "system",
          actorLabel: customerEmail,
        });

        await tx
          .update(checkoutAttempts)
          .set({
            cartId: breakdown.cart.id,
            orderId: orderRow!.id,
            reservationGroupId: reservation.reservationGroupId,
            status: "order_created",
            updatedAt: now,
          })
          .where(eq(checkoutAttempts.id, attemptRow!.id));

        const hydratedAdmin = await this.ordersService.hydrateOrders([orderRow!], {
          includeAdminNotes: false,
          db: tx,
        });
        const {
          customerId: _cid,
          quoteId: _qid,
          reservationGroupId: _rg,
          internalNotes: _notes,
          ...publicOrder
        } = hydratedAdmin[0]!;

        const responsePayload: CheckoutSubmitResponseDto = {
          idempotent: false,
          order: publicOrder,
          paymentAttemptId: paymentAttempt.transaction.id,
          paymentTransactionRef: paymentAttempt.transaction.transactionRef,
          attemptNumber: 1,
          reservationGroupId: reservation.reservationGroupId,
          reservationExpiresAt: isCod
            ? null
            : reservation.expiresAt.toISOString(),
          gatewaySession: paymentAttempt.gatewaySession,
        };

        await tx.insert(idempotencyRecords).values({
          scope: "checkout_submit",
          ownerKey,
          idempotencyKey,
          requestHash,
          responseStatus: 201,
          responseJson: responsePayload as unknown as Record<string, unknown>,
          resourceId: orderRow!.id,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        });

        const emailIds: Array<string | null> = [];
        emailIds.push(
          await this.notificationsService.recordEmailEventTx(tx, {
            idempotencyKey: `order:placed:${orderRow!.id}`,
            templateKey: "order_placed",
            category: "transactional",
            recipientEmail: orderRow!.customerEmail,
            recipientName: orderRow!.customerName,
            customerId: orderRow!.customerId,
            orderId: orderRow!.id,
            variables: {
              customerName: orderRow!.customerName,
              orderNumber: orderRow!.orderNumber,
              totalPayablePaise: orderRow!.totalPayablePaise,
              currencyCode: breakdown.market.currencyCode,
              currencyMinorUnit: breakdown.market.currencyMinorUnit,
              locale: breakdown.market.locale,
              paymentMethod: orderRow!.paymentMethod.toUpperCase(),
            },
          }),
        );

        if (codAutoConfirm) {
          emailIds.push(
            await this.notificationsService.recordEmailEventTx(tx, {
              idempotencyKey: `order:cod_confirmed:${orderRow!.id}`,
              templateKey: "cod_order_confirmed",
              category: "transactional",
              recipientEmail: orderRow!.customerEmail,
              recipientName: orderRow!.customerName,
              customerId: orderRow!.customerId,
              orderId: orderRow!.id,
              variables: {
                customerName: orderRow!.customerName,
                orderNumber: orderRow!.orderNumber,
                totalPayablePaise: orderRow!.totalPayablePaise,
                currencyCode: breakdown.market.currencyCode,
                currencyMinorUnit: breakdown.market.currencyMinorUnit,
                locale: breakdown.market.locale,
              },
            }),
          );
        }

        return {
          idempotent: false as const,
          payload: responsePayload,
          reservationsToSchedule: isCod ? [] : reservation.reservations,
          expiresAtDate: isCod ? null : reservation.expiresAt,
          emailIds,
        };
      },
    );

    if (!committed.idempotent && committed.emailIds.length > 0) {
      await this.notificationsService.dispatchOutboxAfterCommit(
        committed.emailIds,
      );
    }

    if (
      !committed.idempotent &&
      committed.reservationsToSchedule.length > 0 &&
      committed.expiresAtDate
    ) {
      await this.reservationService.enqueueGroupExpiries(
        committed.reservationsToSchedule as Parameters<
          InventoryReservationService["enqueueGroupExpiries"]
        >[0],
        committed.expiresAtDate,
      );
    }

    // Also update customer summary aggregates cleanly when an order confirms (safe no-op if already updated)
    if (owner.kind === "customer") {
      await recomputeCustomerStatsTx(this.dbService.db, owner.customerId);
    }

    return committed.payload;
  }
}

