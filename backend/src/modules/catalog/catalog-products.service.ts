import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  ApiPaginatedEnvelope,
  AuthenticatedActorDto,
  BulkProductStatusInput,
  CreateProductInput,
  CreateStockAlertInput,
  ProductAdminDto,
  ProductListQueryInput,
  ProductPublicDto,
  ProductStatus,
  PublicDeliveryPolicyDto,
  StockAlertResponseDto,
  UpdateProductInput,
} from "@thol/contracts";
import { randomBytes } from "node:crypto";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { HotCacheService } from "../../common/cache/hot-cache.service";
import { escapeLikePattern } from "../../common/utils/sql.util";
import { DatabaseService } from "../../database/database.service";
import {
  backInStockAlerts,
  categories,
  collectionProducts,
  collections,
  inventoryBalances,
  legacyUrlRedirects,
  markets,
  productCategories,
  productMarketPrices,
  products,
  productVariants,
  returnRequests,
  stockReservations,
  storeSettings,
} from "../../database/schema";
import { AuditService } from "../audit/audit.service";
import {
  MarketsService,
  type ResolvedMarketContext,
} from "../markets/markets.service";
import {
  hydrateAdminProducts,
  hydrateProducts,
  recordSlugChangeRedirect,
} from "./catalog-mapper";

