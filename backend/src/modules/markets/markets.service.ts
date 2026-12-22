import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  isSafeRegexPattern,
  type AuthenticatedActorDto,
  BulkImportProductMarketPricesInput,
  BulkMarketPriceImportReportDto,
  CreateMarketInput,
  MarketAdminDto,
  MarketDetectResponseDto,
  MarketDutiesMode,
  MarketPublicDto,
  MarketSettlementMode,
  MarketShippingCalculationMode,
  MarketShippingMethod,
  MarketShippingRateDto,
  MarketTaxRegime,
  ProductMarketPriceAdminRowDto,
  SaveProductMarketPricesInput,
  UpdateMarketInput,
  UpsertMarketShippingRateInput,
} from "@thol/contracts";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { DatabaseService, type DrizzleDb } from "../../database/database.service";
import {
  markets,
  marketShippingRates,
  productMarketPrices,
  products,
} from "../../database/schema";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { AuditService } from "../audit/audit.service";

export type MarketRow = typeof markets.$inferSelect;
export type MarketShippingRateRow = typeof marketShippingRates.$inferSelect;
export type ProductMarketPriceRow = typeof productMarketPrices.$inferSelect;

export interface ResolvedMarketContext {
  countryCode: string;
  countryName: string;
  currencyCode: string;
  currencyMinorUnit: number;
  locale: string;
  isDefault: boolean;
  isActive: boolean;
  codEnabled: boolean;
  codMaxOrderMinor: number | null;
  codFeeMinor: number | null;
  allowedPaymentMethods: string[];
  settlementMode: MarketSettlementMode;
  postalCodeLabel: string;
  postalCodeRequired: boolean;
  postalCodeRegex: string | null;
  taxRegime: MarketTaxRegime;
  dutiesMode: MarketDutiesMode;
  dutiesNoticeText: string | null;
  shippingPolicyConfigured: boolean;
  shippingCalculationMode: MarketShippingCalculationMode;
  returnPolicyConfigured: boolean;
  returnWindowDays: number | null;
  exchangeEnabled: boolean;
  reverseShippingFeeMinor: number | null;
  manualFxToInr: number | null;
  shippingRates: MarketShippingRateDto[];
}

export interface ResolvedProductMarketPricing {
  availableInMarket: boolean;
  sellingPriceMinor: number;
  compareAtPriceMinor: number | null;
  shippingSurchargeMinor: number;
  customTailoringSurchargeMinor: number;
}

function mapRateDto(row: MarketShippingRateRow): MarketShippingRateDto {
  return {
    id: row.id,
    countryCode: row.countryCode.trim(),
    method: row.method as MarketShippingMethod,
    label: row.label,
    regionCodes: row.regionCodes ?? null,
    minWeightGrams: row.minWeightGrams,
    maxWeightGrams: row.maxWeightGrams,
    feeMinor: row.feeMinor,
    freeShippingThresholdMinor: row.freeShippingThresholdMinor,
    estimatedTransitLabel: row.estimatedTransitLabel,
    isActive: row.isActive,
  };
}

