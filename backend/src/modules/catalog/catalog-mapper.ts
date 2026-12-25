import type {
  AuthenticatedActorDto,
  ProductAdminDto,
  ProductPublicDto,
  ProductSwatchSiblingDto,
  PublicAvailabilityStatus,
} from "@thol/contracts";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { DrizzleDb } from "../../database/database.service";
import {
  categories,
  collectionProducts,
  collections,
  inventoryBalances,
  productCategories,
  productMarketPrices,
  productMedia,
  productReviews,
  products,
  productVariants,
  storeSettings,
} from "../../database/schema";
import { resolvePublicAvailability } from "../inventory/inventory-availability.util";
import type { ResolvedMarketContext } from "../markets/markets.service";

const CATEGORIES_CACHE_TTL_MS = 30_000;
let cachedCategories: {
  rows: Array<typeof categories.$inferSelect>;
  expiresAtMs: number;
} | null = null;

export function invalidateCategoryCache(): void {
  cachedCategories = null;
}

async function loadCategoriesWithCache(
  db: DrizzleDb,
  bypassCache: boolean,
): Promise<Array<typeof categories.$inferSelect>> {
  const now = Date.now();
  if (!bypassCache && cachedCategories && cachedCategories.expiresAtMs > now) {
    return cachedCategories.rows;
  }
  const rows = await db.select().from(categories);
  if (!bypassCache) {
    cachedCategories = {
      rows,
      expiresAtMs: now + CATEGORIES_CACHE_TTL_MS,
    };
  }
  return rows;
}