@Injectable()
export class CatalogProductsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly auditService: AuditService,
    private readonly marketsService: MarketsService,
    private readonly hotCache: HotCacheService,
  ) {}

  private async invalidateCatalogCaches(): Promise<void> {
    await Promise.all([
      this.hotCache.invalidatePrefix("catalog:list:"),
      this.hotCache.invalidatePrefix("catalog:pdp:"),
      this.hotCache.invalidatePrefix("catalog:col"),
      this.hotCache.invalidatePrefix("catalog:cat"),
    ]);
  }

  private async queryFilteredProductIds(
    query: ProductListQueryInput,
    options: { publicOnly: boolean },
  ): Promise<string[] | null> {
    let constrainedIds: Set<string> | null = null;

    const intersect = (nextIds: string[]) => {
      const nextSet = new Set(nextIds);
      if (constrainedIds === null) {
        constrainedIds = nextSet;
      } else {
        constrainedIds = new Set(
          [...constrainedIds].filter((id) => nextSet.has(id)),
        );
      }
    };

    const requestedCategorySlugs = Array.from(
      new Set([
        ...(query.category ? [query.category] : []),
        ...(query.categories ?? []),
      ]),
    );

    if (requestedCategorySlugs.length > 0) {
      const allCats = await this.dbService.db
        .select({
          id: categories.id,
          slug: categories.slug,
          parentId: categories.parentId,
          isVisible: categories.isVisible,
        })
        .from(categories);

      const targetCats = allCats.filter(
        (c) =>
          requestedCategorySlugs.includes(c.slug) &&
          (!options.publicOnly || c.isVisible),
      );
      if (targetCats.length === 0) return [];

      // Collect target categories + visible descendants
      const validCatIds = new Set<string>(targetCats.map((c) => c.id));
      let added = true;
      while (added) {
        added = false;
        for (const cat of allCats) {
          if (
            cat.parentId &&
            validCatIds.has(cat.parentId) &&
            !validCatIds.has(cat.id) &&
            (!options.publicOnly || cat.isVisible)
          ) {
            validCatIds.add(cat.id);
            added = true;
          }
        }
      }

      const catArray = [...validCatIds];
      const [mainMatched, joinMatched] = await Promise.all([
        this.dbService.db
          .select({ id: products.id })
          .from(products)
          .where(inArray(products.mainCategoryId, catArray)),
        this.dbService.db
          .select({ productId: productCategories.productId })
          .from(productCategories)
          .where(inArray(productCategories.categoryId, catArray)),
      ]);

      intersect([
        ...mainMatched.map((r) => r.id),
        ...joinMatched.map((r) => r.productId),
      ]);
    }

    if (query.collection) {
      const [col] = await this.dbService.db
        .select()
        .from(collections)
        .where(
          options.publicOnly
            ? and(
                eq(collections.slug, query.collection),
                eq(collections.isPublished, true),
              )
            : eq(collections.slug, query.collection),
        )
        .limit(1);

      if (!col) return [];

      const colLinks = await this.dbService.db
        .select({ productId: collectionProducts.productId })
        .from(collectionProducts)
        .where(eq(collectionProducts.collectionId, col.id));

      intersect(colLinks.map((l) => l.productId));
    }

    const requestedSizes = Array.from(
      new Set([
        ...(query.size ? [query.size] : []),
        ...(query.sizes ?? []),
      ]),
    );
    const requestedColors = Array.from(
      new Set([
        ...(query.color?.trim() ? [query.color.trim()] : []),
        ...(query.colors ?? []).map((c) => c.trim()).filter(Boolean),
      ]),
    );
    const requestedFabrics = Array.from(
      new Set([
        ...(query.fabric?.trim() ? [query.fabric.trim()] : []),
        ...(query.fabrics ?? []).map((f) => f.trim()).filter(Boolean),
      ]),
    );

    if (
      requestedSizes.length > 0 ||
      requestedColors.length > 0 ||
      requestedFabrics.length > 0 ||
      query.inStockOnly
    ) {
      const varConditions = [
        isNull(productVariants.deletedAt),
        ne(productVariants.status, "discontinued"),
      ];
      if (requestedSizes.length > 0) {
        varConditions.push(inArray(productVariants.size, requestedSizes));
      }
      if (requestedColors.length === 1) {
        const pattern = `%${escapeLikePattern(requestedColors[0]!)}%`;
        varConditions.push(
          sql`${productVariants.colourName} ILIKE ${pattern} ESCAPE '\\'`,
        );
      } else if (requestedColors.length > 1) {
        varConditions.push(
          or(
            ...requestedColors.map((c) => {
              const pattern = `%${escapeLikePattern(c)}%`;
              return sql`${productVariants.colourName} ILIKE ${pattern} ESCAPE '\\'`;
            }),
          )!,
        );
      }
      if (requestedFabrics.length === 1) {
        const pattern = `%${escapeLikePattern(requestedFabrics[0]!)}%`;
        varConditions.push(
          or(
            sql`${productVariants.fabric} ILIKE ${pattern} ESCAPE '\\'`,
            sql`${products.fabric} ILIKE ${pattern} ESCAPE '\\'`,
          )!,
        );
      } else if (requestedFabrics.length > 1) {
        varConditions.push(
          or(
            ...requestedFabrics.flatMap((f) => {
              const pattern = `%${escapeLikePattern(f)}%`;
              return [
                sql`${productVariants.fabric} ILIKE ${pattern} ESCAPE '\\'`,
                sql`${products.fabric} ILIKE ${pattern} ESCAPE '\\'`,
              ];
            }),
          )!,
        );
      }

      const matchingVarRows = query.inStockOnly
        ? requestedFabrics.length > 0
          ? await this.dbService.db
              .selectDistinct({ productId: productVariants.productId })
              .from(productVariants)
              .innerJoin(
                products,
                and(
                  eq(productVariants.productId, products.id),
                  isNull(products.deletedAt),
                ),
              )
              .innerJoin(
                inventoryBalances,
                eq(inventoryBalances.variantId, productVariants.id),
              )
              .where(
                and(
                  ...varConditions,
                  eq(productVariants.status, "active"),
                  eq(inventoryBalances.verificationStatus, "verified"),
                  eq(inventoryBalances.comingSoon, false),
                  or(
                    and(
                      eq(inventoryBalances.isTracked, false),
                      eq(productVariants.isCustomTailoring, true),
                    ),
                    sql`${inventoryBalances.availableQty} > 0`,
                  ),
                ),
              )
          : await this.dbService.db
              .selectDistinct({ productId: productVariants.productId })
              .from(productVariants)
              .innerJoin(
                inventoryBalances,
                eq(inventoryBalances.variantId, productVariants.id),
              )
              .where(
                and(
                  ...varConditions,
                  eq(productVariants.status, "active"),
                  eq(inventoryBalances.verificationStatus, "verified"),
                  eq(inventoryBalances.comingSoon, false),
                  or(
                    and(
                      eq(inventoryBalances.isTracked, false),
                      eq(productVariants.isCustomTailoring, true),
                    ),
                    sql`${inventoryBalances.availableQty} > 0`,
                  ),
                ),
              )
        : requestedFabrics.length > 0
          ? await this.dbService.db
              .selectDistinct({ productId: productVariants.productId })
              .from(productVariants)
              .innerJoin(
                products,
                and(
                  eq(productVariants.productId, products.id),
                  isNull(products.deletedAt),
                ),
              )
              .where(and(...varConditions))
          : await this.dbService.db
              .selectDistinct({ productId: productVariants.productId })
              .from(productVariants)
              .where(and(...varConditions));

      const matchingVarProductIds = matchingVarRows.map((v) => v.productId);

      // For fabric filter alone, also match product-level fabric attribute in SQL (covers products with zero variants)
      if (
        requestedFabrics.length > 0 &&
        requestedSizes.length === 0 &&
        requestedColors.length === 0 &&
        !query.inStockOnly
      ) {
        const prodMatched = await this.dbService.db
          .select({ id: products.id })
          .from(products)
          .where(
            and(
              isNull(products.deletedAt),
              requestedFabrics.length === 1
                ? sql`${products.fabric} ILIKE ${`%${escapeLikePattern(requestedFabrics[0]!)}%`} ESCAPE '\\'`
                : or(
                    ...requestedFabrics.map(
                      (f) =>
                        sql`${products.fabric} ILIKE ${`%${escapeLikePattern(f)}%`} ESCAPE '\\'`,
                    ),
                  )!,
            ),
          );
        intersect([
          ...matchingVarProductIds,
          ...prodMatched.map((p) => p.id),
        ]);
      } else {
        intersect(matchingVarProductIds);
      }
    }

    return constrainedIds ? [...constrainedIds] : null;
  }

  private async fetchMatchingProducts(
    query: ProductListQueryInput,
    options: { publicOnly: boolean; market?: ResolvedMarketContext | null },
  ): Promise<{
    rows: Array<typeof products.$inferSelect>;
    total: number;
    totalPages: number;
  }> {
    const idConstraint = await this.queryFilteredProductIds(query, options);
    if (idConstraint !== null && idConstraint.length === 0) {
      return { rows: [], total: 0, totalPages: 1 };
    }

    const activeMarket = options.publicOnly ? options.market ?? null : null;
    const isForeignMarket = Boolean(activeMarket && !activeMarket.isDefault);

    const conditions = [isNull(products.deletedAt)];

    if (options.publicOnly) {
      conditions.push(eq(products.status, "active"));
    } else if (query.status) {
      conditions.push(eq(products.status, query.status));
    }

    if (idConstraint !== null) {
      conditions.push(inArray(products.id, idConstraint));
    }
    if (isForeignMarket && activeMarket) {
      conditions.push(
        eq(productMarketPrices.countryCode, activeMarket.countryCode),
        eq(productMarketPrices.isVisible, true),
        sql`${productMarketPrices.sellingPriceMinor} IS NOT NULL`,
      );
      if (query.minPricePaise !== undefined) {
        conditions.push(
          gte(productMarketPrices.sellingPriceMinor, query.minPricePaise),
        );
      }
      if (query.maxPricePaise !== undefined) {
        conditions.push(
          lte(productMarketPrices.sellingPriceMinor, query.maxPricePaise),
        );
      }
    } else {
      if (query.minPricePaise !== undefined) {
        conditions.push(gte(products.sellingPricePaise, query.minPricePaise));
      }
      if (query.maxPricePaise !== undefined) {
        conditions.push(lte(products.sellingPricePaise, query.maxPricePaise));
      }
    }
    if (query.isFeatured !== undefined) {
      conditions.push(eq(products.isFeatured, query.isFeatured));
    }
    if (query.isNewArrival !== undefined) {
      conditions.push(eq(products.isNewArrival, query.isNewArrival));
    }

    const priceCol = isForeignMarket
      ? productMarketPrices.sellingPriceMinor
      : products.sellingPricePaise;

    const orderClauses = (() => {
      switch (query.sort) {
        case "price_asc":
          return [asc(priceCol), asc(products.name)];
        case "price_desc":
          return [desc(priceCol), asc(products.name)];
        case "name_asc":
          return [asc(products.name)];
        case "newest":
          return [desc(products.isNewArrival), desc(products.createdAt)];
        case "updated":
          return [desc(products.updatedAt)];
        case "featured":
        default:
          return [
            desc(products.isFeatured),
            desc(products.isNewArrival),
            desc(products.updatedAt),
          ];
      }
    })();

    const searchNeedle = query.q?.trim().toLowerCase();
    const tokens = searchNeedle
      ? searchNeedle.split(/\s+/).filter(Boolean).slice(0, 8)
      : [];

    for (const tok of tokens) {
      const pattern = `%${escapeLikePattern(tok)}%`;
      conditions.push(
        or(
          sql`${products.name} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${products.skuBase} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${products.fabric} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${products.craftsmanshipNotes} ILIKE ${pattern} ESCAPE '\\'`,
          sql`${products.shortDescription} ILIKE ${pattern} ESCAPE '\\'`,
          sql`COALESCE(${products.tags}::text, '') ILIKE ${pattern} ESCAPE '\\'`,
        )!,
      );
    }

    const whereClause = and(...conditions);
    const offset = (query.page - 1) * query.limit;

    const escapedNeedlePattern = searchNeedle
      ? `%${escapeLikePattern(searchNeedle)}%`
      : "";
    const finalOrderClauses =
      searchNeedle && query.sort === "featured"
        ? [
            sql`CASE WHEN lower(${products.skuBase}) = ${searchNeedle} THEN 100 WHEN lower(${products.skuBase}) LIKE ${escapedNeedlePattern} ESCAPE '\\' THEN 60 WHEN lower(${products.name}) LIKE ${escapedNeedlePattern} ESCAPE '\\' THEN 50 ELSE 0 END DESC`,
            ...orderClauses,
          ]
        : orderClauses;

    const [countRows, paged] = isForeignMarket
      ? await Promise.all([
          this.dbService.db
            .select({ total: count() })
            .from(products)
            .innerJoin(
              productMarketPrices,
              eq(productMarketPrices.productId, products.id),
            )
            .where(whereClause),
          this.dbService.db
            .select({ product: products })
            .from(products)
            .innerJoin(
              productMarketPrices,
              eq(productMarketPrices.productId, products.id),
            )
            .where(whereClause)
            .orderBy(...finalOrderClauses)
            .limit(query.limit)
            .offset(offset)
            .then((rows) => rows.map((r) => r.product)),
        ])
      : await Promise.all([
          this.dbService.db
            .select({ total: count() })
            .from(products)
            .where(whereClause),
          this.dbService.db
            .select()
            .from(products)
            .where(whereClause)
            .orderBy(...finalOrderClauses)
            .limit(query.limit)
            .offset(offset),
        ]);

    const total = Number(countRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / query.limit));

    return { rows: paged, total, totalPages };
  }

  async listStoreProducts(
    query: ProductListQueryInput,
  ): Promise<{
    items: ProductPublicDto[];
    meta: ApiPaginatedEnvelope<ProductPublicDto>["meta"];
  }> {
    const market = await this.marketsService.resolveActiveMarket(query.country);
    const { rows, total, totalPages } = await this.fetchMatchingProducts(
      query,
      { publicOnly: true, market },
    );
    const hydrated = await hydrateProducts(this.dbService.db, rows, {
      market,
    });
    return {
      items: rows.map((r) => hydrated.get(r.id)!),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async getPublicDeliveryPolicy(): Promise<PublicDeliveryPolicyDto> {
    const [settings] = await this.dbService.db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.singletonKey, "default"))
      .limit(1);

    if (!settings) {
      return {
        currencyCode: "INR",
        shippingPolicyConfigured: false,
        shippingFeePaise: null,
        freeShippingThresholdPaise: null,
        expeditedShippingFeePaise: null,
        regionalStatesCovered: [],
        codEnabled: false,
        codMaxOrderPaise: null,
        codFeePaise: null,
        returnPolicyConfigured: false,
        defaultReturnWindowDays: null,
        exchangeEnabled: false,
        customTailoringReturnEligible: null,
        customTailoringCodEligible: null,
      };
    }

    const regionalRules = Array.isArray(settings.regionalShippingRules)
      ? (settings.regionalShippingRules as Array<{ states?: string[] }>)
      : [];
    const regionalStatesCovered = Array.from(
      new Set(
        regionalRules.flatMap((r) => (Array.isArray(r.states) ? r.states : [])),
      ),
    );

    return {
      currencyCode: "INR",
      shippingPolicyConfigured: settings.shippingPolicyConfigured,
      shippingFeePaise: settings.shippingFeePaise,
      freeShippingThresholdPaise: settings.freeShippingThresholdPaise,
      expeditedShippingFeePaise: settings.expeditedShippingFeePaise,
      regionalStatesCovered,
      codEnabled: settings.codEnabled,
      codMaxOrderPaise: settings.codMaxOrderPaise,
      codFeePaise: settings.codFeePaise,
      returnPolicyConfigured: settings.returnPolicyConfigured,
      defaultReturnWindowDays: settings.defaultReturnWindowDays,
      exchangeEnabled: settings.exchangeEnabled,
      customTailoringReturnEligible: settings.customTailoringReturnEligible,
      customTailoringCodEligible: settings.customTailoringCodEligible,
    };
  }

  async subscribeBackInStockAlert(
    input: CreateStockAlertInput,
  ): Promise<StockAlertResponseDto> {
    const [variant] = await this.dbService.db
      .select({
        id: productVariants.id,
        productId: productVariants.productId,
      })
      .from(productVariants)
      .innerJoin(products, eq(productVariants.productId, products.id))
      .where(
        and(
          eq(productVariants.id, input.variantId),
          eq(productVariants.productId, input.productId),
          ne(productVariants.status, "discontinued"),
          isNull(productVariants.deletedAt),
          eq(products.status, "active"),
          isNull(products.deletedAt),
        ),
      )
      .limit(1);

    if (!variant) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product variant not found",
      });
    }

    const normalizedEmail = input.email.trim().toLowerCase();
    const [existing] = await this.dbService.db
      .select()
      .from(backInStockAlerts)
      .where(
        and(
          eq(backInStockAlerts.variantId, variant.id),
          eq(backInStockAlerts.email, normalizedEmail),
        ),
      )
      .limit(1);

    if (existing && existing.status === "active") {
      return {
        id: existing.id,
        productId: existing.productId,
        variantId: existing.variantId,
        email: existing.email,
        status: "active",
        alreadySubscribed: true,
        message:
          "You are already on the restock alert list for this size & colour.",
      };
    }

    const [saved] = await this.dbService.db
      .insert(backInStockAlerts)
      .values({
        productId: variant.productId,
        variantId: variant.id,
        email: normalizedEmail,
        status: "active",
      })
      .onConflictDoUpdate({
        target: [backInStockAlerts.variantId, backInStockAlerts.email],
        set: {
          status: "active",
          notifiedAt: null,
          updatedAt: new Date(),
        },
      })
      .returning();

    return {
      id: saved!.id,
      productId: saved!.productId,
      variantId: saved!.variantId,
      email: saved!.email,
      status: saved!.status as StockAlertResponseDto["status"],
      alreadySubscribed: false,
      message:
        "Restock alert saved. We will email you once this piece is verified back in stock.",
    };
  }

  async getStoreProductBySlug(
    slug: string,
    country?: string,
  ): Promise<{
    product: ProductPublicDto;
    relatedProducts: ProductPublicDto[];
  }> {
    const market = await this.marketsService.resolveActiveMarket(country);
    const [productRow] = await this.dbService.db
      .select()
      .from(products)
      .where(
        and(
          eq(products.slug, slug),
          eq(products.status, "active"),
          isNull(products.deletedAt),
        ),
      )
      .limit(1);

    if (!productRow) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    const relatedRows = await this.dbService.db
      .select()
      .from(products)
      .where(
        and(
          eq(products.mainCategoryId, productRow.mainCategoryId),
          eq(products.status, "active"),
          isNull(products.deletedAt),
          ne(products.id, productRow.id),
        ),
      )
      .orderBy(desc(products.isFeatured), desc(products.updatedAt))
      .limit(market.isDefault ? 4 : 12);

    const hydrated = await hydrateProducts(
      this.dbService.db,
      [productRow, ...relatedRows],
      { market },
    );

    const visibleRelated = relatedRows
      .map((r) => hydrated.get(r.id)!)
      .filter((dto) => dto.availableInMarket !== false)
      .slice(0, 4);

    return {
      product: hydrated.get(productRow.id)!,
      relatedProducts: visibleRelated,
    };
  }

  async listAdminProducts(
    actor: AuthenticatedActorDto,
    query: ProductListQueryInput,
  ): Promise<{
    items: ProductAdminDto[];
    meta: ApiPaginatedEnvelope<ProductAdminDto>["meta"];
  }> {
    const { rows, total, totalPages } = await this.fetchMatchingProducts(
      query,
      { publicOnly: false },
    );
    const items = await hydrateAdminProducts(this.dbService.db, actor, rows);
    return {
      items,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async getAdminProductById(
    actor: AuthenticatedActorDto,
    id: string,
  ): Promise<ProductAdminDto> {
    const [productRow] = await this.dbService.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .limit(1);

    if (!productRow) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    const [dto] = await hydrateAdminProducts(this.dbService.db, actor, [
      productRow,
    ]);
    return dto!;
  }

  async createProduct(
    actor: AuthenticatedActorDto,
    input: CreateProductInput,
    requestId?: string,
  ): Promise<ProductAdminDto> {
    if (
      input.status === "active" &&
      !actor.permissions.includes("products:publish")
    ) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Creating an immediately active product requires products:publish",
      });
    }

    const createdId = await this.dbService.withTransaction(async (tx) => {
      const {
        additionalCategoryIds,
        collectionIds,
        variants,
        ...productValues
      } = input;

      const [created] = await tx
        .insert(products)
        .values({
          ...productValues,
          tags: input.tags ?? [],
        })
        .returning();

      const nonDefaultActiveMarkets = await tx
        .select({ countryCode: markets.countryCode })
        .from(markets)
        .where(and(eq(markets.isActive, true), eq(markets.isDefault, false)));

      if (nonDefaultActiveMarkets.length > 0) {
        await tx
          .insert(productMarketPrices)
          .values(
            nonDefaultActiveMarkets.map((m) => ({
              productId: created!.id,
              countryCode: m.countryCode,
              isVisible: false,
              sellingPriceMinor: null,
            })),
          )
          .onConflictDoNothing();
      }

      const extraCats = Array.from(new Set(additionalCategoryIds ?? [])).filter(
        (cid) => cid !== created!.mainCategoryId,
      );
      if (extraCats.length > 0) {
        await tx.insert(productCategories).values(
          extraCats.map((categoryId, idx) => ({
            productId: created!.id,
            categoryId,
            sortOrder: idx,
          })),
        );
      }

      const uniqueCollections = Array.from(new Set(collectionIds ?? []));
      if (uniqueCollections.length > 0) {
        await tx.insert(collectionProducts).values(
          uniqueCollections.map((collectionId, idx) => ({
            collectionId,
            productId: created!.id,
            sortOrder: idx,
          })),
        );
      }

      if (variants && variants.length > 0) {
        const createdVariants = await tx
          .insert(productVariants)
          .values(
            variants.map((v, idx) => ({
              ...v,
              productId: created!.id,
              displayOrder: v.displayOrder ?? idx,
            })),
          )
          .returning();

        if (createdVariants.length > 0) {
          await tx
            .insert(inventoryBalances)
            .values(
              createdVariants.map((cv) => ({
                variantId: cv.id,
                productId: created!.id,
                onHandQty: 0,
                reservedQty: 0,
                verificationStatus: "unverified" as const,
              })),
            )
            .onConflictDoNothing();
        }
      }

      const cleanLegacy = input.legacySlug?.trim().replace(/^\/+/, "");
      if (cleanLegacy && cleanLegacy !== input.slug) {
        await tx
          .insert(legacyUrlRedirects)
          .values({
            legacyPath: `/product/${cleanLegacy}`,
            targetPath: `/products/${created!.slug}`,
            entityType: "product",
            entityId: created!.id,
            productId: created!.id,
            statusCode: 301,
          })
          .onConflictDoNothing();
      }

      await this.auditService.record(
        {
          actor,
          action: "product.created",
          entityType: "product",
          entityId: created!.id,
          summary: `Created product '${created!.name}' (${created!.skuBase}) as ${created!.status}`,
          changesJson: { slug: created!.slug, status: created!.status },
          requestId,
        },
        tx,
      );

      return created!.id;
    });

    await this.invalidateCatalogCaches();
    return this.getAdminProductById(actor, createdId);
  }

  async updateProduct(
    actor: AuthenticatedActorDto,
    id: string,
    input: UpdateProductInput,
    requestId?: string,
  ): Promise<ProductAdminDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    if (
      input.status &&
      input.status !== existing.status &&
      !actor.permissions.includes("products:publish")
    ) {
      throw new ForbiddenException({
        code: "FORBIDDEN",
        message: "Changing product publication status requires products:publish",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      const { additionalCategoryIds, collectionIds, ...productValues } = input;

      if (Object.keys(productValues).length > 0) {
        await tx
          .update(products)
          .set({
            ...productValues,
            updatedAt: new Date(),
          })
          .where(eq(products.id, id));
      }

      if (additionalCategoryIds !== undefined) {
        const nextMainCat = input.mainCategoryId ?? existing.mainCategoryId;
        await tx
          .delete(productCategories)
          .where(eq(productCategories.productId, id));

        const cleanExtras = Array.from(new Set(additionalCategoryIds)).filter(
          (cid) => cid !== nextMainCat,
        );
        if (cleanExtras.length > 0) {
          await tx.insert(productCategories).values(
            cleanExtras.map((categoryId, idx) => ({
              productId: id,
              categoryId,
              sortOrder: idx,
            })),
          );
        }
      }

      if (collectionIds !== undefined) {
        await tx
          .delete(collectionProducts)
          .where(eq(collectionProducts.productId, id));

        const cleanCols = Array.from(new Set(collectionIds));
        if (cleanCols.length > 0) {
          await tx.insert(collectionProducts).values(
            cleanCols.map((collectionId, idx) => ({
              collectionId,
              productId: id,
              sortOrder: idx,
            })),
          );
        }
      }

      if (input.slug && input.slug !== existing.slug) {
        await recordSlugChangeRedirect(tx, {
          oldSlug: existing.slug,
          newSlug: input.slug,
          entityType: "product",
          entityId: id,
          productId: id,
        });
      }

      await this.auditService.record(
        {
          actor,
          action: "product.updated",
          entityType: "product",
          entityId: id,
          summary: `Updated product '${input.name ?? existing.name}'`,
          changesJson: input as Record<string, unknown>,
          requestId,
        },
        tx,
      );
    });

    await this.invalidateCatalogCaches();
    return this.getAdminProductById(actor, id);
  }

  async setProductStatus(
    actor: AuthenticatedActorDto,
    id: string,
    status: ProductStatus,
    requestId?: string,
  ): Promise<ProductAdminDto> {
    const [existing] = await this.dbService.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      await tx
        .update(products)
        .set({ status, updatedAt: new Date() })
        .where(eq(products.id, id));

      await this.auditService.record(
        {
          actor,
          action: `product.${status}`,
          entityType: "product",
          entityId: id,
          summary: `Changed product '${existing.name}' status from '${existing.status}' to '${status}'`,
          changesJson: { previousStatus: existing.status, nextStatus: status },
          requestId,
        },
        tx,
      );
    });

    await this.invalidateCatalogCaches();
    return this.getAdminProductById(actor, id);
  }

  async bulkUpdateStatus(
    actor: AuthenticatedActorDto,
    input: BulkProductStatusInput,
    requestId?: string,
  ): Promise<{ updatedCount: number; status: ProductStatus }> {
    const uniqueIds = Array.from(new Set(input.ids));
    const updatedCount = await this.dbService.withTransaction(async (tx) => {
      const updatedRows = await tx
        .update(products)
        .set({ status: input.status, updatedAt: new Date() })
        .where(and(inArray(products.id, uniqueIds), isNull(products.deletedAt)))
        .returning({ id: products.id });

      await this.auditService.record(
        {
          actor,
          action: "product.bulk_status",
          entityType: "product",
          entityId: "batch",
          summary: `Bulk updated ${updatedRows.length} product(s) to '${input.status}'`,
          changesJson: { ids: updatedRows.map((r) => r.id), status: input.status },
          requestId,
        },
        tx,
      );

      return updatedRows.length;
    });

    await this.invalidateCatalogCaches();
    return { updatedCount, status: input.status };
  }

  async deleteOrArchiveProduct(
    actor: AuthenticatedActorDto,
    id: string,
    requestId?: string,
  ): Promise<{ archivedId: string }> {
    const [existing] = await this.dbService.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Product not found",
      });
    }

    await this.dbService.withTransaction(async (tx) => {
      const [locked] = await tx
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(and(eq(products.id, id), isNull(products.deletedAt)))
        .for("update")
        .limit(1);

      if (!locked) {
        throw new NotFoundException({
          code: "NOT_FOUND",
          message: "Product not found",
        });
      }

      const [activeReservation] = await tx
        .select({ id: stockReservations.id })
        .from(stockReservations)
        .where(
          and(
            eq(stockReservations.productId, id),
            eq(stockReservations.status, "active"),
            gt(stockReservations.expiresAt, sql`NOW()`),
          ),
        )
        .limit(1);

      if (activeReservation) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Cannot delete product '${existing.name}' while active stock reservations exist. Wait for holds to expire or release them first.`,
        });
      }

      const [openReturn] = await tx
        .select({ id: returnRequests.id })
        .from(returnRequests)
        .where(
          and(
            eq(returnRequests.productId, id),
            notInArray(returnRequests.stage, [
              "closed",
              "rejected",
              "inspection_rejected",
            ]),
          ),
        )
        .limit(1);

      if (openReturn) {
        throw new ConflictException({
          code: "CONFLICT",
          message: `Cannot delete product '${existing.name}' while open return or exchange requests exist. Resolve or close them first.`,
        });
      }

      await tx
        .update(products)
        .set({
          status: "archived",
          deletedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(products.id, id));

      await this.auditService.record(
        {
          actor,
          action: "product.deleted",
          entityType: "product",
          entityId: id,
          summary: `Soft-archived and deleted product '${existing.name}' (${existing.skuBase})`,
          requestId,
        },
        tx,
      );
    });

    await this.invalidateCatalogCaches();
    return { archivedId: id };
  }

  async duplicateProduct(
    actor: AuthenticatedActorDto,
    id: string,
    requestId?: string,
  ): Promise<ProductAdminDto> {
    const [source] = await this.dbService.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), isNull(products.deletedAt)))
      .limit(1);

    if (!source) {
      throw new NotFoundException({
        code: "NOT_FOUND",
        message: "Source product not found",
      });
    }

    const suffix = randomBytes(3).toString("hex");
    const slugSuffix = `-copy-${suffix}`;
    const skuSuffix = `-COPY-${suffix.toUpperCase()}`;
    const clonedSlug = `${source.slug.slice(0, Math.max(1, 160 - slugSuffix.length))}${slugSuffix}`;
    const clonedSkuBase = `${source.skuBase.slice(0, Math.max(1, 80 - skuSuffix.length))}${skuSuffix}`;

    const newProductId = await this.dbService.withTransaction(async (tx) => {
      const [clone] = await tx
        .insert(products)
        .values({
          slug: clonedSlug,
          skuBase: clonedSkuBase,
          name: `${source.name} (Copy)`,
          subtitle: source.subtitle,
          shortDescription: source.shortDescription,
          description: source.description,
          brand: source.brand,
          productType: source.productType,
          mainCategoryId: source.mainCategoryId,
          subcategoryId: source.subcategoryId,
          taxClassId: source.taxClassId,
          status: "draft",
          sellingPricePaise: source.sellingPricePaise,
          compareAtPricePaise: source.compareAtPricePaise,
          costPricePaise: source.costPricePaise,
          fabric: source.fabric,
          craftsmanshipNotes: source.craftsmanshipNotes,
          blouseNote: source.blouseNote,
          stylingTip: source.stylingTip,
          componentsCount: source.componentsCount,
          careInstructions: source.careInstructions,
          weightGrams: source.weightGrams,
          lengthCm: source.lengthCm,
          widthCm: source.widthCm,
          heightCm: source.heightCm,
          isCustomTailoringEnabled: source.isCustomTailoringEnabled,
          customTailoringSurchargePaise: source.customTailoringSurchargePaise,
          customTailoringLeadDays: source.customTailoringLeadDays,
          returnEligible: source.returnEligible,
          codEligible: source.codEligible,
          isFeatured: false,
          isBestseller: false,
          isNewArrival: false,
          hasLookbookReel: source.hasLookbookReel,
          swatchGroupKey: source.swatchGroupKey,
          tags: source.tags ?? [],
          seoTitle: source.seoTitle,
          seoDescription: source.seoDescription,
          socialImageUrl: source.socialImageUrl,
          legacyWooId: null,
          legacySlug: null,
        })
        .returning();

      const extraCats = await tx
        .select()
        .from(productCategories)
        .where(eq(productCategories.productId, source.id));
      const colLinks = await tx
        .select()
        .from(collectionProducts)
        .where(eq(collectionProducts.productId, source.id));
      const sourceVariants = await tx
        .select()
        .from(productVariants)
        .where(
          and(
            eq(productVariants.productId, source.id),
            isNull(productVariants.deletedAt),
          ),
        );

      if (extraCats.length > 0) {
        await tx.insert(productCategories).values(
          extraCats.map((r) => ({
            productId: clone!.id,
            categoryId: r.categoryId,
            sortOrder: r.sortOrder,
          })),
        );
      }

      if (colLinks.length > 0) {
        await tx.insert(collectionProducts).values(
          colLinks.map((c) => ({
            collectionId: c.collectionId,
            productId: clone!.id,
            sortOrder: c.sortOrder,
          })),
        );
      }

      if (sourceVariants.length > 0) {
        const clonedVariants = await tx
          .insert(productVariants)
          .values(
            sourceVariants.map((v) => ({
              productId: clone!.id,
              sku: `${v.sku.slice(0, Math.max(1, 80 - skuSuffix.length))}${skuSuffix}`,
              size: v.size,
              colourName: v.colourName,
              colourHex: v.colourHex,
              fabric: v.fabric,
              style: v.style,
              priceOverridePaise: v.priceOverridePaise,
              isCustomTailoring: v.isCustomTailoring,
              status: v.status,
              displayOrder: v.displayOrder,
            })),
          )
          .returning();

        if (clonedVariants.length > 0) {
          await tx
            .insert(inventoryBalances)
            .values(
              clonedVariants.map((cv) => ({
                variantId: cv.id,
                productId: clone!.id,
                onHandQty: 0,
                reservedQty: 0,
                verificationStatus: "unverified" as const,
              })),
            )
            .onConflictDoNothing();
        }
      }

      await this.auditService.record(
        {
          actor,
          action: "product.duplicated",
          entityType: "product",
          entityId: clone!.id,
          summary: `Duplicated product '${source.name}' into draft '${clone!.slug}'`,
          changesJson: { sourceProductId: source.id },
          requestId,
        },
        tx,
      );

      return clone!.id;
    });

    await this.invalidateCatalogCaches();
    return this.getAdminProductById(actor, newProductId);
  }
}