function parseFx(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function computeBlockers(
  row: MarketRow,
  rates: MarketShippingRateRow[],
): string[] {
  const blockers: string[] = [];
  const hasStandardRate = rates.some(
    (r) => r.method === "standard" && r.isActive,
  );
  if (!row.shippingPolicyConfigured) {
    blockers.push("Shipping policy is not marked configured.");
  }
  if (!hasStandardRate && !row.isDefault) {
    blockers.push("Add at least one active standard shipping rate.");
  }
  if (row.taxRegime === "unconfigured") {
    blockers.push("Tax regime must be confirmed (not 'unconfigured').");
  }
  if (row.dutiesMode === "unconfigured") {
    blockers.push("Duties mode (DDU or DDP) must be confirmed.");
  }
  if (!row.returnPolicyConfigured && !row.isDefault) {
    blockers.push(
      "Return policy must be confirmed (set window days to 0 for final sale).",
    );
  }
  if (
    !Array.isArray(row.allowedPaymentMethods) ||
    row.allowedPaymentMethods.length === 0
  ) {
    blockers.push("Select at least one allowed payment method.");
  }
  return blockers;
}

function mapPublicDto(
  row: MarketRow,
  rates: MarketShippingRateRow[],
): MarketPublicDto {
  return {
    countryCode: row.countryCode.trim(),
    countryName: row.countryName,
    currencyCode: row.currencyCode.trim(),
    currencyMinorUnit: row.currencyMinorUnit,
    locale: row.locale,
    isDefault: row.isDefault,
    codEnabled: row.codEnabled,
    allowedPaymentMethods: row.allowedPaymentMethods ?? ["card"],
    postalCodeLabel: row.postalCodeLabel,
    postalCodeRequired: row.postalCodeRequired,
    postalCodeRegex: row.postalCodeRegex,
    dutiesMode: row.dutiesMode as MarketDutiesMode,
    dutiesNoticeText: row.dutiesNoticeText,
    shippingPolicyConfigured: row.shippingPolicyConfigured,
    returnPolicyConfigured: row.returnPolicyConfigured,
    returnWindowDays: row.returnWindowDays,
    exchangeEnabled: row.exchangeEnabled,
    shippingRates: rates.filter((r) => r.isActive).map(mapRateDto),
  };
}

function mapAdminDto(
  row: MarketRow,
  rates: MarketShippingRateRow[],
  visibleProductsCount: number,
): MarketAdminDto {
  return {
    ...mapPublicDto(row, rates),
    shippingRates: rates.map(mapRateDto),
    isActive: row.isActive,
    defaultVisibleForNewProducts: row.defaultVisibleForNewProducts,
    displayOrder: row.displayOrder,
    codMaxOrderMinor: row.codMaxOrderMinor,
    codFeeMinor: row.codFeeMinor,
    settlementMode: row.settlementMode as MarketSettlementMode,
    taxRegime: row.taxRegime as MarketTaxRegime,
    shippingCalculationMode:
      row.shippingCalculationMode as MarketShippingCalculationMode,
    reverseShippingFeeMinor: row.reverseShippingFeeMinor,
    manualFxToInr: parseFx(row.manualFxToInr),
    manualFxUpdatedAt: row.manualFxUpdatedAt
      ? row.manualFxUpdatedAt.toISOString()
      : null,
    activationBlockers: computeBlockers(row, rates),
    visibleProductsCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toContext(
  row: MarketRow,
  rates: MarketShippingRateRow[],
): ResolvedMarketContext {
  return {
    countryCode: row.countryCode.trim(),
    countryName: row.countryName,
    currencyCode: row.currencyCode.trim(),
    currencyMinorUnit: row.currencyMinorUnit,
    locale: row.locale,
    isDefault: row.isDefault,
    isActive: row.isActive,
    codEnabled: row.codEnabled,
    codMaxOrderMinor: row.codMaxOrderMinor,
    codFeeMinor: row.codFeeMinor,
    allowedPaymentMethods: row.allowedPaymentMethods ?? ["card"],
    settlementMode: row.settlementMode as MarketSettlementMode,
    postalCodeLabel: row.postalCodeLabel,
    postalCodeRequired: row.postalCodeRequired,
    postalCodeRegex: row.postalCodeRegex,
    taxRegime: row.taxRegime as MarketTaxRegime,
    dutiesMode: row.dutiesMode as MarketDutiesMode,
    dutiesNoticeText: row.dutiesNoticeText,
    shippingPolicyConfigured: row.shippingPolicyConfigured,
    shippingCalculationMode:
      row.shippingCalculationMode as MarketShippingCalculationMode,
    returnPolicyConfigured: row.returnPolicyConfigured,
    returnWindowDays: row.returnWindowDays,
    exchangeEnabled: row.exchangeEnabled,
    reverseShippingFeeMinor: row.reverseShippingFeeMinor,
    manualFxToInr: parseFx(row.manualFxToInr),
    shippingRates: rates.filter((r) => r.isActive).map(mapRateDto),
  };
}

function parseCookieValue(
  cookieHeader: string | undefined,
  name: string,
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [rawKey, ...rest] = part.split("=");
    if (rawKey?.trim() === name) {
      const val = rest.join("=").trim();
      if (!val) return null;
      try {
        return decodeURIComponent(val);
      } catch {
        return null;
      }
    }
  }
  return null;
}

@Injectable()
export class MarketsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly hotCache: HotCacheService,
  ) {}

  private async invalidateCatalogCaches(): Promise<void> {
    await Promise.all([
      this.hotCache.invalidatePrefix("catalog:list:"),
      this.hotCache.invalidatePrefix("catalog:pdp:"),
      this.hotCache.invalidatePrefix("catalog:col:"),
      this.hotCache.invalidatePrefix("store:delivery-policy"),
    ]);
  }

  private buildSafeFallbackDefault(): ResolvedMarketContext {
    return {
      countryCode: "IN",
      countryName: "India",
      currencyCode: "INR",
      currencyMinorUnit: 2,
      locale: "en-IN",
      isDefault: true,
      isActive: true,
      codEnabled: true,
      codMaxOrderMinor: null,
      codFeeMinor: null,
      allowedPaymentMethods: ["card", "upi", "netbanking", "wallet", "cod"],
      settlementMode: "native_currency",
      postalCodeLabel: "Pincode",
      postalCodeRequired: true,
      postalCodeRegex: "^[1-9][0-9]{5}$",
      taxRegime: "domestic_gst",
      dutiesMode: "ddp",
      dutiesNoticeText: null,
      shippingPolicyConfigured: false,
      shippingCalculationMode: "flat_plus_surcharge",
      returnPolicyConfigured: false,
      returnWindowDays: null,
      exchangeEnabled: false,
      reverseShippingFeeMinor: null,
      manualFxToInr: 1,
      shippingRates: [],
    };
  }

  async resolveActiveMarket(
    countryCode?: string | null,
    db: DrizzleDb = this.dbService.db,
  ): Promise<ResolvedMarketContext> {
    const normalized = countryCode?.trim().toUpperCase();
    const rows = await db
      .select()
      .from(markets)
      .where(eq(markets.isActive, true))
      .orderBy(asc(markets.displayOrder), asc(markets.countryCode));

    if (rows.length === 0) return this.buildSafeFallbackDefault();

    const matched =
      (normalized
        ? rows.find((r) => r.countryCode.trim().toUpperCase() === normalized)
        : undefined) ??
      rows.find((r) => r.isDefault) ??
      rows[0]!;

    const rates = await db
      .select()
      .from(marketShippingRates)
      .where(
        and(
          eq(marketShippingRates.countryCode, matched.countryCode),
          eq(marketShippingRates.isActive, true),
        ),
      );

    return toContext(matched, rates);
  }

  async getDefaultMarket(
    db: DrizzleDb = this.dbService.db,
  ): Promise<ResolvedMarketContext> {
    return this.resolveActiveMarket(null, db);
  }

  async getMarketByCode(
    countryCode: string,
    db: DrizzleDb = this.dbService.db,
  ): Promise<ResolvedMarketContext | null> {
    const code = countryCode.trim().toUpperCase();
    const [row] = await db
      .select()
      .from(markets)
      .where(eq(markets.countryCode, code))
      .limit(1);
    if (!row) return null;
    const rates = await db
      .select()
      .from(marketShippingRates)
      .where(eq(marketShippingRates.countryCode, code));
    return toContext(row, rates);
  }

  async listPublicActiveMarkets(): Promise<MarketPublicDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(markets)
      .where(eq(markets.isActive, true))
      .orderBy(asc(markets.displayOrder), asc(markets.countryCode));

    if (rows.length === 0) return [];
    const codes = rows.map((r) => r.countryCode.trim());
    const allRates = await this.dbService.db
      .select()
      .from(marketShippingRates)
      .where(
        and(
          inArray(marketShippingRates.countryCode, codes),
          eq(marketShippingRates.isActive, true),
        ),
      );
    const rateMap = new Map<string, MarketShippingRateRow[]>();
    for (const r of allRates) {
      const k = r.countryCode.trim();
      const arr = rateMap.get(k) ?? [];
      arr.push(r);
      rateMap.set(k, arr);
    }
    return rows.map((r) => mapPublicDto(r, rateMap.get(r.countryCode.trim()) ?? []));
  }

  async detectMarket(params: {
    queryCountry?: string;
    cookieHeader?: string;
    cfIpCountry?: string;
  }): Promise<MarketDetectResponseDto> {
    const active = await this.listPublicActiveMarkets();
    const activeMap = new Map(active.map((m) => [m.countryCode, m]));
    const fallback =
      active.find((m) => m.isDefault) ??
      active[0] ??
      mapPublicDto(
        {
          ...this.buildSafeFallbackDefault(),
          manualFxToInr: "1",
          manualFxUpdatedAt: null,
          defaultVisibleForNewProducts: true,
          displayOrder: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        [],
      );

    const qCode = params.queryCountry?.trim().toUpperCase() || null;
    if (qCode && /^[A-Z]{2}$/.test(qCode)) {
      const hit = activeMap.get(qCode);
      if (hit) {
        return {
          detectedCountryCode: qCode,
          matchedMarket: hit,
          isExactMatch: true,
          source: "query",
        };
      }
    }

    const cookieCode =
      parseCookieValue(params.cookieHeader, "thol_market")?.toUpperCase() ||
      null;
    if (cookieCode && /^[A-Z]{2}$/.test(cookieCode)) {
      const hit = activeMap.get(cookieCode);
      if (hit) {
        return {
          detectedCountryCode: cookieCode,
          matchedMarket: hit,
          isExactMatch: true,
          source: "cookie",
        };
      }
    }

    const cfCode = params.cfIpCountry?.trim().toUpperCase() || null;
    if (cfCode && /^[A-Z]{2}$/.test(cfCode) && cfCode !== "XX" && cfCode !== "T1") {
      const hit = activeMap.get(cfCode);
      if (hit) {
        return {
          detectedCountryCode: cfCode,
          matchedMarket: hit,
          isExactMatch: true,
          source: "cf_header",
        };
      }
      return {
        detectedCountryCode: cfCode,
        matchedMarket: fallback,
        isExactMatch: false,
        source: "default",
      };
    }

    return {
      detectedCountryCode: null,
      matchedMarket: fallback,
      isExactMatch: true,
      source: "default",
    };
  }

  /**
   * Authoritative per-product price resolver.
   * For non-default markets (country !== 'IN'), NEVER falls back to INR price or INR variant overrides.
   */
  resolveProductPrice(params: {
    market: ResolvedMarketContext;
    productSellingPricePaise: number;
    productCompareAtPricePaise: number | null;
    productCustomTailoringSurchargePaise: number;
    variantPriceOverridePaise?: number | null;
    marketPriceRow?: ProductMarketPriceRow | null;
  }): ResolvedProductMarketPricing {
    const row = params.marketPriceRow;
    if (params.market.isDefault) {
      if (row && !row.isVisible) {
        return {
          availableInMarket: false,
          sellingPriceMinor:
            row.sellingPriceMinor ?? params.productSellingPricePaise,
          compareAtPriceMinor:
            row.compareAtPriceMinor ?? params.productCompareAtPricePaise,
          shippingSurchargeMinor: row.shippingSurchargeMinor,
          customTailoringSurchargeMinor:
            row.customTailoringSurchargeMinor ||
            params.productCustomTailoringSurchargePaise,
        };
      }
      const baseSelling =
        params.variantPriceOverridePaise ??
        row?.sellingPriceMinor ??
        params.productSellingPricePaise;
      const baseCompare =
        row?.compareAtPriceMinor ?? params.productCompareAtPricePaise;
      return {
        availableInMarket: true,
        sellingPriceMinor: baseSelling,
        compareAtPriceMinor:
          baseCompare !== null && baseCompare >= baseSelling
            ? baseCompare
            : null,
        shippingSurchargeMinor: row?.shippingSurchargeMinor ?? 0,
        customTailoringSurchargeMinor:
          row && row.customTailoringSurchargeMinor > 0
            ? row.customTailoringSurchargeMinor
            : params.productCustomTailoringSurchargePaise,
      };
    }

    // Intentional product-level pricing for non-default markets: international prices are
    // configured per product (`product_market_prices`), never falling back to INR variant overrides.
    if (
      !row ||
      !row.isVisible ||
      row.sellingPriceMinor === null ||
      row.sellingPriceMinor === undefined
    ) {
      return {
        availableInMarket: false,
        sellingPriceMinor: 0,
        compareAtPriceMinor: null,
        shippingSurchargeMinor: row?.shippingSurchargeMinor ?? 0,
        customTailoringSurchargeMinor: row?.customTailoringSurchargeMinor ?? 0,
      };
    }

    return {
      availableInMarket: true,
      sellingPriceMinor: row.sellingPriceMinor,
      compareAtPriceMinor:
        row.compareAtPriceMinor !== null &&
        row.compareAtPriceMinor >= row.sellingPriceMinor
          ? row.compareAtPriceMinor
          : null,
      shippingSurchargeMinor: row.shippingSurchargeMinor ?? 0,
      customTailoringSurchargeMinor: row.customTailoringSurchargeMinor ?? 0,
    };
  }

  /**
   * Selects matching market shipping rate supporting flat, region-specific, and weight-tier rules.
   */
  resolveShippingCharge(params: {
    market: ResolvedMarketContext;
    method: MarketShippingMethod;
    subtotalMinor: number;
    totalWeightGrams: number;
    regionCode?: string | null;
    productSurchargeTotalMinor: number;
  }): {
    found: boolean;
    baseFeeMinor: number;
    surchargeMinor: number;
    totalFeeMinor: number;
    freeApplied: boolean;
    matchedLabel: string | null;
    estimatedTransitLabel: string | null;
  } {
    const methodRates = params.market.shippingRates.filter(
      (r) => r.method === params.method && r.isActive,
    );
    if (methodRates.length === 0) {
      return {
        found: false,
        baseFeeMinor: 0,
        surchargeMinor: 0,
        totalFeeMinor: 0,
        freeApplied: false,
        matchedLabel: null,
        estimatedTransitLabel: null,
      };
    }

    const regionUpper = params.regionCode?.trim().toUpperCase() || null;

    // Prefer exact region match -> then weight-tier match -> then nationwide default
    const regionMatched = regionUpper
      ? methodRates.filter(
          (r) =>
            Array.isArray(r.regionCodes) &&
            r.regionCodes.map((c) => c.toUpperCase()).includes(regionUpper),
        )
      : [];
    const pool =
      regionMatched.length > 0
        ? regionMatched
        : methodRates.filter(
            (r) => !r.regionCodes || r.regionCodes.length === 0,
          );

    const w = Math.max(0, params.totalWeightGrams);
    const hasWeightTiers = pool.some(
      (r) => r.minWeightGrams !== null || r.maxWeightGrams !== null,
    );
    const weightMatched = pool.find((r) => {
      const minOk = r.minWeightGrams === null || w >= r.minWeightGrams;
      const maxOk = r.maxWeightGrams === null || w <= r.maxWeightGrams;
      return (r.minWeightGrams !== null || r.maxWeightGrams !== null) && minOk && maxOk;
    });
    const catchAll = pool.find(
      (r) => r.minWeightGrams === null && r.maxWeightGrams === null,
    );
    const chosen = weightMatched ?? catchAll ?? (hasWeightTiers ? undefined : pool[0]);

    if (!chosen) {
      return {
        found: false,
        baseFeeMinor: 0,
        surchargeMinor: 0,
        totalFeeMinor: 0,
        freeApplied: false,
        matchedLabel: null,
        estimatedTransitLabel: null,
      };
    }

    const freeApplied =
      chosen.freeShippingThresholdMinor !== null &&
      params.subtotalMinor >= chosen.freeShippingThresholdMinor;
    const baseFeeMinor = freeApplied ? 0 : chosen.feeMinor;
    const surchargeMinor =
      params.market.shippingCalculationMode === "flat"
        ? 0
        : Math.max(0, params.productSurchargeTotalMinor);

    return {
      found: true,
      baseFeeMinor,
      surchargeMinor,
      totalFeeMinor: baseFeeMinor + surchargeMinor,
      freeApplied,
      matchedLabel: chosen.label,
      estimatedTransitLabel: chosen.estimatedTransitLabel,
    };
  }

  // ---- ADMIN APIs ----

  async listAdminMarkets(): Promise<MarketAdminDto[]> {
    const rows = await this.dbService.db
      .select()
      .from(markets)
      .orderBy(asc(markets.displayOrder), asc(markets.countryCode));
    const allRates = await this.dbService.db
      .select()
      .from(marketShippingRates)
      .orderBy(asc(marketShippingRates.method), asc(marketShippingRates.feeMinor));

    const visCounts = await this.dbService.db
      .select({
        countryCode: productMarketPrices.countryCode,
        cnt: sql<number>`count(*)::int`,
      })
      .from(productMarketPrices)
      .where(eq(productMarketPrices.isVisible, true))
      .groupBy(productMarketPrices.countryCode);

    const visMap = new Map(visCounts.map((v) => [v.countryCode.trim(), v.cnt]));
    const rateMap = new Map<string, MarketShippingRateRow[]>();
    for (const r of allRates) {
      const k = r.countryCode.trim();
      const arr = rateMap.get(k) ?? [];
      arr.push(r);
      rateMap.set(k, arr);
    }
    return rows.map((r) => {
      const code = r.countryCode.trim();
      return mapAdminDto(r, rateMap.get(code) ?? [], visMap.get(code) ?? 0);
    });
  }

  async createMarket(
    actor: AuthenticatedActorDto,
    input: CreateMarketInput,
  ): Promise<MarketAdminDto> {
    const code = input.countryCode.toUpperCase();
    const [existing] = await this.dbService.db
      .select({ countryCode: markets.countryCode })
      .from(markets)
      .where(eq(markets.countryCode, code))
      .limit(1);
    if (existing) {
      throw new ConflictException({
        code: "CONFLICT",
        message: `Market '${code}' already exists.`,
      });
    }

    if (input.postalCodeRegex && !isSafeRegexPattern(input.postalCodeRegex)) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Invalid or unsafe postalCodeRegex pattern.",
      });
    }

    const [created] = await this.dbService.db
      .insert(markets)
      .values({
        countryCode: code,
        countryName: input.countryName,
        currencyCode: input.currencyCode.toUpperCase(),
        currencyMinorUnit: input.currencyMinorUnit,
        locale: input.locale,
        isActive: false, // Always created inactive until readiness gates pass!
        isDefault: false,
        defaultVisibleForNewProducts: input.defaultVisibleForNewProducts,
        displayOrder: input.displayOrder,
        allowedPaymentMethods: input.allowedPaymentMethods,
        codEnabled: input.codEnabled,
        codMaxOrderMinor: input.codMaxOrderMinor ?? null,
        codFeeMinor: input.codFeeMinor ?? null,
        settlementMode: input.settlementMode,
        postalCodeLabel: input.postalCodeLabel,
        postalCodeRequired: input.postalCodeRequired,
        postalCodeRegex: input.postalCodeRegex ?? null,
        taxRegime: input.taxRegime,
        dutiesMode: input.dutiesMode,
        dutiesNoticeText: input.dutiesNoticeText ?? null,
        shippingPolicyConfigured: input.shippingPolicyConfigured,
        shippingCalculationMode: input.shippingCalculationMode,
        returnPolicyConfigured: input.returnPolicyConfigured,
        returnWindowDays: input.returnWindowDays ?? null,
        exchangeEnabled: input.exchangeEnabled,
        reverseShippingFeeMinor: input.reverseShippingFeeMinor ?? null,
        manualFxToInr:
          input.manualFxToInr !== null && input.manualFxToInr !== undefined
            ? String(input.manualFxToInr)
            : null,
        manualFxUpdatedAt:
          input.manualFxToInr !== null && input.manualFxToInr !== undefined
            ? new Date()
            : null,
      })
      .returning();

    await this.auditService.record({
      actor,
      action: "market.created",
      entityType: "market",
      entityId: code,
      summary: `Added market ${code} (${input.currencyCode}) as inactive draft`,
    });

    return mapAdminDto(created!, [], 0);
  }

  async updateMarket(
    actor: AuthenticatedActorDto,
    countryCode: string,
    input: UpdateMarketInput,
  ): Promise<MarketAdminDto> {
    const code = countryCode.trim().toUpperCase();
    const [existing] = await this.dbService.db
      .select()
      .from(markets)
      .where(eq(markets.countryCode, code))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: `Market '${code}' not found.`,
      });
    }

    if (input.isActive === false && existing.isDefault) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "The default market cannot be deactivated.",
      });
    }

    if (input.postalCodeRegex && !isSafeRegexPattern(input.postalCodeRegex)) {
      throw new BadRequestException({
        code: "VALIDATION_ERROR",
        message: "Invalid or unsafe postalCodeRegex pattern.",
      });
    }

    const rates = await this.dbService.db
      .select()
      .from(marketShippingRates)
      .where(eq(marketShippingRates.countryCode, code));

    const mergedPreview: MarketRow = {
      ...existing,
      ...(input.shippingPolicyConfigured !== undefined
        ? { shippingPolicyConfigured: input.shippingPolicyConfigured }
        : {}),
      ...(input.taxRegime !== undefined ? { taxRegime: input.taxRegime } : {}),
      ...(input.dutiesMode !== undefined
        ? { dutiesMode: input.dutiesMode }
        : {}),
      ...(input.returnPolicyConfigured !== undefined
        ? { returnPolicyConfigured: input.returnPolicyConfigured }
        : {}),
      ...(input.allowedPaymentMethods !== undefined
        ? { allowedPaymentMethods: input.allowedPaymentMethods }
        : {}),
    };

    if (input.isActive === true && !existing.isDefault) {
      const blockers = computeBlockers(mergedPreview, rates);
      if (blockers.length > 0) {
        throw new UnprocessableEntityException({
          code: "MARKET_CONFIGURATION_INCOMPLETE",
          message: `Cannot activate ${code}: ${blockers.join(" ")}`,
          details: { blockers },
        });
      }
    }

    const [updated] = await this.dbService.db
      .update(markets)
      .set({
        ...(input.countryName !== undefined
          ? { countryName: input.countryName }
          : {}),
        ...(input.currencyCode !== undefined
          ? { currencyCode: input.currencyCode.toUpperCase() }
          : {}),
        ...(input.currencyMinorUnit !== undefined
          ? { currencyMinorUnit: input.currencyMinorUnit }
          : {}),
        ...(input.locale !== undefined ? { locale: input.locale } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.defaultVisibleForNewProducts !== undefined
          ? { defaultVisibleForNewProducts: input.defaultVisibleForNewProducts }
          : {}),
        ...(input.displayOrder !== undefined
          ? { displayOrder: input.displayOrder }
          : {}),
        ...(input.allowedPaymentMethods !== undefined
          ? { allowedPaymentMethods: input.allowedPaymentMethods }
          : {}),
        ...(input.codEnabled !== undefined
          ? { codEnabled: input.codEnabled }
          : {}),
        ...(input.codMaxOrderMinor !== undefined
          ? { codMaxOrderMinor: input.codMaxOrderMinor }
          : {}),
        ...(input.codFeeMinor !== undefined
          ? { codFeeMinor: input.codFeeMinor }
          : {}),
        ...(input.settlementMode !== undefined
          ? { settlementMode: input.settlementMode }
          : {}),
        ...(input.postalCodeLabel !== undefined
          ? { postalCodeLabel: input.postalCodeLabel }
          : {}),
        ...(input.postalCodeRequired !== undefined
          ? { postalCodeRequired: input.postalCodeRequired }
          : {}),
        ...(input.postalCodeRegex !== undefined
          ? { postalCodeRegex: input.postalCodeRegex }
          : {}),
        ...(input.taxRegime !== undefined ? { taxRegime: input.taxRegime } : {}),
        ...(input.dutiesMode !== undefined
          ? { dutiesMode: input.dutiesMode }
          : {}),
        ...(input.dutiesNoticeText !== undefined
          ? { dutiesNoticeText: input.dutiesNoticeText }
          : {}),
        ...(input.shippingPolicyConfigured !== undefined
          ? { shippingPolicyConfigured: input.shippingPolicyConfigured }
          : {}),
        ...(input.shippingCalculationMode !== undefined
          ? { shippingCalculationMode: input.shippingCalculationMode }
          : {}),
        ...(input.returnPolicyConfigured !== undefined
          ? { returnPolicyConfigured: input.returnPolicyConfigured }
          : {}),
        ...(input.returnWindowDays !== undefined
          ? { returnWindowDays: input.returnWindowDays }
          : {}),
        ...(input.exchangeEnabled !== undefined
          ? { exchangeEnabled: input.exchangeEnabled }
          : {}),
        ...(input.reverseShippingFeeMinor !== undefined
          ? { reverseShippingFeeMinor: input.reverseShippingFeeMinor }
          : {}),
        ...(input.manualFxToInr !== undefined
          ? {
              manualFxToInr:
                input.manualFxToInr === null
                  ? null
                  : String(input.manualFxToInr),
              manualFxUpdatedAt: input.manualFxToInr === null ? null : new Date(),
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(markets.countryCode, code))
      .returning();

    await this.auditService.record({
      actor,
      action: "market.updated",
      entityType: "market",
      entityId: code,
      summary: `Updated market ${code} (active=${updated!.isActive})`,
    });

    const visCountRes = await this.dbService.db
      .select({ cnt: sql<number>`count(*)::int` })
      .from(productMarketPrices)
      .where(
        and(
          eq(productMarketPrices.countryCode, code),
          eq(productMarketPrices.isVisible, true),
        ),
      );
    await this.invalidateCatalogCaches();
    return mapAdminDto(updated!, rates, visCountRes[0]?.cnt ?? 0);
  }

  async upsertShippingRate(
    actor: AuthenticatedActorDto,
    countryCode: string,
    input: UpsertMarketShippingRateInput,
  ): Promise<MarketShippingRateDto> {
    const code = countryCode.trim().toUpperCase();
    const [m] = await this.dbService.db
      .select({ countryCode: markets.countryCode })
      .from(markets)
      .where(eq(markets.countryCode, code))
      .limit(1);
    if (!m) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: `Market '${code}' not found.`,
      });
    }

    let saved: MarketShippingRateRow;
    if (input.id) {
      const [updated] = await this.dbService.db
        .update(marketShippingRates)
        .set({
          method: input.method,
          label: input.label ?? null,
          regionCodes: input.regionCodes ?? null,
          minWeightGrams: input.minWeightGrams ?? null,
          maxWeightGrams: input.maxWeightGrams ?? null,
          feeMinor: input.feeMinor,
          freeShippingThresholdMinor: input.freeShippingThresholdMinor ?? null,
          estimatedTransitLabel: input.estimatedTransitLabel ?? null,
          isActive: input.isActive,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(marketShippingRates.id, input.id),
            eq(marketShippingRates.countryCode, code),
          ),
        )
        .returning();
      if (!updated) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Shipping rate not found for this market.",
        });
      }
      saved = updated;
    } else {
      const [created] = await this.dbService.db
        .insert(marketShippingRates)
        .values({
          countryCode: code,
          method: input.method,
          label: input.label ?? null,
          regionCodes: input.regionCodes ?? null,
          minWeightGrams: input.minWeightGrams ?? null,
          maxWeightGrams: input.maxWeightGrams ?? null,
          feeMinor: input.feeMinor,
          freeShippingThresholdMinor: input.freeShippingThresholdMinor ?? null,
          estimatedTransitLabel: input.estimatedTransitLabel ?? null,
          isActive: input.isActive,
        })
        .returning();
      saved = created!;
    }

    await this.auditService.record({
      actor,
      action: "market.shipping_rate.saved",
      entityType: "market_shipping_rate",
      entityId: saved.id,
      summary: `Saved ${input.method} shipping rate for ${code} (${input.feeMinor} minor)`,
    });

    await this.invalidateCatalogCaches();
    return mapRateDto(saved);
  }

  async deleteShippingRate(
    actor: AuthenticatedActorDto,
    rateId: string,
  ): Promise<{ deleted: true; id: string }> {
    const [removed] = await this.dbService.db
      .delete(marketShippingRates)
      .where(eq(marketShippingRates.id, rateId))
      .returning();
    if (!removed) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Shipping rate not found.",
      });
    }
    await this.auditService.record({
      actor,
      action: "market.shipping_rate.deleted",
      entityType: "market_shipping_rate",
      entityId: rateId,
      summary: `Deleted shipping rate for ${removed.countryCode.trim()}`,
    });
    await this.invalidateCatalogCaches();
    return { deleted: true, id: rateId };
  }

  async getProductMarketMatrix(
    productId: string,
  ): Promise<ProductMarketPriceAdminRowDto[]> {
    const [product] = await this.dbService.db
      .select()
      .from(products)
      .where(and(eq(products.id, productId), isNull(products.deletedAt)))
      .limit(1);
    if (!product) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found.",
      });
    }

    const [allMarkets, existingPrices, allRates] = await Promise.all([
      this.dbService.db
        .select()
        .from(markets)
        .orderBy(asc(markets.displayOrder), asc(markets.countryCode)),
      this.dbService.db
        .select()
        .from(productMarketPrices)
        .where(eq(productMarketPrices.productId, productId)),
      this.dbService.db
        .select()
        .from(marketShippingRates)
        .where(
          and(
            eq(marketShippingRates.method, "standard"),
            eq(marketShippingRates.isActive, true),
          ),
        ),
    ]);

    const priceMap = new Map(
      existingPrices.map((p) => [p.countryCode.trim(), p]),
    );
    const stdRateMap = new Map<string, MarketShippingRateRow>();
    for (const r of allRates) {
      const k = r.countryCode.trim();
      if (!stdRateMap.has(k) || !r.regionCodes?.length) {
        stdRateMap.set(k, r);
      }
    }

    return allMarkets.map((m) => {
      const code = m.countryCode.trim();
      const row = priceMap.get(code);
      const stdRate = stdRateMap.get(code);
      return {
        countryCode: code,
        countryName: m.countryName,
        currencyCode: m.currencyCode.trim(),
        currencyMinorUnit: m.currencyMinorUnit,
        locale: m.locale,
        isActiveMarket: m.isActive,
        isDefaultMarket: m.isDefault,
        manualFxToInr: parseFx(m.manualFxToInr),
        isVisible: row ? row.isVisible : m.isDefault,
        sellingPriceMinor: row
          ? row.sellingPriceMinor
          : m.isDefault
            ? product.sellingPricePaise
            : null,
        compareAtPriceMinor: row
          ? row.compareAtPriceMinor
          : m.isDefault
            ? product.compareAtPricePaise
            : null,
        shippingSurchargeMinor: row?.shippingSurchargeMinor ?? 0,
        customTailoringSurchargeMinor:
          row?.customTailoringSurchargeMinor ??
          (m.isDefault ? product.customTailoringSurchargePaise : 0),
        standardShippingFeeMinor: stdRate?.feeMinor ?? null,
        freeShippingThresholdMinor: stdRate?.freeShippingThresholdMinor ?? null,
      };
    });
  }

  async saveProductMarketPrices(
    actor: AuthenticatedActorDto,
    productId: string,
    input: SaveProductMarketPricesInput,
  ): Promise<ProductMarketPriceAdminRowDto[]> {
    const [product] = await this.dbService.db
      .select({ id: products.id, slug: products.slug })
      .from(products)
      .where(and(eq(products.id, productId), isNull(products.deletedAt)))
      .limit(1);
    if (!product) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found.",
      });
    }

    const marketRows = await this.dbService.db.select().from(markets);
    const knownCodes = new Set(marketRows.map((m) => m.countryCode.trim()));

    await this.dbService.withTransaction(async (tx) => {
      for (const entry of input.entries) {
        const code = entry.countryCode.toUpperCase();
        if (!knownCodes.has(code)) {
          throw new BadRequestException({
            code: "VALIDATION_ERROR",
            message: `Unknown market country code: ${code}`,
          });
        }
        await tx
          .insert(productMarketPrices)
          .values({
            productId,
            countryCode: code,
            isVisible: entry.isVisible,
            sellingPriceMinor: entry.sellingPriceMinor ?? null,
            compareAtPriceMinor: entry.compareAtPriceMinor ?? null,
            shippingSurchargeMinor: entry.shippingSurchargeMinor ?? 0,
            customTailoringSurchargeMinor:
              entry.customTailoringSurchargeMinor ?? 0,
          })
          .onConflictDoUpdate({
            target: [
              productMarketPrices.productId,
              productMarketPrices.countryCode,
            ],
            set: {
              isVisible: entry.isVisible,
              sellingPriceMinor: entry.sellingPriceMinor ?? null,
              compareAtPriceMinor: entry.compareAtPriceMinor ?? null,
              shippingSurchargeMinor: entry.shippingSurchargeMinor ?? 0,
              customTailoringSurchargeMinor:
                entry.customTailoringSurchargeMinor ?? 0,
              updatedAt: new Date(),
            },
          });
      }

      await this.auditService.record(
        {
          actor,
          action: "product.market_prices.updated",
          entityType: "product",
          entityId: productId,
          summary: `Updated market pricing matrix (${input.entries.length} countries) for ${product.slug}`,
        },
        tx,
      );
    });

    await this.invalidateCatalogCaches();
    return this.getProductMarketMatrix(productId);
  }

  async bulkImportProductMarketPrices(
    actor: AuthenticatedActorDto,
    input: BulkImportProductMarketPricesInput,
  ): Promise<BulkMarketPriceImportReportDto> {
    const [allProducts, allMarkets] = await Promise.all([
      this.dbService.db
        .select({
          id: products.id,
          skuBase: products.skuBase,
          slug: products.slug,
        })
        .from(products)
        .where(isNull(products.deletedAt)),
      this.dbService.db
        .select({ countryCode: markets.countryCode })
        .from(markets),
    ]);

    const bySku = new Map(
      allProducts.map((p) => [p.skuBase.trim().toUpperCase(), p.id]),
    );
    const bySlug = new Map(
      allProducts.map((p) => [p.slug.trim().toLowerCase(), p.id]),
    );
    const validCodes = new Set(allMarkets.map((m) => m.countryCode.trim()));

    const errors: BulkMarketPriceImportReportDto["errors"] = [];
    const validRows: Array<{
      productId: string;
      countryCode: string;
      isVisible: boolean;
      sellingPriceMinor: number | null;
      compareAtPriceMinor: number | null;
      shippingSurchargeMinor: number;
      customTailoringSurchargeMinor: number;
    }> = [];

    input.rows.forEach((row, idx) => {
      const code = row.countryCode.toUpperCase();
      const ident = row.skuBase || row.slug || `row-${idx + 1}`;
      const productId =
        (row.skuBase ? bySku.get(row.skuBase.trim().toUpperCase()) : undefined) ??
        (row.slug ? bySlug.get(row.slug.trim().toLowerCase()) : undefined);

      if (!productId) {
        errors.push({
          rowIndex: idx + 1,
          identifier: ident,
          countryCode: code,
          message: "Product not found by skuBase or slug.",
        });
        return;
      }
      if (!validCodes.has(code)) {
        errors.push({
          rowIndex: idx + 1,
          identifier: ident,
          countryCode: code,
          message: `Market '${code}' does not exist.`,
        });
        return;
      }
      if (
        row.isVisible &&
        (row.sellingPriceMinor === null || row.sellingPriceMinor === undefined)
      ) {
        errors.push({
          rowIndex: idx + 1,
          identifier: ident,
          countryCode: code,
          message: "Visible rows require sellingPriceMinor.",
        });
        return;
      }
      if (
        row.compareAtPriceMinor !== null &&
        row.compareAtPriceMinor !== undefined &&
        (row.sellingPriceMinor === null ||
          row.sellingPriceMinor === undefined ||
          row.compareAtPriceMinor < row.sellingPriceMinor)
      ) {
        errors.push({
          rowIndex: idx + 1,
          identifier: ident,
          countryCode: code,
          message: "compareAtPriceMinor must be >= sellingPriceMinor.",
        });
        return;
      }

      validRows.push({
        productId,
        countryCode: code,
        isVisible: row.isVisible,
        sellingPriceMinor: row.sellingPriceMinor ?? null,
        compareAtPriceMinor: row.compareAtPriceMinor ?? null,
        shippingSurchargeMinor: row.shippingSurchargeMinor ?? 0,
        customTailoringSurchargeMinor: row.customTailoringSurchargeMinor ?? 0,
      });
    });

    if (!input.dryRun && validRows.length > 0) {
      await this.dbService.withTransaction(async (tx) => {
        for (const row of validRows) {
          await tx
            .insert(productMarketPrices)
            .values(row)
            .onConflictDoUpdate({
              target: [
                productMarketPrices.productId,
                productMarketPrices.countryCode,
              ],
              set: {
                isVisible: row.isVisible,
                sellingPriceMinor: row.sellingPriceMinor,
                compareAtPriceMinor: row.compareAtPriceMinor,
                shippingSurchargeMinor: row.shippingSurchargeMinor,
                customTailoringSurchargeMinor:
                  row.customTailoringSurchargeMinor,
                updatedAt: new Date(),
              },
            });
        }
        await this.auditService.record(
          {
            actor,
            action: "market.product_prices.bulk_imported",
            entityType: "market",
            entityId: "bulk",
            summary: `Bulk imported ${validRows.length} product-market pricing rows`,
          },
          tx,
        );
      });
      await this.invalidateCatalogCaches();
    }

    return {
      dryRun: input.dryRun,
      totalRows: input.rows.length,
      validCount: validRows.length,
      appliedCount: input.dryRun ? 0 : validRows.length,
      errorCount: errors.length,
      errors,
    };
  }

  async exportAllProductMarketPrices() {
    const rows = await this.dbService.db
      .select({
        skuBase: products.skuBase,
        slug: products.slug,
        productName: products.name,
        countryCode: productMarketPrices.countryCode,
        isVisible: productMarketPrices.isVisible,
        sellingPriceMinor: productMarketPrices.sellingPriceMinor,
        compareAtPriceMinor: productMarketPrices.compareAtPriceMinor,
        shippingSurchargeMinor: productMarketPrices.shippingSurchargeMinor,
        customTailoringSurchargeMinor:
          productMarketPrices.customTailoringSurchargeMinor,
      })
      .from(productMarketPrices)
      .innerJoin(products, eq(productMarketPrices.productId, products.id))
      .where(isNull(products.deletedAt))
      .orderBy(asc(products.skuBase), asc(productMarketPrices.countryCode));

    return rows.map((r) => ({
      ...r,
      countryCode: r.countryCode.trim(),
    }));
  }
}