export async function hydrateProducts(
  db: DrizzleDb,
  productRows: Array<typeof products.$inferSelect>,
  options: {
    includeNonReadyMedia?: boolean;
    includeUnpublishedMeta?: boolean;
    market?: ResolvedMarketContext | null;
  } = {},
): Promise<Map<string, ProductPublicDto>> {
  const result = new Map<string, ProductPublicDto>();
  if (productRows.length === 0) {
    return result;
  }

  const productIds = productRows.map((p) => p.id);

  const [
    variantRows,
    balanceRows,
    settingsRow,
    mediaRows,
    extraCategoryRows,
    collectionLinkRows,
    allCategories,
    marketPriceRows,
    ratingRows,
  ] = await Promise.all([
    db
      .select()
      .from(productVariants)
      .where(
        and(
          inArray(productVariants.productId, productIds),
          isNull(productVariants.deletedAt),
        ),
      )
      .orderBy(asc(productVariants.displayOrder), asc(productVariants.createdAt)),
    db
      .select()
      .from(inventoryBalances)
      .where(inArray(inventoryBalances.productId, productIds)),
    db
      .select({
        lowStockThreshold: storeSettings.lowStockThreshold,
        revealLowStockPublicly: storeSettings.revealLowStockPublicly,
      })
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1),
    db
      .select()
      .from(productMedia)
      .where(
        options.includeNonReadyMedia
          ? inArray(productMedia.productId, productIds)
          : and(
              inArray(productMedia.productId, productIds),
              eq(productMedia.uploadStatus, "ready"),
            ),
      )
      .orderBy(asc(productMedia.displayOrder), asc(productMedia.createdAt)),
    db
      .select({
        productId: productCategories.productId,
        categoryId: categories.id,
        slug: categories.slug,
        name: categories.name,
        isVisible: categories.isVisible,
      })
      .from(productCategories)
      .innerJoin(categories, eq(productCategories.categoryId, categories.id))
      .where(inArray(productCategories.productId, productIds))
      .orderBy(asc(productCategories.sortOrder)),
    db
      .select({
        productId: collectionProducts.productId,
        collectionId: collections.id,
        slug: collections.slug,
        isPublished: collections.isPublished,
      })
      .from(collectionProducts)
      .innerJoin(collections, eq(collectionProducts.collectionId, collections.id))
      .where(inArray(collectionProducts.productId, productIds)),
    loadCategoriesWithCache(db, Boolean(options.includeUnpublishedMeta)),
    options.market
      ? db
          .select()
          .from(productMarketPrices)
          .where(
            and(
              inArray(productMarketPrices.productId, productIds),
              eq(productMarketPrices.countryCode, options.market.countryCode),
            ),
          )
      : Promise.resolve([]),
    db
      .select({
        productId: productReviews.productId,
        reviewCount: sql<number>`count(*)::int`,
        ratingAvg: sql<number>`round(avg(${productReviews.rating})::numeric, 1)::float`,
      })
      .from(productReviews)
      .where(
        and(
          inArray(productReviews.productId, productIds),
          eq(productReviews.status, "approved"),
        ),
      )
      .groupBy(productReviews.productId),
  ]);

  const ratingByProductId = new Map(
    ratingRows.map((rr) => [
      rr.productId,
      {
        reviewCount: Number(rr.reviewCount) || 0,
        ratingAvg:
          rr.ratingAvg !== null && Number.isFinite(Number(rr.ratingAvg))
            ? Number(rr.ratingAvg)
            : null,
      },
    ]),
  );

  const marketPriceByProductId = new Map(
    marketPriceRows.map((mp) => [mp.productId, mp]),
  );
  const activeMarket = options.market ?? null;
  const marketStdRate = activeMarket?.shippingRates.find(
    (r) => r.method === "standard" && r.isActive && (!r.regionCodes || r.regionCodes.length === 0),
  ) ?? activeMarket?.shippingRates.find((r) => r.method === "standard" && r.isActive);

  const catById = new Map(allCategories.map((c) => [c.id, c]));
  const balanceByVariantId = new Map(
    balanceRows.map((b) => [b.variantId, b]),
  );
  const globalLowStockThreshold = settingsRow[0]?.lowStockThreshold ?? 3;
  const revealLowStockPublicly =
    settingsRow[0]?.revealLowStockPublicly ?? false;

  // Fetch swatch siblings for any product defining swatchGroupKey
  const swatchKeys = Array.from(
    new Set(
      productRows
        .map((p) => p.swatchGroupKey)
        .filter((k): k is string => Boolean(k)),
    ),
  );
  const siblingsByGroup = new Map<string, ProductSwatchSiblingDto[]>();

  if (swatchKeys.length > 0) {
    const siblingProducts = await db
      .select({
        id: products.id,
        slug: products.slug,
        swatchGroupKey: products.swatchGroupKey,
      })
      .from(products)
      .where(
        and(
          inArray(products.swatchGroupKey, swatchKeys),
          eq(products.status, "active"),
          isNull(products.deletedAt),
        ),
      );

    if (siblingProducts.length > 0) {
      const siblingIds = siblingProducts.map((s) => s.id);
      const siblingVariants = await db
        .select({
          productId: productVariants.productId,
          colourName: productVariants.colourName,
          colourHex: productVariants.colourHex,
        })
        .from(productVariants)
        .where(
          and(
            inArray(productVariants.productId, siblingIds),
            isNull(productVariants.deletedAt),
          ),
        )
        .orderBy(asc(productVariants.displayOrder));

      const firstColorByProd = new Map<
        string,
        { colourName: string; colourHex: string | null }
      >();
      for (const sv of siblingVariants) {
        if (!firstColorByProd.has(sv.productId)) {
          firstColorByProd.set(sv.productId, {
            colourName: sv.colourName,
            colourHex: sv.colourHex,
          });
        }
      }

      for (const sib of siblingProducts) {
        if (!sib.swatchGroupKey) continue;
        const colInfo = firstColorByProd.get(sib.id);
        if (!colInfo) continue;
        const list = siblingsByGroup.get(sib.swatchGroupKey) ?? [];
        list.push({
          slug: sib.slug,
          colourName: colInfo.colourName,
          colourHex: colInfo.colourHex,
        });
        siblingsByGroup.set(sib.swatchGroupKey, list);
      }
    }
  }

  for (const product of productRows) {
    const mainCat = catById.get(product.mainCategoryId);
    const includeAllMeta = Boolean(options.includeUnpublishedMeta);
    const visibleMainCat =
      mainCat && (includeAllMeta || mainCat.isVisible) ? mainCat : undefined;
    const extras = extraCategoryRows.filter(
      (e) =>
        e.productId === product.id && (includeAllMeta || e.isVisible),
    );
    const catSlugs = Array.from(
      new Set([
        ...(visibleMainCat ? [visibleMainCat.slug] : []),
        ...extras.map((e) => e.slug),
      ]),
    );
    const catNames = Array.from(
      new Set([
        ...(visibleMainCat ? [visibleMainCat.name] : []),
        ...extras.map((e) => e.name),
      ]),
    );

    const colSlugs = collectionLinkRows
      .filter(
        (c) =>
          c.productId === product.id && (includeAllMeta || c.isPublished),
      )
      .map((c) => c.slug);

    const prodVariants = variantRows
      .filter((v) => v.productId === product.id)
      .map((v) => {
        const bal = balanceByVariantId.get(v.id);
        const availability = resolvePublicAvailability({
          productStatus: product.status,
          productDeletedAt: product.deletedAt,
          variantStatus: v.status,
          variantDeletedAt: v.deletedAt,
          isCustomTailoring: v.isCustomTailoring,
          onHandQty: bal?.onHandQty ?? 0,
          reservedQty: bal?.reservedQty ?? 0,
          verificationStatus: bal?.verificationStatus ?? "unverified",
          isTracked: bal?.isTracked ?? true,
          comingSoon: bal?.comingSoon ?? false,
          lowStockThreshold: bal?.lowStockThreshold ?? null,
          globalLowStockThreshold,
          revealLowStockPublicly,
        });
        return {
          id: v.id,
          productId: v.productId,
          sku: v.sku,
          size: v.size,
          colourName: v.colourName,
          colourHex: v.colourHex,
          fabric: v.fabric,
          style: v.style,
          priceOverridePaise: v.priceOverridePaise,
          variantImageId: v.variantImageId,
          isCustomTailoring: v.isCustomTailoring,
          status: v.status,
          displayOrder: v.displayOrder,
          availabilityStatus: availability.availabilityStatus,
          purchasable: availability.purchasable,
        };
      });

    let productAvailability: PublicAvailabilityStatus = "unavailable";
    if (prodVariants.some((v) => v.availabilityStatus === "in_stock")) {
      productAvailability = "in_stock";
    } else if (prodVariants.some((v) => v.availabilityStatus === "low_stock")) {
      productAvailability = "low_stock";
    } else if (prodVariants.some((v) => v.availabilityStatus === "coming_soon")) {
      productAvailability = "coming_soon";
    } else if (prodVariants.some((v) => v.availabilityStatus === "out_of_stock")) {
      productAvailability = "out_of_stock";
    }
    const productPurchasable = prodVariants.some((v) => v.purchasable);

    const prodMedia = mediaRows
      .filter((m) => m.productId === product.id)
      .map((m) => ({
        id: m.id,
        productId: m.productId,
        variantId: m.variantId,
        storageBucket: m.storageBucket,
        storagePath: m.storagePath,
        publicUrl: m.publicUrl,
        altText: m.altText,
        mediaKind: m.mediaKind,
        uploadStatus: m.uploadStatus,
        mimeType: m.mimeType,
        fileSizeBytes: m.fileSizeBytes,
        widthPx: m.widthPx,
        heightPx: m.heightPx,
        contentHash: m.contentHash,
        assetVersion: m.assetVersion,
        responsiveVariants: m.responsiveVariants ?? {},
        versionTag: m.versionTag,
        isPrimary: m.isPrimary,
        displayOrder: m.displayOrder,
      }));

    const swatches = product.swatchGroupKey
      ? (siblingsByGroup.get(product.swatchGroupKey) ?? [])
      : [];

    const marketPrice = marketPriceByProductId.get(product.id);
    let effectiveSelling = product.sellingPricePaise;
    let effectiveCompare = product.compareAtPricePaise;
    let effectiveTailoringSurcharge = product.customTailoringSurchargePaise;
    let shippingSurchargeMinor = 0;
    let availableInMarket = true;

    if (activeMarket) {
      if (activeMarket.isDefault) {
        if (marketPrice) {
          availableInMarket = marketPrice.isVisible;
          if (marketPrice.sellingPriceMinor !== null) {
            effectiveSelling = marketPrice.sellingPriceMinor;
          }
          if (marketPrice.compareAtPriceMinor !== null) {
            effectiveCompare = marketPrice.compareAtPriceMinor;
          }
          shippingSurchargeMinor = marketPrice.shippingSurchargeMinor ?? 0;
          if (marketPrice.customTailoringSurchargeMinor > 0) {
            effectiveTailoringSurcharge =
              marketPrice.customTailoringSurchargeMinor;
          }
        }
      } else {
        // Strict isolation: NEVER leak INR prices into non-default markets!
        if (
          !marketPrice ||
          !marketPrice.isVisible ||
          marketPrice.sellingPriceMinor === null
        ) {
          availableInMarket = false;
          effectiveSelling = 0;
          effectiveCompare = null;
          effectiveTailoringSurcharge =
            marketPrice?.customTailoringSurchargeMinor ?? 0;
          shippingSurchargeMinor = marketPrice?.shippingSurchargeMinor ?? 0;
        } else {
          availableInMarket = true;
          effectiveSelling = marketPrice.sellingPriceMinor;
          effectiveCompare = marketPrice.compareAtPriceMinor;
          effectiveTailoringSurcharge =
            marketPrice.customTailoringSurchargeMinor ?? 0;
          shippingSurchargeMinor = marketPrice.shippingSurchargeMinor ?? 0;
        }
      }
    }

    const sanitizedVariants =
      activeMarket && !activeMarket.isDefault
        ? prodVariants.map((v) => ({
            ...v,
            priceOverridePaise: null, // Never leak INR variant overrides into foreign currencies!
            purchasable: availableInMarket ? v.purchasable : false,
          }))
        : prodVariants;

    // Explicit allowlist projection: costPricePaise & legacyWooId strictly excluded!
    result.set(product.id, {
      id: product.id,
      slug: product.slug,
      skuBase: product.skuBase,
      name: product.name,
      subtitle: product.subtitle,
      shortDescription: product.shortDescription,
      description: product.description,
      brand: product.brand,
      productType: product.productType,
      mainCategoryId: product.mainCategoryId,
      mainCategorySlug: mainCat?.slug ?? "",
      mainCategoryName: mainCat?.name ?? "",
      subcategoryId: product.subcategoryId,
      categorySlugs: catSlugs,
      categoryNames: catNames,
      collectionSlugs: colSlugs,
      sellingPricePaise: effectiveSelling,
      compareAtPricePaise: effectiveCompare,
      marketCode: activeMarket?.countryCode ?? "IN",
      currencyCode: activeMarket?.currencyCode ?? "INR",
      currencyMinorUnit: activeMarket?.currencyMinorUnit ?? 2,
      locale: activeMarket?.locale ?? "en-IN",
      shippingSurchargeMinor,
      availableInMarket,
      standardShippingFeeMinor: marketStdRate?.feeMinor ?? null,
      freeShippingThresholdMinor:
        marketStdRate?.freeShippingThresholdMinor ?? null,
      dutiesMode: activeMarket?.dutiesMode,
      dutiesNoticeText: activeMarket?.dutiesNoticeText ?? null,
      fabric: product.fabric,
      craftsmanshipNotes: product.craftsmanshipNotes,
      blouseNote: product.blouseNote,
      stylingTip: product.stylingTip,
      componentsCount: product.componentsCount,
      careInstructions: product.careInstructions,
      isCustomTailoringEnabled: product.isCustomTailoringEnabled,
      customTailoringSurchargePaise: effectiveTailoringSurcharge,
      customTailoringLeadDays: product.customTailoringLeadDays,
      isFeatured: product.isFeatured,
      isBestseller: product.isBestseller,
      isNewArrival: product.isNewArrival,
      hasLookbookReel: product.hasLookbookReel,
      swatchGroupKey: product.swatchGroupKey,
      swatches,
      tags: product.tags ?? [],
      seoTitle: product.seoTitle,
      seoDescription: product.seoDescription,
      socialImageUrl: product.socialImageUrl,
      variants: sanitizedVariants,
      media: prodMedia,
      availabilityStatus: availableInMarket
        ? productAvailability
        : "unavailable",
      purchasable: availableInMarket ? productPurchasable : false,
      ratingAvg: ratingByProductId.get(product.id)?.ratingAvg ?? null,
      reviewCount: ratingByProductId.get(product.id)?.reviewCount ?? 0,
    });
  }

  return result;
}

export async function hydrateAdminProducts(
  db: DrizzleDb,
  actor: AuthenticatedActorDto,
  productRows: Array<typeof products.$inferSelect>,
): Promise<ProductAdminDto[]> {
  if (productRows.length === 0) return [];

  const publicMap = await hydrateProducts(db, productRows, {
    includeNonReadyMedia: true,
    includeUnpublishedMeta: true,
  });

  const productIds = productRows.map((p) => p.id);
  const [extraCatRows, colLinkRows] = await Promise.all([
    db
      .select()
      .from(productCategories)
      .where(inArray(productCategories.productId, productIds)),
    db
      .select()
      .from(collectionProducts)
      .where(inArray(collectionProducts.productId, productIds)),
  ]);

  const canSeeCostPrice =
    actor.permissions.includes("products:edit") ||
    actor.permissions.includes("analytics:export");

  return productRows.map((product) => {
    const base = publicMap.get(product.id)!;
    const dto: ProductAdminDto = {
      ...base,
      taxClassId: product.taxClassId,
      status: product.status,
      returnEligible: product.returnEligible,
      codEligible: product.codEligible,
      additionalCategoryIds: extraCatRows
        .filter(
          (r) =>
            r.productId === product.id &&
            r.categoryId !== product.mainCategoryId,
        )
        .map((r) => r.categoryId),
      collectionIds: colLinkRows
        .filter((c) => c.productId === product.id)
        .map((c) => c.collectionId),
      weightGrams: product.weightGrams,
      lengthCm: product.lengthCm,
      widthCm: product.widthCm,
      heightCm: product.heightCm,
      legacyWooId: product.legacyWooId,
      legacySlug: product.legacySlug,
      deletedAt: product.deletedAt ? product.deletedAt.toISOString() : null,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
      ...(canSeeCostPrice ? { costPricePaise: product.costPricePaise } : {}),
    };
    return dto;
  });
}

export async function recordSlugChangeRedirect(
  db: DrizzleDb,
  params: {
    oldSlug: string;
    newSlug: string;
    entityType: "product" | "category" | "collection";
    entityId: string;
    productId?: string;
  },
): Promise<void> {
  if (params.oldSlug === params.newSlug) return;
  const prefix =
    params.entityType === "product" ? "/products/" : "/collections/";
  const legacyPath = `${prefix}${params.oldSlug}`;
  const targetPath = `${prefix}${params.newSlug}`;

  const { legacyUrlRedirects } = await import("../../database/schema");
  // Remove any reverse redirect (targetPath -> legacyPath) to prevent A -> B -> A 301 loops
  await db
    .delete(legacyUrlRedirects)
    .where(
      and(
        eq(legacyUrlRedirects.legacyPath, targetPath),
        eq(legacyUrlRedirects.entityType, params.entityType),
      ),
    );

  // Never let a category redirect overwrite a collection redirect on shared /collections/* prefix (or vice versa)
  const [existingRedirect] = await db
    .select({
      id: legacyUrlRedirects.id,
      entityType: legacyUrlRedirects.entityType,
    })
    .from(legacyUrlRedirects)
    .where(eq(legacyUrlRedirects.legacyPath, legacyPath))
    .limit(1);

  if (existingRedirect && existingRedirect.entityType !== params.entityType) {
    return;
  }

  await db
    .insert(legacyUrlRedirects)
    .values({
      legacyPath,
      targetPath,
      entityType: params.entityType,
      entityId: params.entityId,
      productId: params.productId ?? null,
      statusCode: 301,
    })
    .onConflictDoUpdate({
      target: legacyUrlRedirects.legacyPath,
      set: {
        targetPath,
        entityType: params.entityType,
        entityId: params.entityId,
        productId: params.productId ?? null,
      },
    });
  // Update any pre-existing chained redirects pointing to the old slug directly to the new target
  await db
    .update(legacyUrlRedirects)
    .set({ targetPath })
    .where(
      and(
        eq(legacyUrlRedirects.targetPath, legacyPath),
        eq(legacyUrlRedirects.entityType, params.entityType),
        ne(legacyUrlRedirects.legacyPath, targetPath),
      ),
    );
}

